//! coupon_term: time aware pools for dividend coupons (d) against USDC.
//!
//! A coupon is a claim on future dividends. Its fair value is the expected payout discounted to
//! today: price = face / (1 + r)^t, with t the time to payout and r the market's implied rate.
//! The constant product pools in coupon_market price every coupon the same no matter how far its
//! payout is. These pools quote in rate space instead (Pendle / Notional style, rate anchored
//! logit curve):
//!
//!   p        = coupons at face / (coupons at face + USDC)          (pool proportion)
//!   scalar   = scalar_root * year / t                              (steeper as payout nears)
//!   rate(p)  = ln(p / (1 - p)) / scalar + anchor                   (face per USDC, >= 1)
//!   anchor   so that rate(p_now) = e^(ln_implied * t / year)       (implied rate carries over time)
//!   price    = face / rate
//!
//! With the implied rate unchanged, the price rises as t shrinks and equals face at the payout:
//! sellers cash out early at a discount, buyers lock a fixed yield to the payout. Every trade moves
//! the implied rate (selling raises it, buying lowers it) and stores the new ln rate.
//!
//! `face` (expected USDC per coupon until the payout) and the payout time are set by the keeper
//! from the dividend calendar; changing them keeps the implied rate, so the price stays continuous.
//! Dividend income earned by coupons the pool holds is claimed into the pool (claim_income) and
//! paid to LPs pro rata on remove_liquidity, together with both reserves. The 0.30% fee stays in
//! the pool for LPs.
//!
//! Accounts (PDAs of this program):
//!   config ["config"]       admin, USDC mint, keeper
//!   pool   ["tpool", d]     see the offsets below; owns its d, USDC and xStock token accounts and is
//!                           the LP mint authority

pub mod math;

use coupon_common::*;
use math::{Curve, ONE};
use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction},
    msg,
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey::Pubkey,
    system_program,
    sysvar::Sysvar,
};

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub const CONFIG_LEN: usize = 8 + 32 * 3 + 1;
pub const POOL_LEN: usize = 264;
const TAG_CONFIG: &[u8; 8] = b"CPNTCFG1";
pub const TAG_POOL: &[u8; 8] = b"CPNTPOL1";
pub const TERM_FEE_BPS: i128 = 30;

// pool offsets
pub const P_VMARKET: usize = 8;
pub const P_X: usize = 40;
pub const P_D: usize = 72;
pub const P_LP: usize = 104;
pub const P_BUMP: usize = 136;
pub const P_SCALAR_ROOT: usize = 144; // i128 1e18
pub const P_LN_RATE: usize = 160; // i128 1e18
pub const P_FACE: usize = 176; // u64 USDC raw per 1e8 d (one coupon)
pub const P_PAYOUT_TS: usize = 184; // i64 when `face` is paid (weighted)
pub const P_NEXT_TS: usize = 192; // i64 next payout date (display)
pub const P_TERMS_TS: usize = 200; // i64 last terms update
pub const P_INCOME_X: usize = 208; // u64 xStock income claimed into the pool, lifetime
pub const P_VOLUME: usize = 216; // u64 USDC volume, lifetime
pub const P_TRADES: usize = 224; // u64

/// set_terms limits: a keeper (or a stolen keeper key) cannot reprice a pool in one step.
/// Between payouts `face` moves at most 5% per update and the payout date at most 30 days; once
/// the next payout date has passed, `face` may drop by up to 60% (the paid dividend leaves the
/// coupon) but never rise more than 5%. Updates are at least 6 hours apart, and `next_ts` never
/// moves earlier, so a payout cannot be declared early to unlock the larger drop.
pub const MAX_FACE_STEP_BPS: u64 = 500;
pub const MAX_FACE_DROP_AFTER_PAYOUT_BPS: u64 = 6_000;
pub const MAX_PAYOUT_SHIFT: i64 = 30 * 86_400;
pub const TERMS_MIN_INTERVAL: i64 = 6 * 3_600;

pub mod ix {
    pub const INIT_CONFIG: u8 = 0;
    pub const INIT_POOL: u8 = 1;
    pub const SWAP_SELL: u8 = 2;
    pub const SWAP_BUY: u8 = 3;
    pub const ADD_LIQUIDITY: u8 = 4;
    pub const REMOVE_LIQUIDITY: u8 = 5;
    pub const SET_TERMS: u8 = 6;
    pub const CLAIM_INCOME: u8 = 7;
    pub const SET_KEEPER: u8 = 8;
}

#[derive(Debug, Clone, Copy)]
#[repr(u32)]
pub enum TermError {
    TermsExpired = 100,
    Curve = 101,
    BadTerms = 102,
    TermsTooSoon = 103,
    TermsStep = 104,
}
impl From<TermError> for ProgramError {
    fn from(e: TermError) -> Self {
        msg!("error: {:?}", e);
        ProgramError::Custom(e as u32)
    }
}

fn rd_i128(d: &[u8], o: usize) -> i128 {
    i128::from_le_bytes(d[o..o + 16].try_into().unwrap())
}
fn wr_i128(d: &mut [u8], o: usize, v: i128) {
    d[o..o + 16].copy_from_slice(&v.to_le_bytes());
}
fn wr_u64(d: &mut [u8], o: usize, v: u64) {
    d[o..o + 8].copy_from_slice(&v.to_le_bytes());
}
fn now() -> Result<i64, ProgramError> {
    Ok(Clock::get()?.unix_timestamp)
}

pub struct Config {
    pub admin: Pubkey,
    pub usdc: Pubkey,
    pub keeper: Pubkey,
}
fn load_config(a: &AccountInfo, pid: &Pubkey) -> Result<Config, ProgramError> {
    let (k, _) = Pubkey::find_program_address(&[b"config"], pid);
    if a.key != &k || a.owner != pid {
        return Err(E::BadAccount.into());
    }
    let d = a.try_borrow_data()?;
    if d.len() < CONFIG_LEN || &d[..8] != TAG_CONFIG {
        return Err(E::BadAccount.into());
    }
    Ok(Config { admin: rd_pk(&d, 8), usdc: rd_pk(&d, 40), keeper: rd_pk(&d, 72) })
}

/// Pool terms as stored.
#[derive(Clone, Copy, Debug)]
pub struct Terms {
    pub scalar_root: i128,
    pub ln_rate: i128,
    pub face: u64,
    pub payout_ts: i64,
    pub next_ts: i64,
}
pub fn read_terms(d: &[u8]) -> Terms {
    Terms {
        scalar_root: rd_i128(d, P_SCALAR_ROOT),
        ln_rate: rd_i128(d, P_LN_RATE),
        face: rd_u64(d, P_FACE),
        payout_ts: rd_i64(d, P_PAYOUT_TS),
        next_ts: rd_i64(d, P_NEXT_TS),
    }
}
/// coupons (raw, 8 decimals) valued at face, in USDC raw units
pub fn pt_of(d_raw: u64, face: u64) -> i128 {
    (d_raw as i128) * (face as i128) / 100_000_000
}

pub fn process(pid: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (&tag, rest) = data.split_first().ok_or(E::BadData)?;
    match tag {
        ix::INIT_CONFIG => init_config(pid, accounts),
        ix::INIT_POOL => init_pool(pid, accounts, rest),
        ix::SWAP_SELL..=ix::REMOVE_LIQUIDITY => trade(pid, accounts, tag, arg_u64(rest, 0)?, arg_u64(rest, 1)?, arg_u64(rest, 2).unwrap_or(0)),
        ix::SET_TERMS => set_terms(pid, accounts, arg_u64(rest, 0)?, arg_u64(rest, 1)? as i64, arg_u64(rest, 2)? as i64),
        ix::CLAIM_INCOME => claim_income(pid, accounts),
        ix::SET_KEEPER => set_keeper(pid, accounts),
        _ => Err(E::BadData.into()),
    }
}

/// 0 init_config: [admin s w, config w, usdc_mint, system]. The admin is the first keeper.
fn init_config(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [admin, config, usdc, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    expect_key(sys, &system_program::ID)?;
    if read_mint(usdc)?.decimals != USDC_DECIMALS {
        return Err(E::BadAccount.into());
    }
    let (k, b) = Pubkey::find_program_address(&[b"config"], pid);
    expect_key(config, &k)?;
    if !is_uninit(config) {
        return Err(E::AlreadyInitialized.into());
    }
    create_pda(admin, config, sys, pid, &[b"config", &[b]], CONFIG_LEN)?;
    let mut d = config.try_borrow_mut_data()?;
    d[..8].copy_from_slice(TAG_CONFIG);
    d[8..40].copy_from_slice(admin.key.as_ref());
    d[40..72].copy_from_slice(usdc.key.as_ref());
    d[72..104].copy_from_slice(admin.key.as_ref());
    d[104] = b;
    msg!("event:term_config admin={} usdc={}", admin.key, usdc.key);
    Ok(())
}

/// 8 set_keeper: [admin s, config w, new_keeper]
fn set_keeper(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [admin, config, keeper, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    let cfg = load_config(config, pid)?;
    if admin.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    config.try_borrow_mut_data()?[72..104].copy_from_slice(keeper.key.as_ref());
    msg!("event:term_keeper keeper={}", keeper.key);
    Ok(())
}

/// The vault market must list `dm` as its coupon and the vault auth must be its mint authority.
fn check_d(vmarket: &AccountInfo, dm: &AccountInfo) -> Result<coupon_vault::Market, ProgramError> {
    let vm = coupon_vault::load_market(vmarket, &VAULT_ID).map_err(|_| ProgramError::from(E::NotCoupon))?;
    let (vault_auth, _) = Pubkey::find_program_address(&[b"auth"], &VAULT_ID);
    if &vm.d != dm.key || read_mint(dm)?.authority != Some(vault_auth) {
        return Err(E::NotCoupon.into());
    }
    Ok(vm)
}
fn infos<'a>(base: &[&AccountInfo<'a>], extra: &[AccountInfo<'a>]) -> Vec<AccountInfo<'a>> {
    base.iter().map(|a| (*a).clone()).chain(extra.iter().cloned()).collect()
}
/// The pool's reserves must be its own associated token accounts. Checking only owner and mint would
/// let a caller pass any other account the pool PDA owns (or a fresh one created for it) as a reserve.
fn check_reserves(pool: &Pubkey, pool_d: &AccountInfo, d: &Pubkey, pool_u: &AccountInfo, usdc: &Pubkey, pool_x: &AccountInfo, x: &Pubkey) -> ProgramResult {
    expect_key(pool_d, &ata(pool, d))?;
    expect_key(pool_u, &ata(pool, usdc))?;
    expect_key(pool_x, &ata(pool, x))?;
    Ok(())
}
/// Bounds on a terms update, see MAX_FACE_STEP_BPS.
pub fn check_terms_step(old: &Terms, last_ts: i64, face: u64, payout_ts: i64, next_ts: i64, now: i64) -> Result<(), TermError> {
    if now - last_ts < TERMS_MIN_INTERVAL {
        return Err(TermError::TermsTooSoon);
    }
    if next_ts < old.next_ts {
        return Err(TermError::TermsStep);
    }
    let (f, o) = (face as u128, old.face as u128);
    if f * 10_000 > o * (10_000 + MAX_FACE_STEP_BPS as u128) {
        return Err(TermError::TermsStep);
    }
    if now >= old.next_ts {
        if f * 10_000 < o * (10_000 - MAX_FACE_DROP_AFTER_PAYOUT_BPS as u128) {
            return Err(TermError::TermsStep);
        }
    } else if f * 10_000 < o * (10_000 - MAX_FACE_STEP_BPS as u128) || (payout_ts - old.payout_ts).abs() > MAX_PAYOUT_SHIFT {
        return Err(TermError::TermsStep);
    }
    Ok(())
}
fn check_terms(face: u64, payout_ts: i64, next_ts: i64, now: i64, maturity: i64) -> ProgramResult {
    if face == 0 || payout_ts <= now || next_ts <= now || next_ts > payout_ts || payout_ts > maturity + 7 * 86_400 {
        return Err(TermError::BadTerms.into());
    }
    Ok(())
}

/// 1 init_pool(d_amt, usdc_amt, face, payout_ts, next_ts, scalar_root_e6, apy_bps)
/// [0 admin s w, 1 config, 2 vault_market, 3 d_mint, 4 usdc, 5 pool w, 6 pool_d w, 7 pool_usdc w,
///  8 lp_mint w, 9 admin_d w, 10 admin_usdc w, 11 admin_lp w, 12 token, 13 system, 14 x_mint, 15 pool_x, 16.. d hook accounts]
fn init_pool(pid: &Pubkey, a: &[AccountInfo], rest: &[u8]) -> ProgramResult {
    let [admin, config, vmarket, dm, usdc, pool, pool_d, pool_u, lp, ad, au, alp, tok, sys, x, pool_x, ..] = a else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let (d_amt, u_amt, face) = (arg_u64(rest, 0)?, arg_u64(rest, 1)?, arg_u64(rest, 2)?);
    let (payout_ts, next_ts, root_e6, apy_bps) = (arg_u64(rest, 3)? as i64, arg_u64(rest, 4)? as i64, arg_u64(rest, 5)?, arg_u64(rest, 6)?);
    let cfg = load_config(config, pid)?;
    signer(admin)?;
    if admin.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    expect_key(usdc, &cfg.usdc)?;
    expect_key(tok, &TOKEN_2022)?;
    expect_key(sys, &system_program::ID)?;
    let vm = check_d(vmarket, dm)?;
    expect_key(x, &vm.x)?;
    let t = now()?;
    check_terms(face, payout_ts, next_ts, t, vm.maturity)?;
    if d_amt == 0 || u_amt == 0 || root_e6 == 0 || apy_bps == 0 || apy_bps > 100_000 {
        return Err(E::ZeroAmount.into());
    }
    let (pk, pb) = Pubkey::find_program_address(&[b"tpool", dm.key.as_ref()], pid);
    expect_key(pool, &pk)?;
    if !is_uninit(pool) {
        return Err(E::AlreadyInitialized.into());
    }
    let lmi = read_mint(lp)?;
    if lmi.authority != Some(pk) || lmi.supply != 0 || lmi.decimals != X_DECIMALS {
        return Err(E::BadAccount.into());
    }
    check_reserves(pool.key, pool_d, dm.key, pool_u, usdc.key, pool_x, x.key)?;
    check_ta(alp, lp.key, admin.key)?;
    if check_ta(ad, dm.key, admin.key)? < d_amt || check_ta(au, usdc.key, admin.key)? < u_amt {
        return Err(E::Insufficient.into());
    }
    let ln_rate = math::ln(ONE + (apy_bps as i128) * ONE / 10_000).ok_or(TermError::Curve)?;
    let root = (root_e6 as i128) * ONE / 1_000_000;
    // the seed must sit on a valid part of the curve
    let (pt, asset) = (pt_of(d_amt, face), u_amt as i128);
    Curve::new(pt, asset, ln_rate, root, (payout_ts - t) as i128).and_then(|c| c.ln_rate(pt, asset)).ok_or(TermError::Curve)?;

    create_pda(admin, pool, sys, pid, &[b"tpool", dm.key.as_ref(), &[pb]], POOL_LEN)?;
    {
        let mut d = pool.try_borrow_mut_data()?;
        d[..8].copy_from_slice(TAG_POOL);
        d[P_VMARKET..P_VMARKET + 32].copy_from_slice(vmarket.key.as_ref());
        d[P_X..P_X + 32].copy_from_slice(x.key.as_ref());
        d[P_D..P_D + 32].copy_from_slice(dm.key.as_ref());
        d[P_LP..P_LP + 32].copy_from_slice(lp.key.as_ref());
        d[P_BUMP] = pb;
        wr_i128(&mut d, P_SCALAR_ROOT, root);
        wr_i128(&mut d, P_LN_RATE, ln_rate);
        wr_u64(&mut d, P_FACE, face);
        wr_u64(&mut d, P_PAYOUT_TS, payout_ts as u64);
        wr_u64(&mut d, P_NEXT_TS, next_ts as u64);
        wr_u64(&mut d, P_TERMS_TS, t as u64);
    }
    let extra = &a[16..];
    invoke(&ix_transfer_extra(ad.key, dm.key, pool_d.key, admin.key, d_amt, X_DECIMALS, extra), &infos(&[ad, dm, pool_d, admin], extra))?;
    invoke(&ix_transfer(au.key, usdc.key, pool_u.key, admin.key, u_amt, USDC_DECIMALS), &[au.clone(), usdc.clone(), pool_u.clone(), admin.clone()])?;
    let lp_out = to64(isqrt(cm(d_amt as u128, u_amt as u128)?))?;
    invoke_signed(&ix_mint_to(lp.key, alp.key, pool.key, lp_out), &[lp.clone(), alp.clone(), pool.clone()], &[&[b"tpool", dm.key.as_ref(), &[pb]]])?;
    msg!(
        "event:term_init d={} d_in={} usdc_in={} lp={} face={} payout_ts={} next_ts={} apy_bps={} ln_rate={}",
        dm.key, d_amt, u_amt, lp_out, face, payout_ts, next_ts, apy_bps, ln_rate
    );
    Ok(())
}

/// 6 set_terms(face, payout_ts, next_ts): [keeper s, config, pool w, vault_market]
/// Keeps the stored implied rate, so the quoted price moves only by the new face and time.
fn set_terms(pid: &Pubkey, a: &[AccountInfo], face: u64, payout_ts: i64, next_ts: i64) -> ProgramResult {
    let [keeper, config, pool, vmarket, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(keeper)?;
    let cfg = load_config(config, pid)?;
    if keeper.key != &cfg.keeper && keeper.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    let mut d = load_pool(pool, pid)?;
    if &rd_pk(&d, P_VMARKET) != vmarket.key {
        return Err(E::BadAccount.into());
    }
    let vm = coupon_vault::load_market(vmarket, &VAULT_ID)?;
    let t = now()?;
    check_terms(face, payout_ts, next_ts, t, vm.maturity)?;
    let old = read_terms(&d);
    check_terms_step(&old, rd_i64(&d, P_TERMS_TS), face, payout_ts, next_ts, t)?;
    wr_u64(&mut d, P_FACE, face);
    wr_u64(&mut d, P_PAYOUT_TS, payout_ts as u64);
    wr_u64(&mut d, P_NEXT_TS, next_ts as u64);
    wr_u64(&mut d, P_TERMS_TS, now()? as u64);
    msg!("event:term_terms d={} face={} payout_ts={} next_ts={} old_face={} old_payout_ts={} ln_rate={}", rd_pk(&d, P_D), face, payout_ts, next_ts, old.face, old.payout_ts, old.ln_rate);
    Ok(())
}

fn load_pool<'a, 'b>(pool: &'a AccountInfo<'b>, pid: &Pubkey) -> Result<std::cell::RefMut<'a, &'b mut [u8]>, ProgramError> {
    if pool.owner != pid {
        return Err(E::EmptyPool.into());
    }
    let d = pool.try_borrow_mut_data()?;
    if d.len() < POOL_LEN || &d[..8] != TAG_POOL {
        return Err(E::EmptyPool.into());
    }
    Ok(d)
}

/// 2 swap_sell(d_in, min_usdc_out), 3 swap_buy(d_out, max_usdc_in) (exact coupons out),
/// 4 add_liquidity(d_in, usdc_max, min_lp), 5 remove_liquidity(lp_in, min_d, min_usdc)
/// [0 user s w, 1 config, 2 pool w, 3 d_mint, 4 usdc_mint, 5 pool_d w, 6 pool_usdc w, 7 lp_mint w,
///  8 user_d w, 9 user_usdc w, 10 user_lp w, 11 token, 12 vault_market, 13 x_mint, 14 pool_x w, 15 user_x w,
///  16.. d hook accounts]
fn trade<'a>(pid: &Pubkey, a: &[AccountInfo<'a>], tag: u8, amount: u64, arg2: u64, arg3: u64) -> ProgramResult {
    let [user, config, pool, dm, usdc, pool_d, pool_u, lp, ud, uu, ulp, tok, vmarket, x, pool_x, ux, ..] = a else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    signer(user)?;
    if amount == 0 {
        return Err(E::ZeroAmount.into());
    }
    let cfg = load_config(config, pid)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(tok, &TOKEN_2022)?;
    let (pk, pb) = Pubkey::find_program_address(&[b"tpool", dm.key.as_ref()], pid);
    expect_key(pool, &pk)?;
    let terms = {
        let d = load_pool(pool, pid)?;
        if &rd_pk(&d, P_VMARKET) != vmarket.key || &rd_pk(&d, P_D) != dm.key || &rd_pk(&d, P_LP) != lp.key || &rd_pk(&d, P_X) != x.key {
            return Err(E::BadAccount.into());
        }
        read_terms(&d)
    };
    let vm = check_d(vmarket, dm)?;
    let t_now = now()?;
    if vm.maturity <= t_now && (tag == ix::SWAP_BUY || tag == ix::ADD_LIQUIDITY) {
        return Err(E::Matured.into());
    }
    let extra = &a[16..];
    check_reserves(pool.key, pool_d, dm.key, pool_u, usdc.key, pool_x, x.key)?;
    let rd = check_ta(pool_d, dm.key, pool.key)?;
    let ru = check_ta(pool_u, usdc.key, pool.key)?;
    let rx = check_ta(pool_x, x.key, pool.key)?;
    let d_bal = check_ta(ud, dm.key, user.key)?;
    let u_bal = check_ta(uu, usdc.key, user.key)?;
    check_ta(ulp, lp.key, user.key)?;
    let supply = read_mint(lp)?.supply;

    let seeds: &[&[u8]] = &[b"tpool", dm.key.as_ref(), &[pb]];
    let pay_d = |to: &AccountInfo<'a>, amt: u64| invoke_signed(&ix_transfer_extra(pool_d.key, dm.key, to.key, pool.key, amt, X_DECIMALS, extra), &infos(&[pool_d, dm, to, pool], extra), &[seeds]);
    let pay_u = |to: &AccountInfo<'a>, amt: u64| invoke_signed(&ix_transfer(pool_u.key, usdc.key, to.key, pool.key, amt, USDC_DECIMALS), &[pool_u.clone(), usdc.clone(), to.clone(), pool.clone()], &[seeds]);
    let take_d = |amt: u64| invoke(&ix_transfer_extra(ud.key, dm.key, pool_d.key, user.key, amt, X_DECIMALS, extra), &infos(&[ud, dm, pool_d, user], extra));
    let take_u = |amt: u64| invoke(&ix_transfer(uu.key, usdc.key, pool_u.key, user.key, amt, USDC_DECIMALS), &[uu.clone(), usdc.clone(), pool_u.clone(), user.clone()]);

    match tag {
        ix::SWAP_SELL | ix::SWAP_BUY => {
            let t = (terms.payout_ts - t_now) as i128;
            if t <= 0 {
                return Err(TermError::TermsExpired.into());
            }
            let (pt, asset) = (pt_of(rd, terms.face), ru as i128);
            let c = Curve::new(pt, asset, terms.ln_rate, terms.scalar_root, t).ok_or(TermError::Curve)?;
            let sell = tag == ix::SWAP_SELL;
            if sell && d_bal < amount {
                return Err(E::Insufficient.into());
            }
            if !sell && amount >= rd {
                return Err(E::Insufficient.into());
            }
            let pt_move = pt_of(amount, terms.face);
            let (gross, er) = c.trade(pt, asset, if sell { -pt_move } else { pt_move }).ok_or(TermError::Curve)?;
            let (usdc_amt, pt_post, asset_post) = if sell {
                let out = (gross * (10_000 - TERM_FEE_BPS) / 10_000) as u64; // fee stays in the pool
                if out == 0 || out < arg2 || out >= ru {
                    return Err(E::Slippage.into());
                }
                (out, pt + pt_move, asset - out as i128)
            } else {
                let inp = ((gross * 10_000 + (10_000 - TERM_FEE_BPS) - 1) / (10_000 - TERM_FEE_BPS)) as u64;
                if inp > arg2 || u_bal < inp {
                    return Err(if inp > arg2 { E::Slippage } else { E::Insufficient }.into());
                }
                (inp, pt - pt_move, asset + inp as i128)
            };
            let new_ln = c.ln_rate(pt_post, asset_post).ok_or(TermError::Curve)?;
            if sell {
                take_d(amount)?;
                pay_u(uu, usdc_amt)?;
            } else {
                take_u(usdc_amt)?;
                pay_d(ud, amount)?;
            }
            let mut d = load_pool(pool, pid)?;
            wr_i128(&mut d, P_LN_RATE, new_ln);
            let vol = rd_u64(&d, P_VOLUME).saturating_add(usdc_amt);
            wr_u64(&mut d, P_VOLUME, vol);
            let n = rd_u64(&d, P_TRADES) + 1;
            wr_u64(&mut d, P_TRADES, n);
            msg!(
                "event:term_swap side={} d={} user={} d_amt={} usdc={} rate_e18={} ln_rate_before={} ln_rate_after={} t={} face={}",
                if sell { "sell" } else { "buy" }, dm.key, user.key, amount, usdc_amt, er, terms.ln_rate, new_ln, t, terms.face
            );
        }
        ix::ADD_LIQUIDITY => {
            if rd == 0 || supply == 0 {
                return Err(E::EmptyPool.into());
            }
            let u_in = to64(cd(cm(amount as u128, ru as u128)?.checked_add(rd as u128 - 1).ok_or(E::Math)?, rd as u128)?)?;
            let lp_out = to64(cd(cm(amount as u128, supply as u128)?, rd as u128)?)?;
            if u_in > arg2 || lp_out < arg3 || lp_out == 0 {
                return Err(E::Slippage.into());
            }
            if d_bal < amount || u_bal < u_in {
                return Err(E::Insufficient.into());
            }
            take_d(amount)?;
            take_u(u_in)?;
            invoke_signed(&ix_mint_to(lp.key, ulp.key, pool.key, lp_out), &[lp.clone(), ulp.clone(), pool.clone()], &[seeds])?;
            msg!("event:term_add d={} user={} d_in={} usdc_in={} lp={}", dm.key, user.key, amount, u_in, lp_out);
        }
        ix::REMOVE_LIQUIDITY => {
            if supply == 0 {
                return Err(E::EmptyPool.into());
            }
            let share = |r: u64| -> Result<u64, ProgramError> { to64(cd(cm(amount as u128, r as u128)?, supply as u128)?) };
            let (d_out, u_out, x_out) = (share(rd)?, share(ru)?, share(rx)?);
            if d_out < arg2 || u_out < arg3 {
                return Err(E::Slippage.into());
            }
            check_ta(ux, x.key, user.key)?;
            invoke(&ix_burn(ulp.key, lp.key, user.key, amount), &[ulp.clone(), lp.clone(), user.clone()])?;
            if d_out > 0 {
                pay_d(ud, d_out)?;
            }
            if u_out > 0 {
                pay_u(uu, u_out)?;
            }
            if x_out > 0 {
                invoke_signed(&ix_transfer(pool_x.key, x.key, ux.key, pool.key, x_out, X_DECIMALS), &[pool_x.clone(), x.clone(), ux.clone(), pool.clone()], &[seeds])?;
            }
            msg!("event:term_remove d={} user={} lp={} d_out={} usdc_out={} x_out={}", dm.key, user.key, amount, d_out, u_out, x_out);
        }
        _ => return Err(E::BadData.into()),
    }
    Ok(())
}

/// 7 claim_income: permissionless. Claims the dividend income of the coupons the pool holds into
/// the pool's xStock account (paid to LPs on remove).
/// [0 caller s, 1 pool w, 2 vault_program, 3 vault_config, 4 vault_market w, 5 pool_vpos w, 6 x, 7 p, 8 d,
///  9 pool_x w, 10 pool_d, 11 vault_x w, 12 vault_auth, 13 token, 14 system]
fn claim_income(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [caller, pool, vprog, vconfig, vmarket, vpos, x, p, dm, pool_x, pool_d, vault_x, vauth, tok, sys, ..] = a else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    signer(caller)?;
    expect_key(vprog, &VAULT_ID)?;
    let (pk, pb) = Pubkey::find_program_address(&[b"tpool", dm.key.as_ref()], pid);
    expect_key(pool, &pk)?;
    {
        let d = load_pool(pool, pid)?;
        if &rd_pk(&d, P_VMARKET) != vmarket.key || &rd_pk(&d, P_X) != x.key {
            return Err(E::BadAccount.into());
        }
    }
    expect_key(pool_x, &ata(pool.key, x.key))?;
    expect_key(pool_d, &ata(pool.key, dm.key))?;
    let before = check_ta(pool_x, x.key, pool.key)?;
    let claim = Instruction {
        program_id: VAULT_ID,
        accounts: vec![
            AccountMeta::new(*pool.key, true),
            AccountMeta::new_readonly(*vconfig.key, false),
            AccountMeta::new(*vmarket.key, false),
            AccountMeta::new(*vpos.key, false),
            AccountMeta::new_readonly(*x.key, false),
            AccountMeta::new_readonly(*p.key, false),
            AccountMeta::new_readonly(*dm.key, false),
            AccountMeta::new(*pool_x.key, false),
            AccountMeta::new_readonly(*pool_d.key, false),
            AccountMeta::new(*vault_x.key, false),
            AccountMeta::new_readonly(*vauth.key, false),
            AccountMeta::new_readonly(*tok.key, false),
            AccountMeta::new_readonly(*sys.key, false),
        ],
        data: vec![coupon_vault::ix::CLAIM],
    };
    invoke_signed(
        &claim,
        &[pool.clone(), vconfig.clone(), vmarket.clone(), vpos.clone(), x.clone(), p.clone(), dm.clone(), pool_x.clone(), pool_d.clone(), vault_x.clone(), vauth.clone(), tok.clone(), sys.clone(), vprog.clone()],
        &[&[b"tpool", dm.key.as_ref(), &[pb]]],
    )?;
    let got = check_ta(pool_x, x.key, pool.key)?.saturating_sub(before);
    let mut d = load_pool(pool, pid)?;
    let tot = rd_u64(&d, P_INCOME_X).saturating_add(got);
    wr_u64(&mut d, P_INCOME_X, tot);
    msg!("event:term_income d={} x={} total={}", dm.key, got, tot);
    Ok(())
}
