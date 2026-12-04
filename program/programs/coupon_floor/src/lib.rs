//! coupon_floor v2: dividend floor cover backed by a USDC reserve, settled by anyone.
//!
//! A cover promises at least `floor` USD per xStock share on the next dividend before `maturity`.
//! The dividend is read from the xStock mint itself: Backed pays dividends by raising the Token-2022
//! ScaledUiAmount multiplier, so the dividend per share in shares is (m_now - m0) / m0, where m0 is
//! the multiplier snapshotted when the cover was bought. Nobody supplies the dividend amount.
//! Only the USD value of one share is attested, by the keeper, into the series account, under
//! bounds: positive, a capped move per update, and a maximum age at settlement.
//!
//! Settlement is permissionless. Once the multiplier has risen (a dividend landed) or maturity has
//! passed with no rise (no dividend, which pays the full floor), any signer may call `settle`; the
//! payout always goes to the cover owner's USDC account, never to the caller.
//!
//! Pricing is on chain, per series, set by the admin from the declared or expected dividend:
//! `max_floor_micro` caps the floor a buyer may pick, `fee_bps` is the fee rate on the max payout,
//! and `next_ex_ts` is the expected ex-date of the next dividend. A cover can only be bought at least
//! `cutoff` before that ex-date, must mature at least `grace` after it, and the "no dividend, pay the
//! full floor" case only applies once that ex-date plus grace has passed. A cover cannot be bought
//! while the mint has a multiplier change scheduled (the amount would already be known).
//!
//! Corporate actions: a multiplier rise above `max_div_bps` is not a dividend (a split, for example).
//! Such a cover ends with the fee refunded and nothing else paid.
//!
//! Solvency: the config tracks `outstanding`, the sum of the maximum payouts (floor x shares) of
//! every open cover. A new cover is refused unless the vault, after taking the fee, holds at least
//! `outstanding + max payout`. The admin can only withdraw what sits above `outstanding`.
//!
//! Accounts (PDAs):
//!   config   ["config"]            admin, keeper, usdc, outstanding, counters, params
//!   auth     ["auth"]              vault token account owner (signs payouts)
//!   vault    ["vault"]             USDC (Token-2022) reserve
//!   series   ["series", x_mint]    symbol, x_mint, attested share price and time
//!   cover    ["cover", owner, nonce]
//!
//! Instructions:
//!   0 init(keeper, max_age u32, max_move_bps u16, grace u32, cutoff u32, max_div_bps u16)   admin
//!   1 set_params(keeper, max_age, max_move_bps, paused u8, grace, cutoff, max_div_bps)   admin
//!   2 add_series(symbol [u8;8])                   admin
//!   3 post_price(price_micro u64)                 admin (sets the anchor), or keeper within
//!                                                 max_move_bps of both the last price and the anchor
//!   4 buy_cover(floor u64, shares u64, maturity i64, fee u64, nonce u64)   user
//!   5 settle()                                    anyone
//!   6 withdraw_excess(amount u64)                 admin, never below outstanding
//!   7 set_series(next_ex_ts i64, max_floor u64, fee_bps u16)   admin
use coupon_common::{check_ta, rd_i64, rd_pk, rd_u64, read_scaled, TOKEN_2022, USDC_DECIMALS, X_DECIMALS};
use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction},
    msg,
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};

solana_program::declare_id!("2phh7ZLPS5GRdyXZmE9RpsrWdgoAD61nQUg7NYMr1Tcp");

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub const TAG_CFG: &[u8; 8] = b"CFLCFG02";
pub const TAG_SER: &[u8; 8] = b"CFLSER02";
pub const TAG_COV: &[u8; 8] = b"CFLCOV02";
pub const CFG_LEN: usize = 192;
pub const SER_LEN: usize = 128;
pub const COV_LEN: usize = 200;
/// Minimum fee: 0.01 USDC and 5% of the maximum payout.
pub const MIN_FEE_MICRO: u64 = 10_000;
pub const MIN_FEE_BPS: u64 = 500;
/// Cover terms: at least one day, at most 400 days, and always past the series' ex-date + grace.
pub const MIN_TERM: i64 = 86_400;
/// Fee rate floor for a series, in bps of the max payout.
pub const MIN_FEE_RATE_BPS: u16 = 500;
pub const MAX_TERM: i64 = 400 * 86_400;

/// Error codes. 1 to 14 match the shared coupon table; 20 and up are floor specific.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
pub enum FloorError {
    BadAccount = 1,
    Unauthorized = 2,
    Math = 3,
    ZeroAmount = 7,
    BadData = 10,
    AlreadyInitialized = 14,
    Insolvent = 20,
    NotSettleable = 21,
    StalePrice = 22,
    PriceMove = 23,
    Paused = 24,
    BadTerm = 25,
    FeeTooLow = 26,
    AlreadySettled = 27,
    NoPrice = 28,
    FloorTooHigh = 29,
    NoExDate = 30,
    PendingMultiplier = 31,
}
impl From<FloorError> for ProgramError {
    fn from(e: FloorError) -> Self {
        msg!("floor error: {:?}", e);
        ProgramError::Custom(e as u32)
    }
}
use FloorError as FE;

pub mod ix {
    pub const INIT: u8 = 0;
    pub const SET_PARAMS: u8 = 1;
    pub const ADD_SERIES: u8 = 2;
    pub const POST_PRICE: u8 = 3;
    pub const BUY_COVER: u8 = 4;
    pub const SETTLE: u8 = 5;
    pub const WITHDRAW_EXCESS: u8 = 6;
    pub const SET_SERIES: u8 = 7;
}

pub fn process<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    if pid != &ID {
        return Err(FE::BadAccount.into());
    }
    let (&tag, rest) = data.split_first().ok_or(FE::BadData)?;
    match tag {
        ix::INIT => init(pid, a, rest),
        ix::SET_PARAMS => set_params(pid, a, rest),
        ix::ADD_SERIES => add_series(pid, a, rest),
        ix::POST_PRICE => post_price(pid, a, rest),
        ix::BUY_COVER => buy_cover(pid, a, rest),
        ix::SETTLE => settle(pid, a),
        ix::WITHDRAW_EXCESS => withdraw_excess(pid, a, rest),
        ix::SET_SERIES => set_series(pid, a, rest),
        _ => Err(FE::BadData.into()),
    }
}

// ---------- state ----------
pub struct Config {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub usdc: Pubkey,
    /// sum of floor x shares over every open cover, USDC micro
    pub outstanding: u64,
    pub open_count: u64,
    pub total_covers: u64,
    pub total_fees: u64,
    pub total_paid: u64,
    pub max_age: u32,
    pub max_move_bps: u16,
    pub paused: u8,
    /// seconds after the expected ex-date before "no dividend" pays
    pub grace: u32,
    /// buys close this many seconds before the expected ex-date
    pub cutoff: u32,
    /// a multiplier rise above this is a corporate action, not a dividend
    pub max_div_bps: u16,
    pub bump: u8,
    pub auth_bump: u8,
    pub vault_bump: u8,
}
impl Config {
    pub fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < CFG_LEN || &d[0..8] != TAG_CFG {
            return Err(FE::BadAccount.into());
        }
        Ok(Self {
            admin: rd_pk(d, 8),
            keeper: rd_pk(d, 40),
            usdc: rd_pk(d, 72),
            outstanding: rd_u64(d, 104),
            open_count: rd_u64(d, 112),
            total_covers: rd_u64(d, 120),
            total_fees: rd_u64(d, 128),
            total_paid: rd_u64(d, 136),
            max_age: u32::from_le_bytes(d[144..148].try_into().unwrap()),
            max_move_bps: u16::from_le_bytes(d[148..150].try_into().unwrap()),
            paused: d[150],
            bump: d[151],
            auth_bump: d[152],
            vault_bump: d[153],
            grace: u32::from_le_bytes(d[156..160].try_into().unwrap()),
            cutoff: u32::from_le_bytes(d[160..164].try_into().unwrap()),
            max_div_bps: u16::from_le_bytes(d[164..166].try_into().unwrap()),
        })
    }
    pub fn write(&self, d: &mut [u8]) {
        d[0..8].copy_from_slice(TAG_CFG);
        d[8..40].copy_from_slice(self.admin.as_ref());
        d[40..72].copy_from_slice(self.keeper.as_ref());
        d[72..104].copy_from_slice(self.usdc.as_ref());
        d[104..112].copy_from_slice(&self.outstanding.to_le_bytes());
        d[112..120].copy_from_slice(&self.open_count.to_le_bytes());
        d[120..128].copy_from_slice(&self.total_covers.to_le_bytes());
        d[128..136].copy_from_slice(&self.total_fees.to_le_bytes());
        d[136..144].copy_from_slice(&self.total_paid.to_le_bytes());
        d[144..148].copy_from_slice(&self.max_age.to_le_bytes());
        d[148..150].copy_from_slice(&self.max_move_bps.to_le_bytes());
        d[150] = self.paused;
        d[151] = self.bump;
        d[152] = self.auth_bump;
        d[153] = self.vault_bump;
        d[156..160].copy_from_slice(&self.grace.to_le_bytes());
        d[160..164].copy_from_slice(&self.cutoff.to_le_bytes());
        d[164..166].copy_from_slice(&self.max_div_bps.to_le_bytes());
    }
}

pub struct Series {
    pub symbol: [u8; 8],
    pub x_mint: Pubkey,
    pub price_micro: u64,
    pub price_ts: i64,
    pub bump: u8,
    /// last admin price; the keeper stays within max_move_bps of it
    pub anchor_micro: u64,
    pub next_ex_ts: i64,
    pub max_floor_micro: u64,
    pub fee_bps: u16,
}
impl Series {
    pub fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < SER_LEN || &d[0..8] != TAG_SER {
            return Err(FE::BadAccount.into());
        }
        Ok(Self {
            symbol: d[8..16].try_into().unwrap(), x_mint: rd_pk(d, 16), price_micro: rd_u64(d, 48), price_ts: rd_i64(d, 56), bump: d[64],
            anchor_micro: rd_u64(d, 72), next_ex_ts: rd_i64(d, 80), max_floor_micro: rd_u64(d, 88),
            fee_bps: u16::from_le_bytes(d[96..98].try_into().unwrap()),
        })
    }
    pub fn write(&self, d: &mut [u8]) {
        d[0..8].copy_from_slice(TAG_SER);
        d[8..16].copy_from_slice(&self.symbol);
        d[16..48].copy_from_slice(self.x_mint.as_ref());
        d[48..56].copy_from_slice(&self.price_micro.to_le_bytes());
        d[56..64].copy_from_slice(&self.price_ts.to_le_bytes());
        d[64] = self.bump;
        d[72..80].copy_from_slice(&self.anchor_micro.to_le_bytes());
        d[80..88].copy_from_slice(&self.next_ex_ts.to_le_bytes());
        d[88..96].copy_from_slice(&self.max_floor_micro.to_le_bytes());
        d[96..98].copy_from_slice(&self.fee_bps.to_le_bytes());
    }
}

/// state: 0 open, 1 settled (paid or nothing owed; `payout` tells which),
/// 2 ended by a corporate action (fee refunded in `payout`)
pub struct Cover {
    pub owner: Pubkey,
    pub series: Pubkey,
    pub symbol: [u8; 8],
    pub floor_micro: u64,
    pub shares: u64,
    pub fee: u64,
    pub m0: u64,
    pub start: i64,
    pub maturity: i64,
    pub nonce: u64,
    pub state: u8,
    pub bump: u8,
    pub payout: u64,
    pub actual_micro: u64,
    pub settled_at: i64,
    pub m_end: u64,
    pub price_micro: u64,
    /// the series' expected ex-date when the cover was bought
    pub ex_ts: i64,
}
impl Cover {
    pub fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < COV_LEN || &d[0..8] != TAG_COV {
            return Err(FE::BadAccount.into());
        }
        Ok(Self {
            owner: rd_pk(d, 8),
            series: rd_pk(d, 40),
            symbol: d[72..80].try_into().unwrap(),
            floor_micro: rd_u64(d, 80),
            shares: rd_u64(d, 88),
            fee: rd_u64(d, 96),
            m0: rd_u64(d, 104),
            start: rd_i64(d, 112),
            maturity: rd_i64(d, 120),
            nonce: rd_u64(d, 128),
            state: d[136],
            bump: d[137],
            payout: rd_u64(d, 144),
            actual_micro: rd_u64(d, 152),
            settled_at: rd_i64(d, 160),
            m_end: rd_u64(d, 168),
            price_micro: rd_u64(d, 176),
            ex_ts: rd_i64(d, 184),
        })
    }
    pub fn write(&self, d: &mut [u8]) {
        d[0..8].copy_from_slice(TAG_COV);
        d[8..40].copy_from_slice(self.owner.as_ref());
        d[40..72].copy_from_slice(self.series.as_ref());
        d[72..80].copy_from_slice(&self.symbol);
        d[80..88].copy_from_slice(&self.floor_micro.to_le_bytes());
        d[88..96].copy_from_slice(&self.shares.to_le_bytes());
        d[96..104].copy_from_slice(&self.fee.to_le_bytes());
        d[104..112].copy_from_slice(&self.m0.to_le_bytes());
        d[112..120].copy_from_slice(&self.start.to_le_bytes());
        d[120..128].copy_from_slice(&self.maturity.to_le_bytes());
        d[128..136].copy_from_slice(&self.nonce.to_le_bytes());
        d[136] = self.state;
        d[137] = self.bump;
        d[144..152].copy_from_slice(&self.payout.to_le_bytes());
        d[152..160].copy_from_slice(&self.actual_micro.to_le_bytes());
        d[160..168].copy_from_slice(&self.settled_at.to_le_bytes());
        d[168..176].copy_from_slice(&self.m_end.to_le_bytes());
        d[176..184].copy_from_slice(&self.price_micro.to_le_bytes());
        d[184..192].copy_from_slice(&self.ex_ts.to_le_bytes());
    }
}

// ---------- math (pure, unit tested) ----------
/// floor (USDC micro per share) x shares (8 decimals) as USDC micro.
pub fn max_payout(floor_micro: u64, shares: u64) -> Option<u64> {
    let v = (floor_micro as u128).checked_mul(shares as u128)? / 10u128.pow(X_DECIMALS as u32);
    u64::try_from(v).ok()
}
pub fn min_fee(floor_micro: u64, shares: u64) -> Option<u64> {
    min_fee_at(floor_micro, shares, MIN_FEE_BPS as u16)
}
/// Fee for a series: max($0.01, max payout x max(fee_bps, 5%)), rounded up.
pub fn min_fee_at(floor_micro: u64, shares: u64, fee_bps: u16) -> Option<u64> {
    let cov = max_payout(floor_micro, shares)? as u128;
    let bps = (fee_bps.max(MIN_FEE_RATE_BPS)) as u128;
    let pct = u64::try_from((cov * bps + 9_999) / 10_000).ok()?;
    Some(MIN_FEE_MICRO.max(pct))
}
/// A rise from m0 to m_now larger than max_div_bps is a corporate action, not a dividend.
pub fn is_corporate_action(m0: u64, m_now: u64, max_div_bps: u16) -> bool {
    m_now > m0 && ((m_now - m0) as u128) * 10_000 > (m0 as u128) * (max_div_bps as u128)
}
/// Dividend per share in USDC micro: (m_now - m0) / m0 x price.
pub fn dividend_micro(m0: u64, m_now: u64, price_micro: u64) -> Option<u64> {
    if m_now <= m0 || m0 == 0 {
        return Some(0);
    }
    // rounded to the nearest micro: the f64 multiplier read off the mint carries 1e-16 noise
    let v = ((m_now - m0) as u128).checked_mul(price_micro as u128)?.checked_add(m0 as u128 / 2)? / (m0 as u128);
    u64::try_from(v).ok()
}
/// What the cover pays: (floor - actual) x shares when the dividend is below the floor.
pub fn payout_for(floor_micro: u64, shares: u64, actual_micro: u64) -> Option<u64> {
    if actual_micro >= floor_micro {
        return Some(0);
    }
    max_payout(floor_micro - actual_micro, shares)
}
/// Keeper price update bound: |new - old| <= old x max_move_bps / 10000.
pub fn within_move(old: u64, new: u64, max_move_bps: u16) -> bool {
    let d = if new > old { new - old } else { old - new } as u128;
    d * 10_000 <= (old as u128) * (max_move_bps as u128)
}

// ---------- helpers ----------
fn pda(seeds: &[&[u8]], pid: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(seeds, pid)
}
fn signer(a: &AccountInfo) -> ProgramResult {
    if a.is_signer { Ok(()) } else { Err(FE::Unauthorized.into()) }
}
fn expect_key(a: &AccountInfo, k: &Pubkey) -> ProgramResult {
    if a.key == k { Ok(()) } else { Err(FE::BadAccount.into()) }
}
fn only(a: &AccountInfo, k: &Pubkey) -> ProgramResult {
    if a.key == k { Ok(()) } else { Err(FE::Unauthorized.into()) }
}
fn owned(a: &AccountInfo, pid: &Pubkey) -> ProgramResult {
    if a.owner == pid { Ok(()) } else { Err(FE::BadAccount.into()) }
}
fn now() -> Result<i64, ProgramError> {
    Ok(Clock::get()?.unix_timestamp)
}
/// True for an address nobody has created yet. Anyone can send lamports to any address, so
/// "lamports == 0" is not a safe test.
fn is_uninit(a: &AccountInfo) -> bool {
    a.owner == &system_program::ID && a.data_is_empty()
}
/// Creates an account at a PDA, also when someone pre-funded the address to block it: top up the
/// rent, then allocate and assign under the PDA's signature.
fn create_at<'a>(payer: &AccountInfo<'a>, acc: &AccountInfo<'a>, sys: &AccountInfo<'a>, owner: &Pubkey, seeds: &[&[u8]], len: usize) -> ProgramResult {
    if !is_uninit(acc) {
        return Err(FE::AlreadyInitialized.into());
    }
    let need = Rent::get()?.minimum_balance(len);
    let have = acc.lamports();
    if have == 0 {
        return invoke_signed(&system_instruction::create_account(payer.key, acc.key, need, len as u64, owner), &[payer.clone(), acc.clone(), sys.clone()], &[seeds]);
    }
    if have < need {
        invoke(&system_instruction::transfer(payer.key, acc.key, need - have), &[payer.clone(), acc.clone(), sys.clone()])?;
    }
    invoke_signed(&system_instruction::allocate(acc.key, len as u64), &[acc.clone(), sys.clone()], &[seeds])?;
    invoke_signed(&system_instruction::assign(acc.key, owner), &[acc.clone(), sys.clone()], &[seeds])
}
fn create_pda<'a>(payer: &AccountInfo<'a>, acc: &AccountInfo<'a>, sys: &AccountInfo<'a>, pid: &Pubkey, seeds: &[&[u8]], len: usize) -> ProgramResult {
    create_at(payer, acc, sys, pid, seeds, len)
}
/// True when the mint has a multiplier change scheduled for the future (ScaledUiAmount, type 25).
fn pending_multiplier(mint: &AccountInfo, now: i64) -> Result<bool, ProgramError> {
    let d = mint.try_borrow_data()?;
    let mut o = 166;
    while o + 4 <= d.len() {
        let t = u16::from_le_bytes([d[o], d[o + 1]]);
        let l = u16::from_le_bytes([d[o + 2], d[o + 3]]) as usize;
        o += 4;
        if t == 25 && o + l <= d.len() && l >= 56 {
            let cur = f64::from_le_bytes(d[o + 32..o + 40].try_into().unwrap());
            let ts = rd_i64(&d, o + 40);
            let next = f64::from_le_bytes(d[o + 48..o + 56].try_into().unwrap());
            return Ok(ts > now && next != cur);
        }
        if t == 0 {
            break;
        }
        o += l;
    }
    Ok(false)
}
fn load_config(a: &AccountInfo, pid: &Pubkey) -> Result<Config, ProgramError> {
    owned(a, pid)?;
    expect_key(a, &pda(&[b"config"], pid).0)?;
    Config::read(&a.try_borrow_data()?)
}
fn load_series(a: &AccountInfo, pid: &Pubkey) -> Result<Series, ProgramError> {
    owned(a, pid)?;
    let s = Series::read(&a.try_borrow_data()?)?;
    expect_key(a, &pda(&[b"series", s.x_mint.as_ref()], pid).0)?;
    Ok(s)
}
fn ix_transfer(src: &Pubkey, mint: &Pubkey, dst: &Pubkey, auth: &Pubkey, amount: u64) -> Instruction {
    let mut data = vec![12u8];
    data.extend_from_slice(&amount.to_le_bytes());
    data.push(USDC_DECIMALS);
    Instruction {
        program_id: TOKEN_2022,
        accounts: vec![AccountMeta::new(*src, false), AccountMeta::new_readonly(*mint, false), AccountMeta::new(*dst, false), AccountMeta::new_readonly(*auth, true)],
        data,
    }
}
fn arg<const N: usize>(d: &[u8], o: usize) -> Result<[u8; N], ProgramError> {
    Ok(d.get(o..o + N).ok_or(FE::BadData)?.try_into().unwrap())
}

// ---------- instructions ----------
fn check_params(max_age: u32, max_move_bps: u16, max_div_bps: u16) -> ProgramResult {
    // the keeper may never move a price by half or more; dividends above 50% are never dividends
    if max_age == 0 || max_move_bps == 0 || max_move_bps >= 5_000 || max_div_bps == 0 || max_div_bps > 5_000 {
        return Err(FE::BadData.into());
    }
    Ok(())
}

/// 0 init(keeper 32, max_age u32, max_move_bps u16, grace u32, cutoff u32, max_div_bps u16):
///   [admin s w, config w, auth, vault w, usdc, token, sys]
fn init<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], d: &[u8]) -> ProgramResult {
    let [admin, config, auth, vault, usdc, token, sys, ..] = a else { return Err(FE::BadAccount.into()) };
    signer(admin)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(sys, &system_program::ID)?;
    let keeper = Pubkey::new_from_array(arg::<32>(d, 0)?);
    let max_age = u32::from_le_bytes(arg::<4>(d, 32)?);
    let max_move_bps = u16::from_le_bytes(arg::<2>(d, 36)?);
    let grace = u32::from_le_bytes(arg::<4>(d, 38)?);
    let cutoff = u32::from_le_bytes(arg::<4>(d, 42)?);
    let max_div_bps = u16::from_le_bytes(arg::<2>(d, 46)?);
    check_params(max_age, max_move_bps, max_div_bps)?;
    let (ck, cb) = pda(&[b"config"], pid);
    let (ak, ab) = pda(&[b"auth"], pid);
    let (vk, vb) = pda(&[b"vault"], pid);
    expect_key(config, &ck)?;
    expect_key(auth, &ak)?;
    expect_key(vault, &vk)?;
    if usdc.owner != &TOKEN_2022 {
        return Err(FE::BadAccount.into());
    }
    create_pda(admin, config, sys, pid, &[b"config", &[cb]], CFG_LEN)?;
    create_at(admin, vault, sys, &TOKEN_2022, &[b"vault", &[vb]], 165)?;
    let mut data = vec![18u8]; // InitializeAccount3(owner)
    data.extend_from_slice(ak.as_ref());
    invoke(&Instruction { program_id: TOKEN_2022, accounts: vec![AccountMeta::new(vk, false), AccountMeta::new_readonly(*usdc.key, false)], data }, &[vault.clone(), usdc.clone(), token.clone()])?;
    Config {
        admin: *admin.key, keeper, usdc: *usdc.key, outstanding: 0, open_count: 0, total_covers: 0, total_fees: 0, total_paid: 0,
        max_age, max_move_bps, paused: 0, grace, cutoff, max_div_bps, bump: cb, auth_bump: ab, vault_bump: vb,
    }
    .write(&mut config.try_borrow_mut_data()?);
    Ok(())
}

/// 1 set_params(keeper 32, max_age u32, max_move_bps u16, paused u8, grace u32, cutoff u32, max_div_bps u16):
///   [admin s, config w]
fn set_params<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], d: &[u8]) -> ProgramResult {
    let [admin, config, ..] = a else { return Err(FE::BadAccount.into()) };
    signer(admin)?;
    let mut c = load_config(config, pid)?;
    only(admin, &c.admin)?;
    let max_age = u32::from_le_bytes(arg::<4>(d, 32)?);
    let max_move_bps = u16::from_le_bytes(arg::<2>(d, 36)?);
    let max_div_bps = u16::from_le_bytes(arg::<2>(d, 47)?);
    check_params(max_age, max_move_bps, max_div_bps)?;
    c.grace = u32::from_le_bytes(arg::<4>(d, 39)?);
    c.cutoff = u32::from_le_bytes(arg::<4>(d, 43)?);
    c.max_div_bps = max_div_bps;
    c.keeper = Pubkey::new_from_array(arg::<32>(d, 0)?);
    c.max_age = max_age;
    c.max_move_bps = max_move_bps;
    c.paused = *d.get(38).ok_or(FE::BadData)? & 1;
    c.write(&mut config.try_borrow_mut_data()?);
    Ok(())
}

/// 2 add_series(symbol 8): [admin s w, config, series w, x_mint, sys]
fn add_series<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], d: &[u8]) -> ProgramResult {
    let [admin, config, series, x_mint, sys, ..] = a else { return Err(FE::BadAccount.into()) };
    signer(admin)?;
    expect_key(sys, &system_program::ID)?;
    let c = load_config(config, pid)?;
    only(admin, &c.admin)?;
    // the mint must carry a ScaledUiAmount multiplier, or there is no dividend to read
    read_scaled(x_mint, now()?)?;
    let (sk, sb) = pda(&[b"series", x_mint.key.as_ref()], pid);
    expect_key(series, &sk)?;
    create_pda(admin, series, sys, pid, &[b"series", x_mint.key.as_ref(), &[sb]], SER_LEN)?;
    Series { symbol: arg::<8>(d, 0)?, x_mint: *x_mint.key, price_micro: 0, price_ts: 0, bump: sb, anchor_micro: 0, next_ex_ts: 0, max_floor_micro: 0, fee_bps: MIN_FEE_RATE_BPS }
        .write(&mut series.try_borrow_mut_data()?);
    Ok(())
}

/// 7 set_series(next_ex_ts i64, max_floor_micro u64, fee_bps u16): [admin s, config, series w]
/// The admin prices each series from the declared or expected dividend. A series with no
/// upcoming ex-date or a zero max floor sells no covers.
fn set_series<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], d: &[u8]) -> ProgramResult {
    let [admin, config, series, ..] = a else { return Err(FE::BadAccount.into()) };
    signer(admin)?;
    let c = load_config(config, pid)?;
    only(admin, &c.admin)?;
    let mut s = load_series(series, pid)?;
    let fee_bps = u16::from_le_bytes(arg::<2>(d, 16)?);
    if fee_bps < MIN_FEE_RATE_BPS || fee_bps > 10_000 {
        return Err(FE::BadData.into());
    }
    s.next_ex_ts = i64::from_le_bytes(arg::<8>(d, 0)?);
    s.max_floor_micro = u64::from_le_bytes(arg::<8>(d, 8)?);
    s.fee_bps = fee_bps;
    s.write(&mut series.try_borrow_mut_data()?);
    Ok(())
}

/// 3 post_price(price_micro u64): [keeper or admin s, config, series w]
/// The keeper is bounded: within max_move_bps of the last price and of the admin anchor, so a
/// keeper can never walk the price away in small steps. The admin sets the anchor.
fn post_price<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], d: &[u8]) -> ProgramResult {
    let [who, config, series, ..] = a else { return Err(FE::BadAccount.into()) };
    signer(who)?;
    let c = load_config(config, pid)?;
    let is_admin = who.key == &c.admin;
    if !is_admin && who.key != &c.keeper {
        return Err(FE::Unauthorized.into());
    }
    let mut s = load_series(series, pid)?;
    let p = u64::from_le_bytes(arg::<8>(d, 0)?);
    if p == 0 {
        return Err(FE::ZeroAmount.into());
    }
    let t = now()?;
    if !is_admin {
        if s.anchor_micro == 0 {
            return Err(FE::Unauthorized.into()); // first price comes from the admin
        }
        if !within_move(s.price_micro, p, c.max_move_bps) || !within_move(s.anchor_micro, p, c.max_move_bps) {
            return Err(FE::PriceMove.into());
        }
    } else {
        s.anchor_micro = p;
    }
    s.price_micro = p;
    s.price_ts = t;
    s.write(&mut series.try_borrow_mut_data()?);
    Ok(())
}

/// 4 buy_cover(floor u64, shares u64, maturity i64, fee u64, nonce u64):
///   [user s w, config w, vault w, usdc, user_usdc w, cover w, series, x_mint, token, sys]
fn buy_cover<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], d: &[u8]) -> ProgramResult {
    let [user, config, vault, usdc, user_usdc, cover, series, x_mint, token, sys, ..] = a else { return Err(FE::BadAccount.into()) };
    signer(user)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(sys, &system_program::ID)?;
    let mut c = load_config(config, pid)?;
    if c.paused != 0 {
        return Err(FE::Paused.into());
    }
    expect_key(usdc, &c.usdc)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    let s = load_series(series, pid)?;
    expect_key(x_mint, &s.x_mint)?;
    let floor_micro = u64::from_le_bytes(arg::<8>(d, 0)?);
    let shares = u64::from_le_bytes(arg::<8>(d, 8)?);
    let maturity = i64::from_le_bytes(arg::<8>(d, 16)?);
    let fee = u64::from_le_bytes(arg::<8>(d, 24)?);
    let nonce = u64::from_le_bytes(arg::<8>(d, 32)?);
    if floor_micro == 0 || shares == 0 {
        return Err(FE::ZeroAmount.into());
    }
    let t = now()?;
    // the series must have a priced, upcoming dividend, and buys close `cutoff` before its ex-date
    if s.next_ex_ts == 0 || s.max_floor_micro == 0 || t + (c.cutoff as i64) > s.next_ex_ts {
        return Err(FE::NoExDate.into());
    }
    // the cover must span the ex-date plus grace, so "no dividend" only pays after it is overdue
    let earliest = (t + MIN_TERM).max(s.next_ex_ts + c.grace as i64);
    if maturity < earliest || maturity > t + MAX_TERM {
        return Err(FE::BadTerm.into());
    }
    if floor_micro > s.max_floor_micro {
        return Err(FE::FloorTooHigh.into());
    }
    let max = max_payout(floor_micro, shares).ok_or(FE::Math)?;
    if max == 0 {
        return Err(FE::ZeroAmount.into());
    }
    if fee < min_fee_at(floor_micro, shares, s.fee_bps).ok_or(FE::Math)? {
        return Err(FE::FeeTooLow.into());
    }
    // a scheduled multiplier change means the next dividend is already known
    if pending_multiplier(x_mint, t)? {
        return Err(FE::PendingMultiplier.into());
    }
    let (m0, _) = read_scaled(x_mint, t)?;
    // solvency: after the fee lands, the vault must cover every open cover plus this one
    let auth = pda(&[b"auth"], pid).0;
    let bal = check_ta(vault, usdc.key, &auth)?;
    let need = c.outstanding.checked_add(max).ok_or(FE::Math)?;
    if bal.checked_add(fee).ok_or(FE::Math)? < need {
        return Err(FE::Insolvent.into());
    }
    let (ck, cb) = pda(&[b"cover", user.key.as_ref(), &nonce.to_le_bytes()], pid);
    expect_key(cover, &ck)?;
    create_pda(user, cover, sys, pid, &[b"cover", user.key.as_ref(), &nonce.to_le_bytes(), &[cb]], COV_LEN)?;
    invoke(&ix_transfer(user_usdc.key, usdc.key, vault.key, user.key, fee), &[user_usdc.clone(), usdc.clone(), vault.clone(), user.clone(), token.clone()])?;
    Cover {
        owner: *user.key, series: *series.key, symbol: s.symbol, floor_micro, shares, fee, m0, start: t, maturity, nonce,
        state: 0, bump: cb, payout: 0, actual_micro: 0, settled_at: 0, m_end: 0, price_micro: 0, ex_ts: s.next_ex_ts,
    }
    .write(&mut cover.try_borrow_mut_data()?);
    c.outstanding = need;
    c.open_count += 1;
    c.total_covers += 1;
    c.total_fees = c.total_fees.saturating_add(fee);
    c.write(&mut config.try_borrow_mut_data()?);
    msg!("cover {} max {} fee {} m0 {}", ck, max, fee, m0);
    Ok(())
}

/// 5 settle(): [anyone s, config w, auth, vault w, usdc, owner_usdc w, cover w, series, x_mint, token]
/// Settleable once the multiplier rose since purchase (a dividend landed), or at maturity with no rise.
fn settle<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>]) -> ProgramResult {
    let [caller, config, auth, vault, usdc, owner_usdc, cover, series, x_mint, token, ..] = a else { return Err(FE::BadAccount.into()) };
    signer(caller)?;
    expect_key(token, &TOKEN_2022)?;
    let mut c = load_config(config, pid)?;
    expect_key(usdc, &c.usdc)?;
    let (ak, ab) = pda(&[b"auth"], pid);
    expect_key(auth, &ak)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    owned(cover, pid)?;
    let mut cv = Cover::read(&cover.try_borrow_data()?)?;
    if cv.state != 0 {
        return Err(FE::AlreadySettled.into());
    }
    expect_key(series, &cv.series)?;
    let s = load_series(series, pid)?;
    expect_key(x_mint, &s.x_mint)?;
    // the payout can only reach the cover owner
    check_ta(owner_usdc, usdc.key, &cv.owner)?;
    let t = now()?;
    let (m_now, _) = read_scaled(x_mint, t)?;
    let rose = m_now > cv.m0;
    // no rise: only once maturity and the expected ex-date plus grace have both passed
    if !rose && (t < cv.maturity || t < cv.ex_ts.saturating_add(c.grace as i64)) {
        return Err(FE::NotSettleable.into());
    }
    let corporate = rose && is_corporate_action(cv.m0, m_now, c.max_div_bps);
    let (actual, price, pay, state) = if corporate {
        // a split or similar: not a dividend. Refund the fee, pay nothing else.
        // capped at the max payout, which is what the reserve set aside for this cover
        (0, 0, cv.fee.min(max_payout(cv.floor_micro, cv.shares).ok_or(FE::Math)?), 2u8)
    } else if rose {
        if s.price_micro == 0 {
            return Err(FE::NoPrice.into());
        }
        if t - s.price_ts > c.max_age as i64 {
            return Err(FE::StalePrice.into());
        }
        let actual = dividend_micro(cv.m0, m_now, s.price_micro).ok_or(FE::Math)?;
        (actual, s.price_micro, payout_for(cv.floor_micro, cv.shares, actual).ok_or(FE::Math)?, 1u8)
    } else {
        (0, 0, max_payout(cv.floor_micro, cv.shares).ok_or(FE::Math)?, 1u8)
    };
    let max = max_payout(cv.floor_micro, cv.shares).ok_or(FE::Math)?;
    if pay > 0 {
        invoke_signed(&ix_transfer(vault.key, usdc.key, owner_usdc.key, auth.key, pay), &[vault.clone(), usdc.clone(), owner_usdc.clone(), auth.clone(), token.clone()], &[&[b"auth", &[ab]]])?;
    }
    cv.state = state;
    cv.payout = pay;
    cv.actual_micro = actual;
    cv.settled_at = t;
    cv.m_end = m_now;
    cv.price_micro = price;
    cv.write(&mut cover.try_borrow_mut_data()?);
    c.outstanding = c.outstanding.saturating_sub(max);
    c.open_count = c.open_count.saturating_sub(1);
    c.total_paid = c.total_paid.saturating_add(pay);
    c.write(&mut config.try_borrow_mut_data()?);
    msg!("settled {} dividend {} payout {} by {}", cover.key, actual, pay, caller.key);
    Ok(())
}

/// 6 withdraw_excess(amount u64): [admin s, config, auth, vault w, usdc, dst w, token]
fn withdraw_excess<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], d: &[u8]) -> ProgramResult {
    let [admin, config, auth, vault, usdc, dst, token, ..] = a else { return Err(FE::BadAccount.into()) };
    signer(admin)?;
    expect_key(token, &TOKEN_2022)?;
    let c = load_config(config, pid)?;
    only(admin, &c.admin)?;
    expect_key(usdc, &c.usdc)?;
    let (ak, ab) = pda(&[b"auth"], pid);
    expect_key(auth, &ak)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    let amount = u64::from_le_bytes(arg::<8>(d, 0)?);
    if amount == 0 {
        return Err(FE::ZeroAmount.into());
    }
    let bal = check_ta(vault, usdc.key, &ak)?;
    if bal.checked_sub(amount).map_or(true, |left| left < c.outstanding) {
        return Err(FE::Insolvent.into());
    }
    invoke_signed(&ix_transfer(vault.key, usdc.key, dst.key, auth.key, amount), &[vault.clone(), usdc.clone(), dst.clone(), auth.clone(), token.clone()], &[&[b"auth", &[ab]]])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    const SH: u64 = 100_000_000; // one share, 8 decimals
    #[test]
    fn math() {
        assert_eq!(max_payout(200_000, 40 * SH), Some(8_000_000));
        assert_eq!(min_fee(200_000, 40 * SH), Some(400_000)); // 5% of $8
        assert_eq!(min_fee(1_000, SH), Some(10_000)); // floored at 1 cent
        // 0.5% dividend on a $600 share is $3.00
        assert_eq!(dividend_micro(1_000_000_000_000, 1_005_000_000_000, 600_000_000), Some(3_000_000));
        assert_eq!(dividend_micro(10, 9, 1), Some(0));
        assert_eq!(payout_for(200_000, 40 * SH, 130_000), Some(2_800_000));
        assert_eq!(payout_for(200_000, 40 * SH, 300_000), Some(0));
        assert!(within_move(100, 120, 2_000));
        assert!(!within_move(100, 121, 2_000));
        assert!(within_move(100, 80, 2_000));
        assert_eq!(min_fee_at(200_000, 40 * SH, 1_500), Some(1_200_000));
        assert_eq!(min_fee_at(200_000, 40 * SH, 100), Some(400_000)); // never below 5%
        assert!(!is_corporate_action(1_000_000, 1_010_000, 1_000));
        assert!(is_corporate_action(1_000_000, 2_000_000, 1_000));
    }
}
