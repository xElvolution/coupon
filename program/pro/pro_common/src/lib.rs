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
}
impl From<ProError> for ProgramError {
    fn from(e: ProError) -> Self {
        msg!("error: {:?}", e);
        ProgramError::Custom(e as u32)
    }
}
pub type PE = ProError;

pub const YEAR: i64 = 365 * 24 * 3600;
pub const ATA_PROGRAM: Pubkey = solana_program::pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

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

/// Spot price of a pool in micro USDC per whole token (8 decimals), from its two reserve accounts.
pub fn spot_price(res_tok: &AccountInfo, res_usdc: &AccountInfo, mint: &Pubkey, usdc: &Pubkey, pool: &Pubkey) -> Result<u64, ProgramError> {
    let rt = check_ta(res_tok, mint, pool)?;
    let ru = check_ta(res_usdc, usdc, pool)?;
    if rt == 0 || ru == 0 {
        return Err(E::EmptyPool.into());
    }
    to64(div(mul(ru as u128, 100_000_000)?, rt as u128)?)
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

pub fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[owner.as_ref(), TOKEN_2022.as_ref(), mint.as_ref()], &ATA_PROGRAM).0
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
    let rt = check_ta(&slice[5], mint, slice[2].key)?;
    let ru = check_ta(&slice[6], usdc, slice[2].key)?;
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
}
