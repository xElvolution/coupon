//! Shared code for coupon_lend and coupon_desk: error codes, readers for coupon_vault markets and
//! coupon_market pools, and the CPI builders both programs use to trade through the 0.30% pools
//! and to move coupon (d) tokens, whose transfer hook needs extra accounts.

use coupon_common::*;
use solana_program::{
    account_info::AccountInfo,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction},
    msg,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey::Pubkey,
};

pub use coupon_common;


/// Error codes 40 and up, so they never collide with the shared COUPON codes (1 to 14).
#[derive(Debug, Clone, Copy)]
#[repr(u32)]
pub enum ProError {
    NotDue = 40,
    Expired = 41,
    Unhealthy = 42,
    Healthy = 43,
    PoolCash = 44,
    Closed = 45,
    BadParams = 46,
    Paused = 47,
    KeeperOnly = 48,
    HasDebt = 49,
    Nothing = 50,
    PriceGuard = 51,
    StalePrice = 52,
    WideConfidence = 53,
    UnverifiedPrice = 54,
    NoOracle = 55,
    DepthCap = 56,
}
impl From<ProError> for ProgramError {
    fn from(e: ProError) -> Self {
        msg!("error: {:?}", e);
        ProgramError::Custom(e as u32)
    }
}
pub type PE = ProError;

pub const YEAR: i64 = 365 * 24 * 3600;

/// The fields of a coupon_vault market account this code needs (layout from coupon_vault).
pub struct VaultMarket {
    pub x: Pubkey,
    pub p: Pubkey,
    pub d: Pubkey,
    pub maturity: i64,
}
pub fn load_vault_market(a: &AccountInfo) -> Result<VaultMarket, ProgramError> {
    if a.owner != &VAULT_ID {
        return Err(E::BadAccount.into());
    }
    let d = a.try_borrow_data()?;
    if d.len() < 145 || &d[..8] != b"CPNMKT01" {
        return Err(E::BadAccount.into());
    }
    let m = VaultMarket { x: rd_pk(&d, 8), p: rd_pk(&d, 40), d: rd_pk(&d, 72), maturity: rd_i64(&d, 128) };
    let (k, _) = Pubkey::find_program_address(&[b"market", m.x.as_ref()], &VAULT_ID);
    if a.key != &k {
        return Err(E::BadAccount.into());
    }
    Ok(m)
}

/// A coupon_market pool for `mint`: checks the PDA, the owner and the vault market it belongs to.
pub fn check_pool(pool: &AccountInfo, mint: &Pubkey, vault_market: &Pubkey) -> ProgramResult {
    let (k, _) = Pubkey::find_program_address(&[b"pool", mint.as_ref()], &MARKET_ID);
    if pool.key != &k || pool.owner != &MARKET_ID {
        return Err(E::EmptyPool.into());
    }
    let d = pool.try_borrow_data()?;
    if d.len() < 137 || &d[..8] != b"CPNPOOL1" || &rd_pk(&d, 8) != vault_market || &rd_pk(&d, 72) != mint {
        return Err(E::BadAccount.into());
    }
    Ok(())
}

/// The two reserves of a coupon_market pool: they must be the pool's associated token accounts.
/// A token account that merely has the right mint and owner is not enough: anyone can create one
/// with a single unit in it and quote a price of their choosing.
pub fn pool_reserves(res_tok: &AccountInfo, res_usdc: &AccountInfo, mint: &Pubkey, usdc: &Pubkey, pool: &Pubkey) -> Result<(u64, u64), ProgramError> {
    if res_tok.key != &ata(pool, mint) || res_usdc.key != &ata(pool, usdc) {
        msg!("pool reserve is not the pool's associated account");
        return Err(E::BadAccount.into());
    }
    let rt = check_ta(res_tok, mint, pool)?;
    let ru = check_ta(res_usdc, usdc, pool)?;
    if rt == 0 || ru == 0 {
        return Err(E::EmptyPool.into());
    }
    Ok((rt, ru))
}

/// Spot price of a pool in micro USDC per whole token (8 decimals), from its two reserve accounts.
pub fn spot_price(res_tok: &AccountInfo, res_usdc: &AccountInfo, mint: &Pubkey, usdc: &Pubkey, pool: &Pubkey) -> Result<u64, ProgramError> {
    let (rt, ru) = pool_reserves(res_tok, res_usdc, mint, usdc, pool)?;
    px_of(rt, ru)
}
pub fn px_of(rt: u64, ru: u64) -> Result<u64, ProgramError> {
    to64(div(mul(ru as u128, 100_000_000)?, rt as u128)?)
}

// ---------- Pyth ----------
pub const PYTH_RECEIVER: Pubkey = solana_program::pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const PRICE_UPDATE_V2_DISC: [u8; 8] = [34, 241, 35, 99, 157, 126, 244, 205];
/// A fully verified Pyth PriceUpdateV2 for `feed`: (price in micro USD, publish time).
pub fn read_pyth(a: &AccountInfo, feed: &[u8; 32], now: i64, max_age: u32, max_conf_bps: u16) -> Result<(u64, i64), ProgramError> {
    if a.owner != &PYTH_RECEIVER {
        return Err(E::BadAccount.into());
    }
    let d = a.try_borrow_data()?;
    if d.len() < 101 || d[..8] != PRICE_UPDATE_V2_DISC {
        return Err(E::BadAccount.into());
    }
    // verification_level: 0 = Partial { num_signatures: u8 }, 1 = Full
    if d[40] != 1 {
        return Err(PE::UnverifiedPrice.into());
    }
    if &d[41..73] != feed {
        return Err(E::BadAccount.into());
    }
    let price = i64::from_le_bytes(d[73..81].try_into().unwrap());
    let conf = u64::from_le_bytes(d[81..89].try_into().unwrap());
    let expo = i32::from_le_bytes(d[89..93].try_into().unwrap());
    let ts = i64::from_le_bytes(d[93..101].try_into().unwrap());
    if price <= 0 {
        return Err(E::BadData.into());
    }
    if ts.saturating_add(max_age as i64) < now {
        return Err(PE::StalePrice.into());
    }
    let scale = |v: u128| -> Result<u64, ProgramError> {
        let e = expo + 6;
        if !(-30..=30).contains(&e) {
            return Err(E::BadData.into());
        }
        let r = if e >= 0 { v.checked_mul(10u128.pow(e as u32)).ok_or(E::Math)? } else { v / 10u128.pow((-e) as u32) };
        to64(r)
    };
    let p = scale(price as u128)?;
    let c = scale(conf as u128)?;
    if p == 0 {
        return Err(E::BadData.into());
    }
    if (c as u128) * 10_000 > (p as u128) * (max_conf_bps as u128) {
        return Err(PE::WideConfidence.into());
    }
    Ok((p, ts))
}

/// Oracle bounds for one coupon market from the xStock's Pyth price `x` (micro USD): a coupon is
/// worth at most `cap_bps` of the stock, and a share (stock minus coupon) between `x - that` and `x`.
pub fn coupon_cap(x: u64, cap_bps: u16) -> u64 {
    ((x as u128) * (cap_bps as u128) / 10_000) as u64
}
pub fn bound_d(px: u64, x: u64, cap_bps: u16) -> u64 {
    px.min(coupon_cap(x, cap_bps))
}
pub fn bound_p(px: u64, x: u64, cap_bps: u16) -> u64 {
    px.clamp(x.saturating_sub(coupon_cap(x, cap_bps)), x)
}
/// Highest price at which `total_units` of collateral can be valued so the whole market never
/// borrows against more than `depth_bps` of the coupon pool's USDC reserve.
pub fn depth_px(pool_usdc: u64, depth_bps: u16, total_units: u64) -> Result<u64, ProgramError> {
    if total_units == 0 {
        return Ok(u64::MAX);
    }
    let cap_usdc = mul(pool_usdc as u128, depth_bps as u128)? / 10_000;
    Ok(div(mul(cap_usdc, 100_000_000)?, total_units as u128)?.min(u64::MAX as u128) as u64)
}
/// Least output a keeper filled slice may take: within `max_bps` of the reference price.
pub fn slice_floor(buy: bool, amount_in: u64, ref_px: u64, max_bps: u16) -> Result<u64, ProgramError> {
    if ref_px == 0 {
        return Err(PE::NoOracle.into());
    }
    if buy {
        // pay at most ref * (1 + max): tokens out >= usdc_in / (ref * (1 + max))
        let worst = mul(ref_px as u128, 10_000 + max_bps as u128)? / 10_000;
        to64(div(mul(amount_in as u128, 100_000_000)?, worst)?)
    } else {
        let worst = mul(ref_px as u128, 10_000u128.saturating_sub(max_bps as u128))? / 10_000;
        to64(div(mul(amount_in as u128, worst)?, 100_000_000)?)
    }
}

/// Value in USDC base units of `amount` token base units (8 decimals) at `px` micro USDC per token.
pub fn value_of(amount: u64, px: u64) -> Result<u64, ProgramError> {
    to64(div(mul(amount as u128, px as u128)?, 100_000_000)?)
}
/// Token base units bought by `usdc` base units at `px`.
pub fn units_for(usdc: u64, px: u64) -> Result<u64, ProgramError> {
    if px == 0 {
        return Err(E::Math.into());
    }
    to64(div(mul(usdc as u128, 100_000_000)?, px as u128)?)
}

/// Moves a risk price toward the pool price by at most 10% per hour of elapsed time, so one trade
/// that pushes the pool cannot move it far.
pub fn step_price(ema: u64, spot: u64, dt: i64) -> u64 {
    if ema == 0 {
        return spot;
    }
    let dt = dt.clamp(0, 3600) as u128;
    let max = (ema as u128) * 1000 * dt / (10_000 * 3600);
    let max = max as u64;
    if spot > ema {
        ema + (spot - ema).min(max)
    } else {
        ema - (ema - spot).min(max)
    }
}


/// Token balance of a token account that must belong to `owner` and `mint`.
pub fn bal(a: &AccountInfo, mint: &Pubkey, owner: &Pubkey) -> Result<u64, ProgramError> {
    check_ta(a, mint, owner)
}

/// TransferChecked signed by a PDA, with the transfer hook accounts appended (empty for plain mints).
#[allow(clippy::too_many_arguments)]
pub fn pda_transfer<'a>(src: &AccountInfo<'a>, mint: &AccountInfo<'a>, dst: &AccountInfo<'a>, auth: &AccountInfo<'a>, amount: u64, dec: u8, extra: &[AccountInfo<'a>], seeds: &[&[u8]]) -> ProgramResult {
    if amount == 0 {
        return Ok(());
    }
    let ix = ix_transfer_extra(src.key, mint.key, dst.key, auth.key, amount, dec, extra);
    let mut infos = vec![src.clone(), mint.clone(), dst.clone(), auth.clone()];
    infos.extend(extra.iter().cloned());
    invoke_signed(&ix, &infos, &[seeds])
}
/// Same, signed by the transaction signer.
pub fn user_transfer<'a>(src: &AccountInfo<'a>, mint: &AccountInfo<'a>, dst: &AccountInfo<'a>, auth: &AccountInfo<'a>, amount: u64, dec: u8, extra: &[AccountInfo<'a>]) -> ProgramResult {
    if amount == 0 {
        return Ok(());
    }
    let ix = ix_transfer_extra(src.key, mint.key, dst.key, auth.key, amount, dec, extra);
    let mut infos = vec![src.clone(), mint.clone(), dst.clone(), auth.clone()];
    infos.extend(extra.iter().cloned());
    solana_program::program::invoke(&ix, &infos)
}

/// Token-2022 CloseAccount signed by a PDA owner; rent goes to `dest`.
pub fn pda_close<'a>(acc: &AccountInfo<'a>, dest: &AccountInfo<'a>, owner: &AccountInfo<'a>, seeds: &[&[u8]]) -> ProgramResult {
    let ix = Instruction {
        program_id: TOKEN_2022,
        accounts: vec![AccountMeta::new(*acc.key, false), AccountMeta::new(*dest.key, false), AccountMeta::new_readonly(*owner.key, true)],
        data: vec![9u8],
    };
    invoke_signed(&ix, &[acc.clone(), dest.clone(), owner.clone()], &[seeds])
}

/// The 22 fixed accounts coupon_market `trade` takes, then the hook accounts for a d pool.
pub const TRADE_FIXED: usize = 22;
/// Accounts a d transfer needs after the four TransferChecked accounts:
/// metas, vault market, x mint, source position, destination position, rent payer, system, coupon_vault.
pub const HOOK_LEN: usize = 8;

/// Calls coupon_market swap_sell (2) or swap_buy (3) with `slice` as its accounts, in coupon_market
/// order, where slice[0] is the PDA trading (it signs with `seeds`).
pub fn cpi_trade<'a>(market_prog: &AccountInfo<'a>, slice: &[AccountInfo<'a>], tag: u8, amount: u64, min_out: u64, seeds: &[&[u8]]) -> ProgramResult {
    expect_key(market_prog, &MARKET_ID)?;
    let metas: Vec<AccountMeta> = slice
        .iter()
        .enumerate()
        .map(|(i, a)| AccountMeta { pubkey: *a.key, is_signer: i == 0, is_writable: a.is_writable })
        .collect();
    let mut data = vec![tag];
    data.extend_from_slice(&amount.to_le_bytes());
    data.extend_from_slice(&min_out.to_le_bytes());
    let ix = Instruction { program_id: MARKET_ID, accounts: metas, data };
    let mut infos: Vec<AccountInfo<'a>> = slice.to_vec();
    infos.push(market_prog.clone());
    invoke_signed(&ix, &infos, &[seeds])
}

/// Checks the trade slice belongs to `user`, the pool of `mint` and the configured USDC mint,
/// and returns (token reserve, usdc reserve).
pub fn check_trade_slice(slice: &[AccountInfo], user: &Pubkey, mint: &Pubkey, usdc: &Pubkey, vault_market: &Pubkey) -> Result<(u64, u64), ProgramError> {
    if slice.len() < TRADE_FIXED {
        return Err(ProgramError::NotEnoughAccountKeys);
    }
    expect_key(&slice[0], user)?;
    check_pool(&slice[2], mint, vault_market)?;
    expect_key(&slice[3], mint)?;
    expect_key(&slice[4], usdc)?;
    let (rt, ru) = pool_reserves(&slice[5], &slice[6], mint, usdc, slice[2].key)?;
    check_ta(&slice[8], mint, user)?;
    check_ta(&slice[9], usdc, user)?;
    expect_key(&slice[15], vault_market)?;
    Ok((rt, ru))
}

/// Checked multiply and divide that only build the error when they fail (the shared helpers build
/// it eagerly, which logs a line on every call).
pub fn mul(a: u128, b: u128) -> Result<u128, ProgramError> {
    a.checked_mul(b).ok_or_else(|| E::Math.into())
}
pub fn div(a: u128, b: u128) -> Result<u128, ProgramError> {
    a.checked_div(b).ok_or_else(|| E::Math.into())
}

pub fn wr_u64(d: &mut [u8], o: usize, v: u64) {
    d[o..o + 8].copy_from_slice(&v.to_le_bytes());
}
pub fn wr_i64(d: &mut [u8], o: usize, v: i64) {
    d[o..o + 8].copy_from_slice(&v.to_le_bytes());
}
pub fn rd_u128(d: &[u8], o: usize) -> u128 {
    u128::from_le_bytes(d[o..o + 16].try_into().unwrap())
}
pub fn wr_u128(d: &mut [u8], o: usize, v: u128) {
    d[o..o + 16].copy_from_slice(&v.to_le_bytes());
}
pub fn rd_u16(d: &[u8], o: usize) -> u16 {
    u16::from_le_bytes([d[o], d[o + 1]])
}
pub fn wr_u16(d: &mut [u8], o: usize, v: u16) {
    d[o..o + 2].copy_from_slice(&v.to_le_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn risk_price_moves_at_most_ten_percent_an_hour() {
        assert_eq!(step_price(0, 5_000_000, 10), 5_000_000);
        assert_eq!(step_price(1_000_000, 2_000_000, 3600), 1_100_000);
        assert_eq!(step_price(1_000_000, 2_000_000, 360), 1_010_000);
        assert_eq!(step_price(1_000_000, 500_000, 7200), 900_000);
        assert_eq!(step_price(1_000_000, 1_004_000, 3600), 1_004_000);
        assert_eq!(step_price(1_000_000, 2_000_000, 0), 1_000_000);
    }
    #[test]
    fn value_units_roundtrip() {
        let px = 3_250_000; // $3.25 per coupon
        assert_eq!(value_of(200_000_000, px).unwrap(), 6_500_000);
        assert_eq!(units_for(6_500_000, px).unwrap(), 200_000_000);
    }

    use solana_program::account_info::AccountInfo;

    fn token_acc(mint: &Pubkey, owner: &Pubkey, amount: u64) -> Vec<u8> {
        let mut d = vec![0u8; 165];
        d[..32].copy_from_slice(mint.as_ref());
        d[32..64].copy_from_slice(owner.as_ref());
        d[64..72].copy_from_slice(&amount.to_le_bytes());
        d[108] = 1;
        d
    }
    fn with_acc<R>(key: Pubkey, owner: Pubkey, mut data: Vec<u8>, f: impl FnOnce(&AccountInfo) -> R) -> R {
        let mut lam = 1_000_000u64;
        let ai = AccountInfo::new(&key, false, false, &mut lam, &mut data, &owner, false, 0);
        f(&ai)
    }

    #[test]
    fn spot_price_rejects_a_reserve_that_is_not_the_pools_ata() {
        let (pool, mint, usdc) = (Pubkey::new_unique(), Pubkey::new_unique(), Pubkey::new_unique());
        let (rt_key, ru_key) = (ata(&pool, &mint), ata(&pool, &usdc));
        // the real reserves: 1000 tokens and 3000 USDC, $3 a token
        let px = with_acc(rt_key, TOKEN_2022, token_acc(&mint, &pool, 1_000 * 100_000_000), |rt| {
            with_acc(ru_key, TOKEN_2022, token_acc(&usdc, &pool, 3_000 * 1_000_000), |ru| spot_price(rt, ru, &mint, &usdc, &pool))
        });
        assert_eq!(px.unwrap(), 3_000_000);
        // an attacker's token account with the right mint and the pool as owner, holding 1 unit
        let fake = Pubkey::new_unique();
        let r = with_acc(fake, TOKEN_2022, token_acc(&mint, &pool, 1), |rt| {
            with_acc(ru_key, TOKEN_2022, token_acc(&usdc, &pool, 3_000 * 1_000_000), |ru| spot_price(rt, ru, &mint, &usdc, &pool))
        });
        assert!(r.is_err(), "a fake 1 unit reserve must not price the pool");
        let r = with_acc(rt_key, TOKEN_2022, token_acc(&mint, &pool, 1_000 * 100_000_000), |rt| {
            with_acc(fake, TOKEN_2022, token_acc(&usdc, &pool, u64::MAX / 2), |ru| spot_price(rt, ru, &mint, &usdc, &pool))
        });
        assert!(r.is_err(), "a fake USDC reserve must not price the pool");
    }

    fn pyth_data(feed: &[u8; 32], price: i64, conf: u64, expo: i32, ts: i64, full: bool) -> Vec<u8> {
        let mut d = vec![0u8; 134];
        d[..8].copy_from_slice(&PRICE_UPDATE_V2_DISC);
        let mut o = 40;
        if full { d[o] = 1; o += 1; } else { d[o] = 0; d[o + 1] = 3; o += 2; }
        d[o..o + 32].copy_from_slice(feed);
        o += 32;
        d[o..o + 8].copy_from_slice(&price.to_le_bytes());
        d[o + 8..o + 16].copy_from_slice(&conf.to_le_bytes());
        d[o + 16..o + 20].copy_from_slice(&expo.to_le_bytes());
        d[o + 20..o + 28].copy_from_slice(&ts.to_le_bytes());
        d
    }
    #[test]
    fn pyth_reader_checks_owner_feed_age_confidence_and_verification() {
        let feed = [7u8; 32];
        let k = Pubkey::new_unique();
        let ok = with_acc(k, PYTH_RECEIVER, pyth_data(&feed, 34_000_000_000, 10_000_000, -8, 1_000, true), |a| read_pyth(a, &feed, 1_030, 60, 100));
        assert_eq!(ok.unwrap(), (340_000_000, 1_000));
        assert!(with_acc(k, Pubkey::new_unique(), pyth_data(&feed, 34_000_000_000, 0, -8, 1_000, true), |a| read_pyth(a, &feed, 1_030, 60, 100)).is_err(), "fake owner");
        assert!(with_acc(k, PYTH_RECEIVER, pyth_data(&[8u8; 32], 34_000_000_000, 0, -8, 1_000, true), |a| read_pyth(a, &feed, 1_030, 60, 100)).is_err(), "other feed");
        assert_eq!(with_acc(k, PYTH_RECEIVER, pyth_data(&feed, 34_000_000_000, 0, -8, 1_000, true), |a| read_pyth(a, &feed, 1_061, 60, 100)), Err(PE::StalePrice.into()));
        assert_eq!(with_acc(k, PYTH_RECEIVER, pyth_data(&feed, 34_000_000_000, 0, -8, 1_000, false), |a| read_pyth(a, &feed, 1_030, 60, 100)), Err(PE::UnverifiedPrice.into()));
        assert_eq!(with_acc(k, PYTH_RECEIVER, pyth_data(&feed, 34_000_000_000, 400_000_000, -8, 1_000, true), |a| read_pyth(a, &feed, 1_030, 60, 100)), Err(PE::WideConfidence.into()));
    }

    #[test]
    fn coupon_and_share_prices_stay_inside_the_pyth_bounds() {
        let x = 340_000_000; // $340 stock, coupon capped at 3% = $10.20
        assert_eq!(coupon_cap(x, 300), 10_200_000);
        assert_eq!(bound_d(2_000_000, x, 300), 2_000_000, "a fair coupon price passes");
        assert_eq!(bound_d(500_000_000, x, 300), 10_200_000, "a pumped coupon is capped");
        assert_eq!(bound_p(900_000_000, x, 300), x, "a share is never above the stock");
        assert_eq!(bound_p(1, x, 300), x - 10_200_000, "nor below stock minus the coupon cap");
        // the walk: a pumped pool spot fed to the risk price every hour never passes the cap
        let mut ema = 2_000_000u64;
        for _ in 0..200 {
            ema = bound_d(step_price(bound_d(ema, x, 300), bound_d(1_000_000_000, x, 300), 3600), x, 300);
        }
        assert_eq!(ema, 10_200_000);
    }

    #[test]
    fn depth_cap_limits_the_whole_market() {
        // $10k of USDC in the coupon pool, 1x depth, 5,000 coupons locked: at most $2 a coupon
        assert_eq!(depth_px(10_000_000_000, 10_000, 5_000 * 100_000_000).unwrap(), 2_000_000);
        assert_eq!(depth_px(10_000_000_000, 10_000, 0).unwrap(), u64::MAX);
    }

    #[test]
    fn keeper_slices_cannot_fill_far_from_the_reference() {
        // $100 buy at a $2 reference with 3% slack: at least 48.54 coupons, whatever min_out says
        assert_eq!(slice_floor(true, 100_000_000, 2_000_000, 300).unwrap(), 4_854_368_932);
        // selling 50 coupons at $2: at least $97
        assert_eq!(slice_floor(false, 5_000_000_000, 2_000_000, 300).unwrap(), 97_000_000);
        assert!(slice_floor(true, 1, 0, 300).is_err());
    }
}
