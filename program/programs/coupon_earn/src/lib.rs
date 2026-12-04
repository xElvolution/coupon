//! coupon_earn: one tap Earn vaults on top of coupon_market share pools and coupon_farm.
//!
//! A vault takes a single token (USDC or the pool's share token), zaps it into the pool (swaps the
//! exact amount that balances the two sides, then adds liquidity), stakes the LP in the pool's
//! farm, and books the depositor's vault shares. `harvest` (anyone can call it; the keeper does on
//! the daily cron) claims the farm's USDC rewards, takes the configured performance fee (0 by
//! default), zaps the rest back into LP and restakes it. Pool trading fees need no harvest: they
//! stay inside the pool and raise what every LP token redeems for.
//!
//!   share price (in LP) = total_lp / total_shares   (rises only through harvests)
//!   share price (in USD) = share price in LP x LP value (also rises with pool fees)
//!
//! Vaults exist for share (p) pools. Coupon (d) pools need per account coupon settlement and the
//! d transfer hook, which a pooled vault account cannot settle fairly per depositor; they stay
//! direct LP + farm only.
//!
//! Accounts (PDAs of this program):
//!   config ["config"]               admin, USDC mint
//!   vault  ["vault", lp_mint]        owns its USDC, share and LP token accounts (ATAs)
//!   pos    ["pos", vault, owner]     a depositor's shares
//! The vault's farm stake is coupon_farm ["stake", farm, vault].

use coupon_common::*;
use solana_program::{
    account_info::AccountInfo, entrypoint::ProgramResult, instruction::{AccountMeta, Instruction}, msg, program::invoke_signed, program_error::ProgramError, pubkey,
    pubkey::Pubkey, system_program, sysvar::Sysvar,
};

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub const FARM_ID: Pubkey = pubkey!("GF92Y5n8YmRNboqhZpr5cLx9gq2516rdZETHP9QAefFP");
pub const CONFIG_LEN: usize = 8 + 32 + 32 + 1;
pub const VAULT_LEN: usize = 288;
pub const POS_LEN: usize = 128;
pub const MAX_FEE_BPS: u16 = 2_000; // performance fee cap, 20%
const TAG_CONFIG: &[u8; 8] = b"CPNECFG1";
const TAG_VAULT: &[u8; 8] = b"CPNEVLT1";
const TAG_POS: &[u8; 8] = b"CPNEPOS1";
/// below this much idle USDC a harvest does not zap (dust stays for the next one)
pub const MIN_ZAP: u64 = 1_000; // 0.001 USDC

pub mod ix {
    pub const INIT_CONFIG: u8 = 0;
    pub const INIT_VAULT: u8 = 1;
    pub const DEPOSIT: u8 = 2;
    pub const WITHDRAW: u8 = 3;
    pub const HARVEST: u8 = 4;
    pub const SET_FEE: u8 = 5;
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Vault {
    pub lp_mint: Pubkey,
    pub mint: Pubkey,
    pub pool: Pubkey,
    pub farm: Pubkey,
    pub fee_recipient: Pubkey,
    pub fee_bps: u16,
    pub bump: u8,
    pub total_shares: u64,
    pub total_lp: u64,
    pub harvests: u64,
    pub last_harvest_ts: i64,
    pub harvested_usdc: u64,
    pub fees_usdc: u64,
    pub created_ts: i64,
    pub deposits: u64,
}
// 0 tag | 8 lp | 40 mint | 72 pool | 104 farm | 136 fee_recipient | 168 fee_bps | 170 bump | 176 total_shares
// 184 total_lp | 192 harvests | 200 last_harvest_ts | 208 harvested_usdc | 216 fees_usdc | 224 created_ts | 232 deposits
impl Vault {
    pub fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < VAULT_LEN || &d[..8] != TAG_VAULT {
            return Err(E::BadAccount.into());
        }
        Ok(Vault {
            lp_mint: rd_pk(d, 8),
            mint: rd_pk(d, 40),
            pool: rd_pk(d, 72),
            farm: rd_pk(d, 104),
            fee_recipient: rd_pk(d, 136),
            fee_bps: u16::from_le_bytes([d[168], d[169]]),
            bump: d[170],
            total_shares: rd_u64(d, 176),
            total_lp: rd_u64(d, 184),
            harvests: rd_u64(d, 192),
            last_harvest_ts: rd_i64(d, 200),
            harvested_usdc: rd_u64(d, 208),
            fees_usdc: rd_u64(d, 216),
            created_ts: rd_i64(d, 224),
            deposits: rd_u64(d, 232),
        })
    }
    pub fn write(&self, d: &mut [u8]) {
        d[..8].copy_from_slice(TAG_VAULT);
        d[8..40].copy_from_slice(self.lp_mint.as_ref());
        d[40..72].copy_from_slice(self.mint.as_ref());
        d[72..104].copy_from_slice(self.pool.as_ref());
        d[104..136].copy_from_slice(self.farm.as_ref());
        d[136..168].copy_from_slice(self.fee_recipient.as_ref());
        d[168..170].copy_from_slice(&self.fee_bps.to_le_bytes());
        d[170] = self.bump;
        for (o, v) in [(176, self.total_shares), (184, self.total_lp), (192, self.harvests), (208, self.harvested_usdc), (216, self.fees_usdc), (232, self.deposits)] {
            d[o..o + 8].copy_from_slice(&v.to_le_bytes());
        }
        d[200..208].copy_from_slice(&self.last_harvest_ts.to_le_bytes());
        d[224..232].copy_from_slice(&self.created_ts.to_le_bytes());
    }
    /// shares minted for `lp` new LP tokens (first deposit: 1 share per LP unit)
    pub fn shares_for(&self, lp: u64) -> Result<u64, ProgramError> {
        if self.total_shares == 0 || self.total_lp == 0 {
            return Ok(lp);
        }
        to64(cd(cm(lp as u128, self.total_shares as u128)?, self.total_lp as u128)?)
    }
    pub fn lp_for(&self, shares: u64) -> Result<u64, ProgramError> {
        if self.total_shares == 0 {
            return Ok(0);
        }
        to64(cd(cm(shares as u128, self.total_lp as u128)?, self.total_shares as u128)?)
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Position {
    pub vault: Pubkey,
    pub owner: Pubkey,
    pub shares: u64,
    pub lp_in: u64,
    pub bump: u8,
}
// 0 tag | 8 vault | 40 owner | 72 shares | 80 lp_in | 88 bump
impl Position {
    pub fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < POS_LEN || &d[..8] != TAG_POS {
            return Err(E::BadAccount.into());
        }
        Ok(Position { vault: rd_pk(d, 8), owner: rd_pk(d, 40), shares: rd_u64(d, 72), lp_in: rd_u64(d, 80), bump: d[88] })
    }
    pub fn write(&self, d: &mut [u8]) {
        d[..8].copy_from_slice(TAG_POS);
        d[8..40].copy_from_slice(self.vault.as_ref());
        d[40..72].copy_from_slice(self.owner.as_ref());
        d[72..80].copy_from_slice(&self.shares.to_le_bytes());
        d[80..88].copy_from_slice(&self.lp_in.to_le_bytes());
        d[88] = self.bump;
    }
}

/// Amount of a single token to swap so the remainder and the swap output add to the pool at its
/// ratio (constant product, 0.30% fee): s = (sqrt(r (r 3988009 + a 3988000)) - 1997 r) / 1994.
pub fn zap_swap_amount(a: u64, r_in: u64) -> u64 {
    let (a, r) = (a as u128, r_in as u128);
    let inner = r.saturating_mul(r.saturating_mul(3_988_009).saturating_add(a.saturating_mul(3_988_000)));
    let s = isqrt(inner).saturating_sub(r * 1997) / 1994;
    (s.min(a)) as u64
}

fn now() -> Result<i64, ProgramError> {
    Ok(solana_program::clock::Clock::get()?.unix_timestamp)
}
fn bal(a: &AccountInfo) -> u64 {
    a.try_borrow_data().map(|d| if d.len() >= 72 { rd_u64(&d, 64) } else { 0 }).unwrap_or(0)
}

struct Config {
    admin: Pubkey,
    usdc: Pubkey,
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
    Ok(Config { admin: rd_pk(&d, 8), usdc: rd_pk(&d, 40) })
}

pub fn process(pid: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (&tag, rest) = data.split_first().ok_or(E::BadData)?;
    match tag {
        ix::INIT_CONFIG => init_config(pid, accounts),
        ix::INIT_VAULT => init_vault(pid, accounts, rest.get(..2).map(|b| u16::from_le_bytes([b[0], b[1]])).ok_or(E::BadData)?),
        ix::DEPOSIT => deposit(pid, accounts, *rest.first().ok_or(E::BadData)?, arg_u64(&rest[1..], 0)?, arg_u64(&rest[1..], 1)?),
        ix::WITHDRAW => withdraw(pid, accounts, arg_u64(rest, 0)?, arg_u64(rest, 1)?, arg_u64(rest, 2)?),
        ix::HARVEST => harvest(pid, accounts),
        ix::SET_FEE => set_fee(pid, accounts, rest.get(..2).map(|b| u16::from_le_bytes([b[0], b[1]])).ok_or(E::BadData)?),
        _ => Err(E::BadData.into()),
    }
}

/// 0 init_config: [admin s w, config w, usdc_mint, system]
fn init_config(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [admin, config, usdc, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    expect_key(sys, &system_program::ID)?;
    if read_mint(usdc)?.decimals != USDC_DECIMALS {
        return Err(E::BadAccount.into());
    }
    let (k, b) = Pubkey::find_program_address(&[b"config"], pid);
    expect_key(config, &k)?;
    create_pda(admin, config, sys, pid, &[b"config", &[b]], CONFIG_LEN)?;
    let mut d = config.try_borrow_mut_data()?;
    d[..8].copy_from_slice(TAG_CONFIG);
    d[8..40].copy_from_slice(admin.key.as_ref());
    d[40..72].copy_from_slice(usdc.key.as_ref());
    d[72] = b;
    msg!("event:earn_config admin={} usdc={}", admin.key, usdc.key);
    Ok(())
}

/// 1 init_vault(fee_bps u16): [admin s w, config, vault w, pool, lp_mint, mint, usdc, farm,
///                             v_usdc, v_mint, v_lp, fee_recipient, system]
fn init_vault(pid: &Pubkey, a: &[AccountInfo], fee_bps: u16) -> ProgramResult {
    let [admin, config, vault, pool, lp, mint, usdc, farm, v_usdc, v_mint, v_lp, fee_to, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    let cfg = load_config(config, pid)?;
    if admin.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    if fee_bps > MAX_FEE_BPS {
        return Err(E::BadData.into());
    }
    expect_key(usdc, &cfg.usdc)?;
    expect_key(sys, &system_program::ID)?;
    {
        let d = pool.try_borrow_data()?;
        if pool.owner != &MARKET_ID || d.len() < 137 || &d[..8] != b"CPNPOOL1" || &rd_pk(&d, 104) != lp.key || &rd_pk(&d, 72) != mint.key {
            return Err(E::NotCoupon.into());
        }
        let (pk, _) = Pubkey::find_program_address(&[b"pool", mint.key.as_ref()], &MARKET_ID);
        expect_key(pool, &pk)?;
    }
    {
        if farm.owner != &FARM_ID {
            return Err(E::BadAccount.into());
        }
        let f = coupon_farm::Farm::read(&farm.try_borrow_data()?)?;
        if &f.lp_mint != lp.key {
            return Err(E::BadAccount.into());
        }
    }
    let (vk, vb) = Pubkey::find_program_address(&[b"vault", lp.key.as_ref()], pid);
    expect_key(vault, &vk)?;
    check_ta(v_usdc, usdc.key, &vk)?;
    check_ta(v_mint, mint.key, &vk)?;
    check_ta(v_lp, lp.key, &vk)?;
    create_pda(admin, vault, sys, pid, &[b"vault", lp.key.as_ref(), &[vb]], VAULT_LEN)?;
    let v = Vault { lp_mint: *lp.key, mint: *mint.key, pool: *pool.key, farm: *farm.key, fee_recipient: *fee_to.key, fee_bps, bump: vb, created_ts: now()?, ..Default::default() };
    v.write(&mut vault.try_borrow_mut_data()?);
    msg!("event:vault_init vault={} lp={} mint={} fee_bps={}", vault.key, lp.key, mint.key, fee_bps);
    Ok(())
}

/// 5 set_fee(fee_bps u16): [admin s, config, vault w, fee_recipient]
fn set_fee(pid: &Pubkey, a: &[AccountInfo], fee_bps: u16) -> ProgramResult {
    let [admin, config, vault, fee_to, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    let cfg = load_config(config, pid)?;
    if admin.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    if fee_bps > MAX_FEE_BPS {
        return Err(E::BadData.into());
    }
    let mut v = load_vault(vault, pid)?;
    v.fee_bps = fee_bps;
    v.fee_recipient = *fee_to.key;
    v.write(&mut vault.try_borrow_mut_data()?);
    msg!("event:vault_fee vault={} fee_bps={} to={}", vault.key, fee_bps, fee_to.key);
    Ok(())
}

fn load_vault(a: &AccountInfo, pid: &Pubkey) -> Result<Vault, ProgramError> {
    if a.owner != pid {
        return Err(E::BadAccount.into());
    }
    let v = Vault::read(&a.try_borrow_data()?)?;
    let k = Pubkey::create_program_address(&[b"vault", v.lp_mint.as_ref(), &[v.bump]], pid).map_err(|_| E::BadAccount)?;
    expect_key(a, &k)?;
    Ok(v)
}

/// The accounts every vault action shares, in this order after the action's own accounts:
/// [0 vault w, 1 v_usdc w, 2 v_mint w, 3 v_lp w, 4 usdc_mint, 5 mint, 6 lp_mint w, 7 market_program,
///  8 market_config, 9 pool w, 10 pool_mint_acct w, 11 pool_usdc w, 12 coupon_vault_program,
///  13 coupon_vault_market w, 14 farm_program, 15 farm w, 16 farm_stake w, 17 stake_vault w,
///  18 reward_vault w, 19 token, 20 system]
struct Core<'a, 'b> {
    a: &'b [AccountInfo<'a>],
}
impl<'a, 'b> Core<'a, 'b> {
    fn new(pid: &Pubkey, a: &'b [AccountInfo<'a>]) -> Result<(Self, Vault), ProgramError> {
        if a.len() < 21 {
            return Err(ProgramError::NotEnoughAccountKeys);
        }
        let v = load_vault(&a[0], pid)?;
        let c = Core { a };
        expect_key(c.usdc_mint(), &rd_pk(&a[1].try_borrow_data()?, 0))?;
        check_ta(c.v_usdc(), c.usdc_mint().key, a[0].key)?;
        check_ta(c.v_mint(), &v.mint, a[0].key)?;
        check_ta(c.v_lp(), &v.lp_mint, a[0].key)?;
        expect_key(c.mint(), &v.mint)?;
        expect_key(c.lp(), &v.lp_mint)?;
        expect_key(&a[7], &MARKET_ID)?;
        expect_key(c.pool(), &v.pool)?;
        expect_key(&a[14], &FARM_ID)?;
        expect_key(c.farm(), &v.farm)?;
        let (sk, _) = Pubkey::find_program_address(&[b"stake", v.farm.as_ref(), a[0].key.as_ref()], &FARM_ID);
        expect_key(c.stake(), &sk)?;
        expect_key(&a[19], &TOKEN_2022)?;
        expect_key(&a[20], &system_program::ID)?;
        Ok((c, v))
    }
    fn vault(&self) -> &AccountInfo<'a> { &self.a[0] }
    fn v_usdc(&self) -> &AccountInfo<'a> { &self.a[1] }
    fn v_mint(&self) -> &AccountInfo<'a> { &self.a[2] }
    fn v_lp(&self) -> &AccountInfo<'a> { &self.a[3] }
    fn usdc_mint(&self) -> &AccountInfo<'a> { &self.a[4] }
    fn mint(&self) -> &AccountInfo<'a> { &self.a[5] }
    fn lp(&self) -> &AccountInfo<'a> { &self.a[6] }
    fn pool(&self) -> &AccountInfo<'a> { &self.a[9] }
    fn pool_mint(&self) -> &AccountInfo<'a> { &self.a[10] }
    fn pool_usdc(&self) -> &AccountInfo<'a> { &self.a[11] }
    fn farm(&self) -> &AccountInfo<'a> { &self.a[15] }
    fn stake(&self) -> &AccountInfo<'a> { &self.a[16] }

    /// coupon_market trade CPI with the vault PDA as the user. Share pools skip coupon_market's
    /// coupon claim, so its claim only slots get the vault's own accounts (never read for p).
    fn market(&self, v: &Vault, tag: u8, x: u64, y: u64, z: u64) -> ProgramResult {
        let a = self.a;
        let metas = [
            (0, true, true), (8, false, false), (9, false, true), (5, false, false), (4, false, false), (10, false, true), (11, false, true), (6, false, true),
            (2, false, true), (1, false, true), (3, false, true), (19, false, false), (20, false, false), (12, false, false),
            (5, false, false), (13, false, true), (1, false, true), (5, false, false), (5, false, false), (1, false, true), (1, false, true), (5, false, false),
        ];
        let accounts = metas.iter().map(|&(i, s, w)| AccountMeta { pubkey: *a[i].key, is_signer: s, is_writable: w }).collect();
        let mut data = vec![tag];
        for n in [x, y, z] {
            data.extend_from_slice(&n.to_le_bytes());
        }
        let infos: Vec<AccountInfo<'a>> = metas.iter().map(|&(i, _, _)| a[i].clone()).chain([a[7].clone()]).collect();
        invoke_signed(&Instruction { program_id: MARKET_ID, accounts, data }, &infos, &[&[b"vault", v.lp_mint.as_ref(), &[v.bump]]])
    }
    /// coupon_farm stake / unstake / claim CPI as the vault PDA. `payer` funds the stake account once.
    fn farm_cpi(&self, v: &Vault, tag: u8, amount: u64, payer: &AccountInfo<'a>) -> ProgramResult {
        let a = self.a;
        let (idx, mut data): (Vec<(usize, bool, bool)>, Vec<u8>) = if tag == coupon_farm::ix::CLAIM {
            (vec![(0, true, true), (15, false, true), (16, false, true), (4, false, false), (18, false, true), (1, false, true), (19, false, false)], vec![tag])
        } else {
            (vec![(0, true, true), (15, false, true), (16, false, true), (6, false, false), (3, false, true), (17, false, true), (19, false, false), (20, false, false)], vec![tag])
        };
        if tag != coupon_farm::ix::CLAIM {
            data.extend_from_slice(&amount.to_le_bytes());
        }
        let mut accounts: Vec<AccountMeta> = idx.iter().map(|&(i, s, w)| AccountMeta { pubkey: *a[i].key, is_signer: s, is_writable: w }).collect();
        let mut infos: Vec<AccountInfo<'a>> = idx.iter().map(|&(i, _, _)| a[i].clone()).collect();
        if tag != coupon_farm::ix::CLAIM {
            accounts.push(AccountMeta { pubkey: *payer.key, is_signer: true, is_writable: true });
            infos.push(payer.clone());
        }
        infos.push(a[14].clone());
        invoke_signed(&Instruction { program_id: FARM_ID, accounts, data }, &infos, &[&[b"vault", v.lp_mint.as_ref(), &[v.bump]]])
    }
    fn reserves(&self) -> (u64, u64) {
        (bal(self.pool_mint()), bal(self.pool_usdc()))
    }
    /// Turns the vault's idle USDC (`usdc`) and share tokens (`tok`) into LP: swap to balance, add.
    /// Returns the LP minted. Leftover rounding dust stays idle for the next harvest.
    fn zap(&self, v: &Vault, usdc: u64, tok: u64) -> Result<u64, ProgramError> {
        let (rp, ru) = self.reserves();
        if rp == 0 || ru == 0 {
            return Err(E::EmptyPool.into());
        }
        // value of the share side in USDC at the pool price; swap from whichever side is heavier
        let tok_val = to64(cd(cm(tok as u128, ru as u128)?, rp as u128)?)?;
        if usdc > tok_val {
            let s = zap_swap_amount(usdc - tok_val, ru);
            if s > 0 {
                self.market(v, 3, s, 1, 0)?; // swap_buy usdc -> share
            }
        } else if tok_val > usdc {
            let tok_excess = to64(cd(cm((tok_val - usdc) as u128, rp as u128)?, ru as u128)?)?;
            let s = zap_swap_amount(tok_excess, rp);
            if s > 0 {
                self.market(v, 2, s, 1, 0)?; // swap_sell share -> usdc
            }
        }
        let (rp, ru) = self.reserves();
        let (ub, tb) = (bal(self.v_usdc()), bal(self.v_mint()));
        // share amount the USDC on hand can pair with (usdc_in rounds up in the pool's favour)
        let mut t_add = tb.min(to64(cd(cm(ub as u128, rp as u128)?, ru as u128)?)?);
        while t_add > 0 && to64(cd(cm(t_add as u128, ru as u128)? + rp as u128 - 1, rp as u128)?)? > ub {
            t_add -= 1;
        }
        if t_add == 0 {
            return Err(E::ZeroAmount.into());
        }
        let before = bal(self.v_lp());
        self.market(v, 4, t_add, ub, 1)?; // add_liquidity(token_in, usdc_max, min_lp)
        Ok(bal(self.v_lp()) - before)
    }
}

/// 2 deposit(side u8: 0 USDC 1 share, amount, min_lp):
/// [user s w, pos w, user_src w, ..core]
fn deposit(pid: &Pubkey, a: &[AccountInfo], side: u8, amount: u64, min_lp: u64) -> ProgramResult {
    let [user, pos, src, rest @ ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(user)?;
    if amount == 0 {
        return Err(E::ZeroAmount.into());
    }
    let (c, mut v) = Core::new(pid, rest)?;
    let (mint, dec, dst) = if side == 0 { (c.usdc_mint(), USDC_DECIMALS, c.v_usdc()) } else if side == 1 { (c.mint(), X_DECIMALS, c.v_mint()) } else { return Err(E::BadData.into()) };
    if check_ta(src, mint.key, user.key)? < amount {
        return Err(E::Insufficient.into());
    }
    // idle dust already in the vault belongs to every holder: zap only what this user brought
    solana_program::program::invoke(&ix_transfer(src.key, mint.key, dst.key, user.key, amount, dec), &[src.clone(), mint.clone(), dst.clone(), user.clone()])?;
    let lp = c.zap(&v, if side == 0 { amount } else { 0 }, if side == 1 { amount } else { 0 })?;
    if lp < min_lp || lp == 0 {
        return Err(E::Slippage.into());
    }
    c.farm_cpi(&v, coupon_farm::ix::STAKE, lp, user)?;
    let shares = v.shares_for(lp)?;
    if shares == 0 {
        return Err(E::ZeroAmount.into());
    }
    let (pk, pb) = Pubkey::find_program_address(&[b"pos", c.vault().key.as_ref(), user.key.as_ref()], pid);
    expect_key(pos, &pk)?;
    if pos.lamports() == 0 {
        create_pda(user, pos, &rest[20], pid, &[b"pos", c.vault().key.as_ref(), user.key.as_ref(), &[pb]], POS_LEN)?;
        Position { vault: *c.vault().key, owner: *user.key, bump: pb, ..Default::default() }.write(&mut pos.try_borrow_mut_data()?);
    } else if pos.owner != pid {
        return Err(E::BadAccount.into());
    }
    let mut p = Position::read(&pos.try_borrow_data()?)?;
    if &p.vault != c.vault().key || &p.owner != user.key {
        return Err(E::BadAccount.into());
    }
    p.shares = p.shares.checked_add(shares).ok_or(E::Math)?;
    p.lp_in = p.lp_in.checked_add(lp).ok_or(E::Math)?;
    v.total_shares = v.total_shares.checked_add(shares).ok_or(E::Math)?;
    v.total_lp = v.total_lp.checked_add(lp).ok_or(E::Math)?;
    v.deposits += 1;
    v.write(&mut c.vault().try_borrow_mut_data()?);
    p.write(&mut pos.try_borrow_mut_data()?);
    msg!("event:vault_deposit vault={} user={} side={} amount={} lp={} shares={} total_lp={} total_shares={}", c.vault().key, user.key, side, amount, lp, shares, v.total_lp, v.total_shares);
    Ok(())
}

/// 3 withdraw(shares, min_token, min_usdc): [user s w, pos w, user_usdc w, user_token w, ..core]
/// Unstakes the shares' LP, removes the liquidity and pays out both tokens.
fn withdraw(pid: &Pubkey, a: &[AccountInfo], shares: u64, min_t: u64, min_u: u64) -> ProgramResult {
    let [user, pos, user_usdc, user_tok, rest @ ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(user)?;
    if shares == 0 {
        return Err(E::ZeroAmount.into());
    }
    let (c, mut v) = Core::new(pid, rest)?;
    check_ta(user_usdc, c.usdc_mint().key, user.key)?;
    check_ta(user_tok, &v.mint, user.key)?;
    if pos.owner != pid {
        return Err(E::BadAccount.into());
    }
    let mut p = Position::read(&pos.try_borrow_data()?)?;
    if &p.vault != c.vault().key || &p.owner != user.key {
        return Err(E::BadAccount.into());
    }
    if p.shares < shares {
        return Err(E::Insufficient.into());
    }
    let lp = v.lp_for(shares)?;
    if lp == 0 {
        return Err(E::ZeroAmount.into());
    }
    c.farm_cpi(&v, coupon_farm::ix::UNSTAKE, lp, user)?;
    let (u0, t0) = (bal(c.v_usdc()), bal(c.v_mint()));
    c.market(&v, 5, lp, min_t, min_u)?; // remove_liquidity(lp, min_token, min_usdc)
    let (du, dt) = (bal(c.v_usdc()) - u0, bal(c.v_mint()) - t0);
    let seeds: &[&[u8]] = &[b"vault", v.lp_mint.as_ref(), &[v.bump]];
    invoke_signed(&ix_transfer(c.v_usdc().key, c.usdc_mint().key, user_usdc.key, c.vault().key, du, USDC_DECIMALS), &[c.v_usdc().clone(), c.usdc_mint().clone(), user_usdc.clone(), c.vault().clone()], &[seeds])?;
    invoke_signed(&ix_transfer(c.v_mint().key, c.mint().key, user_tok.key, c.vault().key, dt, X_DECIMALS), &[c.v_mint().clone(), c.mint().clone(), user_tok.clone(), c.vault().clone()], &[seeds])?;
    p.lp_in = to64(cd(cm(p.lp_in as u128, (p.shares - shares) as u128)?, p.shares as u128)?)?;
    p.shares -= shares;
    v.total_shares -= shares;
    v.total_lp -= lp;
    v.write(&mut c.vault().try_borrow_mut_data()?);
    p.write(&mut pos.try_borrow_mut_data()?);
    msg!("event:vault_withdraw vault={} user={} shares={} lp={} token_out={} usdc_out={} total_lp={} total_shares={}", c.vault().key, user.key, shares, lp, dt, du, v.total_lp, v.total_shares);
    Ok(())
}

/// 4 harvest: [caller s w, fee_usdc w (fee recipient's USDC account), ..core]
/// Claims the farm's USDC, takes the performance fee, zaps the rest into LP and restakes it.
fn harvest(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [caller, fee_usdc, rest @ ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(caller)?;
    let (c, mut v) = Core::new(pid, rest)?;
    if v.total_shares == 0 {
        return Err(E::ZeroAmount.into());
    }
    let pending = {
        let f = coupon_farm::Farm::read(&c.farm().try_borrow_data()?)?;
        let s = coupon_farm::Stake::read(&c.stake().try_borrow_data()?)?;
        coupon_farm::pending_of(&s, &f)
    };
    if pending == 0 {
        return Err(E::ZeroAmount.into()); // no farm rewards since the last harvest
    }
    let u0 = bal(c.v_usdc());
    c.farm_cpi(&v, coupon_farm::ix::CLAIM, 0, caller)?;
    let claimed = bal(c.v_usdc()) - u0;
    let fee = to64(cd(cm(claimed as u128, v.fee_bps as u128)?, 10_000)?)?;
    if fee > 0 {
        check_ta(fee_usdc, c.usdc_mint().key, &v.fee_recipient)?;
        let seeds: &[&[u8]] = &[b"vault", v.lp_mint.as_ref(), &[v.bump]];
        invoke_signed(&ix_transfer(c.v_usdc().key, c.usdc_mint().key, fee_usdc.key, c.vault().key, fee, USDC_DECIMALS), &[c.v_usdc().clone(), c.usdc_mint().clone(), fee_usdc.clone(), c.vault().clone()], &[seeds])?;
    }
    let idle_u = bal(c.v_usdc());
    let idle_t = bal(c.v_mint());
    if idle_u < MIN_ZAP && idle_t == 0 {
        return Err(E::ZeroAmount.into()); // nothing to compound yet
    }
    let lp = c.zap(&v, idle_u, idle_t)?;
    c.farm_cpi(&v, coupon_farm::ix::STAKE, lp, caller)?;
    v.total_lp = v.total_lp.checked_add(lp).ok_or(E::Math)?;
    v.harvests += 1;
    v.last_harvest_ts = now()?;
    v.harvested_usdc = v.harvested_usdc.checked_add(claimed).ok_or(E::Math)?;
    v.fees_usdc = v.fees_usdc.checked_add(fee).ok_or(E::Math)?;
    v.write(&mut c.vault().try_borrow_mut_data()?);
    msg!("event:vault_harvest vault={} caller={} usdc={} fee={} lp={} total_lp={} total_shares={}", c.vault().key, caller.key, claimed, fee, lp, v.total_lp, v.total_shares);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn layout_roundtrip() {
        let v = Vault { lp_mint: Pubkey::new_unique(), mint: Pubkey::new_unique(), pool: Pubkey::new_unique(), farm: Pubkey::new_unique(), fee_recipient: Pubkey::new_unique(), fee_bps: 150, bump: 9, total_shares: 1, total_lp: 2, harvests: 3, last_harvest_ts: 4, harvested_usdc: 5, fees_usdc: 6, created_ts: 7, deposits: 8 };
        let mut d = vec![0u8; VAULT_LEN];
        v.write(&mut d);
        assert_eq!(Vault::read(&d).unwrap(), v);
        let p = Position { vault: Pubkey::new_unique(), owner: Pubkey::new_unique(), shares: 10, lp_in: 11, bump: 3 };
        let mut d = vec![0u8; POS_LEN];
        p.write(&mut d);
        assert_eq!(Position::read(&d).unwrap(), p);
    }
    #[test]
    fn zap_balances_pool() {
        // after swapping s of a into a 1e12/1e12 pool, the leftover and the output match the new ratio
        let (r_in, r_out, a) = (1_000_000_000_000u64, 1_000_000_000_000u64, 10_000_000_000u64);
        let s = zap_swap_amount(a, r_in);
        let out = swap_out(s, r_in, r_out).unwrap();
        let (ri, ro) = (r_in + s, r_out - out);
        let left = a - s;
        let need = (out as u128 * ri as u128 / ro as u128) as u64;
        assert!(left.abs_diff(need) * 10_000 / a < 2, "left {left} need {need}");
    }
    #[test]
    fn shares_track_lp() {
        let mut v = Vault::default();
        assert_eq!(v.shares_for(100).unwrap(), 100);
        v.total_shares = 100;
        v.total_lp = 110; // a harvest added 10 LP
        assert_eq!(v.shares_for(110).unwrap(), 100);
        assert_eq!(v.lp_for(50).unwrap(), 55);
    }
}
