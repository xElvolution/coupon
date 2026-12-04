//! coupon_perps: perpetual futures on xStocks, priced by Pyth, with dividend aware funding.
//!
//! One USDC vault (Coupon test USDC, Token-2022) holds LP capital, trader margin and order escrow.
//! The LP pool is the counterparty to every position (oracle priced, no order book).
//!
//! Accounts (PDAs of this program):
//!   config   ["config"]                        admin, keeper, USDC mint, risk params, market list, totals
//!   auth     ["auth"]                          signer of the vault and the LP mint (no data)
//!   vault    ["vault"]                         Token-2022 USDC account owned by auth
//!   lp       ["lp"]                            Token-2022 LP mint (6 dp), authority auth
//!   market   ["market", symbol(8)]             Pyth feed, open interest, funding indexes, dividend state
//!   position ["pos", market, owner, side]      isolated margin position, one per owner, market and side
//!   order    ["order", owner, nonce u64 le]    limit open, take profit, stop loss, trailing stop or limit close,
//!                                               filled by anyone when it triggers
//!
//! Position protection orders (take profit, stop loss, trailing stop, limit close) remember the
//! position's epoch when placed. The epoch rises every time the position opens from zero, so an
//! order left over from an earlier position can never close a new one: it is dropped and its rent
//! refunded instead. Closing, liquidating or a protection fill that empties a position also cancels
//! the sibling orders passed after the fixed accounts (one cancels the other), and `prune_order`
//! lets anyone sweep any that were not passed, refunding their rent to the owner.
//!
//! Trailing stops keep their high water mark (the best price since placement or activation) in the
//! order account. `update_trail` (anyone, the keeper normally) moves it from the verified Pyth price
//! in the favourable direction only, and `execute_order` checks the stop against it on chain.
//!
//! Pricing: Pyth PriceUpdateV2 accounts (Pyth Solana receiver), fully verified, fresh within
//! `max_age`, confidence within `max_conf_bps`. Trades fill at mid +- confidence (longs buy at the ask).
//! Liquidations and the LP valuation use mid.
//!
//! Funding (per second, per USD of notional, 1e12 fixed point) has two parts:
//!   skew:     the crowded side pays `fund_bps_hour * skew` per hour, skew = (L - S) / (L + S)
//!   dividend: when an xStock pays a dividend Backed raises its Token-2022 multiplier. The keeper books
//!             the new multiplier; longs receive and shorts pay (m_new / m_old - 1) of their notional,
//!             so a long perp tracks the total return of holding the xStock.

use coupon_common::*;
use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction},
    msg,
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub const PYTH_RECEIVER: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
pub const PRICE_UPDATE_V2_DISC: [u8; 8] = [34, 241, 35, 99, 157, 126, 244, 205];
pub const PRICE_SCALE: u128 = 1_000_000; // prices as 1e6 USD
pub const FUND_SCALE: i128 = 1_000_000_000_000; // funding index per USD of notional
pub const MAX_MARKETS: usize = 16;
/// LP units the pool keeps once it has any (or exactly zero). A pool whose supply can be walked
/// down to a handful of units lets a donor inflate the unit value until later deposits round to
/// nothing; a floor of 1 LP (1e6 units) makes that attack cost more than it can take.
pub const MIN_LP_SUPPLY: u64 = 1_000_000;
/// Optional tail of a market account: the Token-2022 xStock mint whose ScaledUiAmount multiplier
/// bounds what the keeper may book as a dividend.
pub const MARKET_DIV_MINT_OFFSET: usize = MARKET_LEN;
pub const MARKET_LEN_V2: usize = MARKET_LEN + 32;

pub mod ix {
    pub const INIT_CONFIG: u8 = 0;
    pub const ADD_MARKET: u8 = 1;
    pub const SET_PARAMS: u8 = 2;
    pub const DEPOSIT_LP: u8 = 3;
    pub const WITHDRAW_LP: u8 = 4;
    pub const OPEN: u8 = 5;
    pub const CLOSE: u8 = 6;
    pub const ADD_COLLATERAL: u8 = 7;
    pub const REMOVE_COLLATERAL: u8 = 8;
    pub const LIQUIDATE: u8 = 9;
    pub const PLACE_ORDER: u8 = 10;
    pub const CANCEL_ORDER: u8 = 11;
    pub const EXECUTE_ORDER: u8 = 12;
    pub const UPDATE_FUNDING: u8 = 13;
    pub const BOOK_DIVIDEND: u8 = 14;
    pub const SET_DIVIDEND_MINT: u8 = 15;
    pub const UPDATE_TRAIL: u8 = 16;
    pub const PRUNE_ORDER: u8 = 17;
    pub const EDIT_ORDER: u8 = 18;
}

pub mod order_kind {
    pub const LIMIT_OPEN: u8 = 0;
    pub const TAKE_PROFIT: u8 = 1;
    pub const STOP_LOSS: u8 = 2;
    /// stop that follows the best price by a distance (USD or bps); `trigger` is an optional activation price
    pub const TRAILING_STOP: u8 = 3;
    /// reduce only limit: closes at the trader's price or better (long sells at bid >= trigger)
    pub const LIMIT_CLOSE: u8 = 4;
    pub fn protects(kind: u8) -> bool {
        kind != LIMIT_OPEN && kind <= LIMIT_CLOSE
    }
}

/// order flags (v2 orders)
pub const F_EPOCH: u8 = 1;
pub const F_V2: u8 = 0x80;
/// trailing distance in bps is capped at 50%
pub const MAX_TRAIL_BPS: u16 = 5_000;

/// perps specific errors start at 100 (shared ones are 1..14)
#[derive(Debug, Clone, Copy)]
#[repr(u32)]
pub enum PerpError {
    StalePrice = 100,
    WideConfidence = 101,
    Leverage = 102,
    OpenInterest = 103,
    NotLiquidatable = 104,
    NotTriggered = 105,
    Liquidatable = 106,
    PoolLiquidity = 107,
    Paused = 108,
    BadOrder = 109,
    UnverifiedPrice = 110,
    HoursClosed = 111,
    BadParams = 112,
}
impl From<PerpError> for ProgramError {
    fn from(e: PerpError) -> Self {
        msg!("error: {:?}", e);
        ProgramError::Custom(e as u32)
    }
}
type PE = PerpError;

// ---------- byte cursor ----------
struct W<'a> {
    d: &'a mut [u8],
    o: usize,
}
impl<'a> W<'a> {
    fn new(d: &'a mut [u8]) -> Self {
        Self { d, o: 0 }
    }
    fn put(&mut self, b: &[u8]) {
        self.d[self.o..self.o + b.len()].copy_from_slice(b);
        self.o += b.len();
    }
    fn pk(&mut self, k: &Pubkey) {
        self.put(k.as_ref())
    }
    fn u8(&mut self, v: u8) {
        self.put(&[v])
    }
    fn u16(&mut self, v: u16) {
        self.put(&v.to_le_bytes())
    }
    fn u32(&mut self, v: u32) {
        self.put(&v.to_le_bytes())
    }
    fn u64(&mut self, v: u64) {
        self.put(&v.to_le_bytes())
    }
    fn i64(&mut self, v: i64) {
        self.put(&v.to_le_bytes())
    }
    fn i128(&mut self, v: i128) {
        self.put(&v.to_le_bytes())
    }
}
struct R<'a> {
    d: &'a [u8],
    o: usize,
}
impl<'a> R<'a> {
    fn new(d: &'a [u8]) -> Self {
        Self { d, o: 0 }
    }
    fn take(&mut self, n: usize) -> &'a [u8] {
        let s = &self.d[self.o..self.o + n];
        self.o += n;
        s
    }
    fn pk(&mut self) -> Pubkey {
        Pubkey::new_from_array(self.take(32).try_into().unwrap())
    }
    fn u8(&mut self) -> u8 {
        self.take(1)[0]
    }
    fn u16(&mut self) -> u16 {
        u16::from_le_bytes(self.take(2).try_into().unwrap())
    }
    fn u32(&mut self) -> u32 {
        u32::from_le_bytes(self.take(4).try_into().unwrap())
    }
    fn u64(&mut self) -> u64 {
        u64::from_le_bytes(self.take(8).try_into().unwrap())
    }
    fn i64(&mut self) -> i64 {
        i64::from_le_bytes(self.take(8).try_into().unwrap())
    }
    fn i128(&mut self) -> i128 {
        i128::from_le_bytes(self.take(16).try_into().unwrap())
    }
}
fn args(data: &[u8], n: usize) -> Result<R<'_>, ProgramError> {
    if data.len() < 1 + n {
        return Err(E::BadData.into());
    }
    Ok(R::new(&data[1..]))
}

// ---------- state ----------
const TAG_CONFIG: &[u8; 8] = b"CPPCFG01";
const TAG_MARKET: &[u8; 8] = b"CPPMKT01";
const TAG_POS: &[u8; 8] = b"CPPPOS01";
const TAG_ORDER: &[u8; 8] = b"CPPORD01";

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Params {
    pub open_fee_bps: u16,
    pub liq_fee_bps: u16,
    pub maint_bps: u16,
    pub max_conf_bps: u16,
    pub max_age: u32,
    pub fund_bps_hour: u32,
    pub paused: u8,
}
pub const PARAMS_LEN: usize = 2 * 4 + 4 * 2 + 1;

pub struct Config {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub usdc: Pubkey,
    pub params: Params,
    pub total_collateral: u64,
    pub total_escrow: u64,
    pub markets: Vec<Pubkey>,
}
pub const CONFIG_LEN: usize = 8 + 32 * 3 + PARAMS_LEN + 8 + 8 + 1 + 32 * MAX_MARKETS;

impl Config {
    fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < CONFIG_LEN || &d[..8] != TAG_CONFIG {
            return Err(E::BadAccount.into());
        }
        let mut r = R::new(&d[8..]);
        let admin = r.pk();
        let keeper = r.pk();
        let usdc = r.pk();
        let params = read_params(&mut r);
        let total_collateral = r.u64();
        let total_escrow = r.u64();
        let n = r.u8() as usize;
        let markets = (0..n.min(MAX_MARKETS)).map(|_| r.pk()).collect();
        Ok(Self { admin, keeper, usdc, params, total_collateral, total_escrow, markets })
    }
    fn write(&self, d: &mut [u8]) {
        let mut w = W::new(d);
        w.put(TAG_CONFIG);
        w.pk(&self.admin);
        w.pk(&self.keeper);
        w.pk(&self.usdc);
        write_params(&mut w, &self.params);
        w.u64(self.total_collateral);
        w.u64(self.total_escrow);
        w.u8(self.markets.len() as u8);
        for m in &self.markets {
            w.pk(m);
        }
    }
}
fn read_params(r: &mut R) -> Params {
    Params { open_fee_bps: r.u16(), liq_fee_bps: r.u16(), maint_bps: r.u16(), max_conf_bps: r.u16(), max_age: r.u32(), fund_bps_hour: r.u32(), paused: r.u8() }
}
fn write_params(w: &mut W, p: &Params) {
    w.u16(p.open_fee_bps);
    w.u16(p.liq_fee_bps);
    w.u16(p.maint_bps);
    w.u16(p.max_conf_bps);
    w.u32(p.max_age);
    w.u32(p.fund_bps_hour);
    w.u8(p.paused);
}

#[derive(Clone, Debug)]
pub struct Market {
    pub symbol: [u8; 8],
    pub feed: [u8; 32],
    pub max_leverage: u8,
    pub max_oi: u64,
    pub long_size: u64,
    pub long_units: u64,
    pub short_size: u64,
    pub short_units: u64,
    pub idx_long: i128,
    pub idx_short: i128,
    pub last_funding_ts: i64,
    pub multiplier: u64,
    pub dividends: u32,
    pub last_price: u64,
    pub last_price_ts: i64,
    pub bump: u8,
}
pub const MARKET_LEN: usize = 8 + 8 + 32 + 1 + 8 * 5 + 16 * 2 + 8 + 8 + 4 + 8 + 8 + 1;
impl Market {
    fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < MARKET_LEN || &d[..8] != TAG_MARKET {
            return Err(E::BadAccount.into());
        }
        let mut r = R::new(&d[8..]);
        Ok(Self {
            symbol: r.take(8).try_into().unwrap(),
            feed: r.take(32).try_into().unwrap(),
            max_leverage: r.u8(),
            max_oi: r.u64(),
            long_size: r.u64(),
            long_units: r.u64(),
            short_size: r.u64(),
            short_units: r.u64(),
            idx_long: r.i128(),
            idx_short: r.i128(),
            last_funding_ts: r.i64(),
            multiplier: r.u64(),
            dividends: r.u32(),
            last_price: r.u64(),
            last_price_ts: r.i64(),
            bump: r.u8(),
        })
    }
    fn write(&self, d: &mut [u8]) {
        let mut w = W::new(d);
        w.put(TAG_MARKET);
        w.put(&self.symbol);
        w.put(&self.feed);
        w.u8(self.max_leverage);
        w.u64(self.max_oi);
        w.u64(self.long_size);
        w.u64(self.long_units);
        w.u64(self.short_size);
        w.u64(self.short_units);
        w.i128(self.idx_long);
        w.i128(self.idx_short);
        w.i64(self.last_funding_ts);
        w.u64(self.multiplier);
        w.u32(self.dividends);
        w.u64(self.last_price);
        w.i64(self.last_price_ts);
        w.u8(self.bump);
    }
    fn idx(&self, side: u8) -> i128 {
        if side == 0 {
            self.idx_long
        } else {
            self.idx_short
        }
    }
    /// accrue skew funding up to `now`
    fn accrue(&mut self, now: i64, fund_bps_hour: u32) {
        let dt = now.saturating_sub(self.last_funding_ts);
        if dt <= 0 {
            return;
        }
        let l = self.long_size as i128;
        let s = self.short_size as i128;
        if l + s > 0 && fund_bps_hour > 0 {
            // per second per USD notional, 1e12: bps/hour * skew
            let paid = (fund_bps_hour as i128) * FUND_SCALE / 10_000 * (l - s) * dt as i128 / ((l + s) * 3600);
            self.idx_long -= paid;
            self.idx_short += paid;
        }
        self.last_funding_ts = now;
    }
    /// traders' aggregate unrealized PnL at `price` (positive = traders win, pool loses)
    fn trader_pnl(&self, price: u64) -> i128 {
        let p = price as i128;
        let long = (self.long_units as i128) * p / PRICE_SCALE as i128 - self.long_size as i128;
        let short = self.short_size as i128 - (self.short_units as i128) * p / PRICE_SCALE as i128;
        long + short
    }
}

#[derive(Clone, Debug, Default)]
pub struct Position {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub side: u8,
    pub size: u64,
    pub units: u64,
    pub collateral: u64,
    pub entry_idx: i128,
    pub opened_ts: i64,
    pub bump: u8,
    /// rises each time the position opens from zero (v2 accounts; 0 on accounts not yet resized)
    pub epoch: u64,
}
pub const POSITION_LEN: usize = 8 + 32 + 32 + 1 + 8 * 3 + 16 + 8 + 1;
pub const POSITION_LEN_V2: usize = POSITION_LEN + 8;
impl Position {
    fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < POSITION_LEN || &d[..8] != TAG_POS {
            return Err(E::BadAccount.into());
        }
        let mut r = R::new(&d[8..]);
        let mut p = Self { owner: r.pk(), market: r.pk(), side: r.u8(), size: r.u64(), units: r.u64(), collateral: r.u64(), entry_idx: r.i128(), opened_ts: r.i64(), bump: r.u8(), epoch: 0 };
        if d.len() >= POSITION_LEN_V2 {
            p.epoch = r.u64();
        }
        Ok(p)
    }
    fn write(&self, d: &mut [u8]) {
        let mut w = W::new(d);
        w.put(TAG_POS);
        w.pk(&self.owner);
        w.pk(&self.market);
        w.u8(self.side);
        w.u64(self.size);
        w.u64(self.units);
        w.u64(self.collateral);
        w.i128(self.entry_idx);
        w.i64(self.opened_ts);
        w.u8(self.bump);
        if w.d.len() >= POSITION_LEN_V2 {
            w.u64(self.epoch);
        }
    }
    fn pnl(&self, price: u64) -> i128 {
        side_pnl(self.side, self.units, self.size, price)
    }
    fn funding(&self, m: &Market) -> i128 {
        funding_owed(self.size, m.idx(self.side) - self.entry_idx)
    }
    fn equity(&self, m: &Market, price: u64) -> i128 {
        self.collateral as i128 + self.pnl(price) + self.funding(m)
    }
}

#[derive(Clone, Debug)]
pub struct Order {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub side: u8,
    pub kind: u8,
    pub trigger: u64,
    pub size: u64,
    pub collateral: u64,
    pub fee: u64,
    pub nonce: u64,
    pub created: i64,
    /// v2: position epoch at placement (protection orders), flags, trailing distance and high water mark
    pub epoch: u64,
    pub flags: u8,
    pub trail_dist: u64,
    pub trail_bps: u16,
    pub hwm: u64,
}
pub const ORDER_LEN: usize = 8 + 32 + 32 + 1 + 1 + 8 * 5 + 8;
pub const ORDER_LEN_V2: usize = ORDER_LEN + 8 + 1 + 8 + 2 + 8;
impl Order {
    fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < ORDER_LEN || &d[..8] != TAG_ORDER {
            return Err(E::BadAccount.into());
        }
        let mut r = R::new(&d[8..]);
        let mut o = Self {
            owner: r.pk(), market: r.pk(), side: r.u8(), kind: r.u8(), trigger: r.u64(), size: r.u64(), collateral: r.u64(), fee: r.u64(), nonce: r.u64(), created: r.i64(),
            epoch: 0, flags: 0, trail_dist: 0, trail_bps: 0, hwm: 0,
        };
        if d.len() >= ORDER_LEN_V2 {
            o.epoch = r.u64();
            o.flags = r.u8();
            o.trail_dist = r.u64();
            o.trail_bps = r.u16();
            o.hwm = r.u64();
        }
        Ok(o)
    }
    fn write(&self, d: &mut [u8]) {
        let mut w = W::new(d);
        w.put(TAG_ORDER);
        w.pk(&self.owner);
        w.pk(&self.market);
        w.u8(self.side);
        w.u8(self.kind);
        w.u64(self.trigger);
        w.u64(self.size);
        w.u64(self.collateral);
        w.u64(self.fee);
        w.u64(self.nonce);
        w.i64(self.created);
        if w.d.len() >= ORDER_LEN_V2 {
            w.u64(self.epoch);
            w.u8(self.flags);
            w.u64(self.trail_dist);
            w.u16(self.trail_bps);
            w.u64(self.hwm);
        }
    }
    /// stop level of a trailing stop from its high water mark (None until it has one)
    fn trail_stop(&self) -> Option<u64> {
        if self.hwm == 0 {
            return None;
        }
        let dist = if self.trail_bps > 0 { ((self.hwm as u128) * (self.trail_bps as u128) / 10_000) as u64 } else { self.trail_dist };
        Some(if self.side == 0 { self.hwm.saturating_sub(dist) } else { self.hwm.saturating_add(dist) })
    }
    /// moves the high water mark toward `price` in the position's favour, once the activation price is reached
    fn track(&mut self, price: u64) -> bool {
        let long = self.side == 0;
        if self.hwm == 0 {
            let active = self.trigger == 0 || (long && price >= self.trigger) || (!long && price <= self.trigger);
            if !active {
                return false;
            }
            self.hwm = price;
            return true;
        }
        if (long && price > self.hwm) || (!long && price < self.hwm) {
            self.hwm = price;
            return true;
        }
        false
    }
}

/// PnL of `units` bought for `size`, rounded in the pool's favour: a long's position value rounds
/// down, a short's buy-back cost rounds up.
pub fn side_pnl(side: u8, units: u64, size: u64, price: u64) -> i128 {
    let n = (units as i128) * (price as i128);
    let s = PRICE_SCALE as i128;
    if side == 0 {
        n / s - size as i128
    } else {
        size as i128 - (n + s - 1) / s
    }
}
/// Funding on `size` for an index move, rounded down: a receiver gets the floor and a payer pays
/// the ceiling, so rounding dust always stays with the pool.
pub fn funding_owed(size: u64, idx_move: i128) -> i128 {
    ((size as i128) * idx_move).div_euclid(FUND_SCALE)
}

// ---------- pyth ----------
pub struct Price {
    pub price: u64,
    pub conf: u64,
    pub publish_time: i64,
}
/// Read a fully verified PriceUpdateV2 for `feed`, as 1e6 USD.
pub fn read_pyth(a: &AccountInfo, feed: &[u8; 32], now: i64, max_age: u32, max_conf_bps: u16) -> Result<Price, ProgramError> {
    if a.owner != &PYTH_RECEIVER {
        return Err(E::BadAccount.into());
    }
    let d = a.try_borrow_data()?;
    if d.len() < 8 + 32 + 2 + 32 + 8 + 8 + 4 + 8 || d[..8] != PRICE_UPDATE_V2_DISC {
        return Err(E::BadAccount.into());
    }
    // verification_level: 0 = Partial { num_signatures: u8 }, 1 = Full
    let mut o = 40;
    if d[o] != 1 {
        return Err(PE::UnverifiedPrice.into());
    }
    o += 1;
    if &d[o..o + 32] != feed {
        return Err(E::BadAccount.into());
    }
    o += 32;
    let price = i64::from_le_bytes(d[o..o + 8].try_into().unwrap());
    let conf = u64::from_le_bytes(d[o + 8..o + 16].try_into().unwrap());
    let expo = i32::from_le_bytes(d[o + 16..o + 20].try_into().unwrap());
    let publish_time = i64::from_le_bytes(d[o + 20..o + 28].try_into().unwrap());
    if price <= 0 {
        return Err(E::BadData.into());
    }
    if publish_time + (max_age as i64) < now {
        return Err(PE::StalePrice.into());
    }
    let scale = |v: u128| -> Result<u64, ProgramError> {
        let e = expo + 6;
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
    Ok(Price { price: p, conf: c, publish_time })
}

// ---------- helpers ----------
fn now() -> Result<i64, ProgramError> {
    Ok(Clock::get()?.unix_timestamp)
}

/// True when `symbol` looks like an equity xStock (trailing x), not a crypto ticker.
pub fn is_equity_symbol(symbol: &[u8; 8]) -> bool {
    let mut last = 0u8;
    for &b in symbol {
        if b != 0 {
            last = b;
        }
    }
    last == b'x' || last == b'X'
}

fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let mut y = y;
    let m = m as i32;
    if m <= 2 {
        y -= 1;
    }
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u32;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp as u32 + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era as i64 * 146097 + doe as i64 - 719468
}

fn unix_ymd_hour(y: i32, m: u32, d: u32, hour: u32) -> i64 {
    days_from_civil(y, m, d) * 86400 + hour as i64 * 3600
}

fn weekday_sun0(days: i64) -> i32 {
    ((days + 4).rem_euclid(7)) as i32
}

fn nth_weekday(y: i32, m: u32, week: u32, dow: i32) -> u32 {
    // 1-based day-of-month of the `week`th `dow` (0=Sun) in month m.
    let first = weekday_sun0(days_from_civil(y, m, 1));
    let mut day = 1 + (dow - first).rem_euclid(7);
    day += (week as i32 - 1) * 7;
    day as u32
}

fn utc_year(ts: i64) -> i32 {
    // Enough range for trading years; civil date from Unix days (UTC).
    let z = ts.div_euclid(86400) + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u32;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let mut y = yoe as i32 + era as i32 * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    if m <= 2 {
        y += 1;
    }
    y
}

/// US DST: 2nd Sunday in March 02:00 EST through 1st Sunday in November 02:00 EDT.
pub fn is_us_dst(ts: i64) -> bool {
    let y = utc_year(ts);
    let start = unix_ymd_hour(y, 3, nth_weekday(y, 3, 2, 0), 7); // 07:00 UTC
    let end = unix_ymd_hour(y, 11, nth_weekday(y, 11, 1, 0), 6); // 06:00 UTC
    ts >= start && ts < end
}

/// US cash session: Mon-Fri 9:30-16:00 America/New_York.
pub fn us_cash_open(ts: i64) -> bool {
    let off = if is_us_dst(ts) { -4 * 3600 } else { -5 * 3600 };
    let local = ts + off;
    let days = local.div_euclid(86400);
    let sod = local.rem_euclid(86400);
    let wd = weekday_sun0(days);
    if wd == 0 || wd == 6 {
        return false;
    }
    sod >= 9 * 3600 + 30 * 60 && sod < 16 * 3600
}

fn pda(seeds: &[&[u8]], pid: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(seeds, pid)
}

/// Risk parameter bounds. A typo or a compromised admin key must not be able to set a fee that
/// eats margin, a maintenance level that liquidates every position at open, an oracle window that
/// accepts hour old prints, or a funding rate whose math overflows and freezes every market.
pub fn validate_params(p: &Params) -> ProgramResult {
    let ok = p.open_fee_bps <= 100
        && p.liq_fee_bps <= 500
        && p.maint_bps >= 10
        && p.maint_bps <= 2_000
        && p.liq_fee_bps <= p.maint_bps
        && p.max_conf_bps >= 1
        && p.max_conf_bps <= 500
        && p.max_age >= 5
        && p.max_age <= 300
        && p.fund_bps_hour <= 100
        && p.paused <= 1;
    if !ok {
        return Err(PE::BadParams.into());
    }
    Ok(())
}
/// The maintenance margin has to sit below the initial margin of the market's max leverage,
/// otherwise a position opened at max leverage is liquidatable in the same block.
fn validate_leverage(max_leverage: u8, maint_bps: u16) -> ProgramResult {
    if max_leverage == 0 || max_leverage > 50 || (maint_bps as u32) * (max_leverage as u32) >= 10_000 {
        return Err(PE::BadParams.into());
    }
    Ok(())
}
/// Pyth pull updates are permissionless: anyone can post any verified update that is still inside
/// `max_age`. Without this check a trader could open on one print and close on an older or newer
/// one of their choice inside the window (or a liquidator could pick the worst recent print).
/// Every state change must use a print at least as new as the last one the market used.
fn check_monotonic(m: &Market, p: &Price) -> ProgramResult {
    if p.publish_time < m.last_price_ts {
        msg!("price print {} is older than the market's last print {}", p.publish_time, m.last_price_ts);
        return Err(PE::StalePrice.into());
    }
    Ok(())
}
fn mark_price(m: &mut Market, p: &Price) {
    m.last_price = p.price;
    m.last_price_ts = m.last_price_ts.max(p.publish_time);
}
/// Weekend Guard on chain: while the US cash session is closed stock liquidations are paused, so a
/// stock market is reduce only. Opening or adding exposure (or pulling margin) then would hand
/// traders a free option against the LP pool.
fn check_session(m: &Market, now: i64) -> ProgramResult {
    if is_equity_symbol(&m.symbol) && !us_cash_open(now) {
        return Err(PE::HoursClosed.into());
    }
    Ok(())
}
fn owned(a: &AccountInfo, pid: &Pubkey) -> ProgramResult {
    if a.owner != pid {
        return Err(E::BadAccount.into());
    }
    Ok(())
}
fn load_config(a: &AccountInfo, pid: &Pubkey) -> Result<Config, ProgramError> {
    expect_key(a, &pda(&[b"config"], pid).0)?;
    owned(a, pid)?;
    Config::read(&a.try_borrow_data()?)
}
fn save_config(a: &AccountInfo, c: &Config) -> ProgramResult {
    c.write(&mut a.try_borrow_mut_data()?);
    Ok(())
}
fn load_market(a: &AccountInfo, pid: &Pubkey) -> Result<Market, ProgramError> {
    owned(a, pid)?;
    let m = Market::read(&a.try_borrow_data()?)?;
    expect_key(a, &pda(&[b"market", &m.symbol], pid).0)?;
    Ok(m)
}
fn save_market(a: &AccountInfo, m: &Market) -> ProgramResult {
    m.write(&mut a.try_borrow_mut_data()?);
    Ok(())
}
fn pos_key(market: &Pubkey, owner: &Pubkey, side: u8, pid: &Pubkey) -> (Pubkey, u8) {
    pda(&[b"pos", market.as_ref(), owner.as_ref(), &[side]], pid)
}
fn load_position(a: &AccountInfo, pid: &Pubkey) -> Result<Position, ProgramError> {
    owned(a, pid)?;
    let p = Position::read(&a.try_borrow_data()?)?;
    expect_key(a, &pos_key(&p.market, &p.owner, p.side, pid).0)?;
    Ok(p)
}
fn save_position(a: &AccountInfo, p: &Position) -> ProgramResult {
    p.write(&mut a.try_borrow_mut_data()?);
    Ok(())
}
fn vault_balance(vault: &AccountInfo, usdc: &Pubkey, auth: &Pubkey) -> Result<u64, ProgramError> {
    check_ta(vault, usdc, auth)
}
fn pay_in<'a>(user_ta: &AccountInfo<'a>, mint: &AccountInfo<'a>, vault: &AccountInfo<'a>, user: &AccountInfo<'a>, token: &AccountInfo<'a>, amount: u64) -> ProgramResult {
    if amount == 0 {
        return Ok(());
    }
    invoke(&ix_transfer(user_ta.key, mint.key, vault.key, user.key, amount, USDC_DECIMALS), &[user_ta.clone(), mint.clone(), vault.clone(), user.clone(), token.clone()])
}
fn pay_out<'a>(vault: &AccountInfo<'a>, mint: &AccountInfo<'a>, dst: &AccountInfo<'a>, auth: &AccountInfo<'a>, token: &AccountInfo<'a>, amount: u64, pid: &Pubkey) -> ProgramResult {
    if amount == 0 {
        return Ok(());
    }
    let (_, b) = pda(&[b"auth"], pid);
    invoke_signed(&ix_transfer(vault.key, mint.key, dst.key, auth.key, amount, USDC_DECIMALS), &[vault.clone(), mint.clone(), dst.clone(), auth.clone(), token.clone()], &[&[b"auth", &[b]]])
}
fn i2u(v: i128) -> u64 {
    if v <= 0 {
        0
    } else if v > u64::MAX as i128 {
        u64::MAX
    } else {
        v as u64
    }
}
fn bps(v: u64, b: u16) -> u64 {
    ((v as u128) * (b as u128) / 10_000) as u64
}
/// fill price: traders cross the confidence band (opening long or closing short buys at the ask)
fn fill(p: &Price, buy: bool) -> u64 {
    if buy {
        p.price + p.conf
    } else {
        p.price.saturating_sub(p.conf).max(1)
    }
}

/// Pool value: vault USDC minus trader margin, order escrow and traders' unrealized PnL (at mid).
/// `rest` holds (market, pyth) pairs for every listed market, in config order.
fn pool_value(cfg: &Config, vault_bal: u64, rest: &[AccountInfo], pid: &Pubkey, now: i64) -> Result<i128, ProgramError> {
    if rest.len() < cfg.markets.len() * 2 {
        return Err(E::BadAccount.into());
    }
    let mut pnl: i128 = 0;
    for (i, key) in cfg.markets.iter().enumerate() {
        let ma = &rest[i * 2];
        expect_key(ma, key)?;
        let m = load_market(ma, pid)?;
        if m.long_size == 0 && m.short_size == 0 {
            continue;
        }
        let p = read_pyth(&rest[i * 2 + 1], &m.feed, now, cfg.params.max_age, u16::MAX)?;
        check_monotonic(&m, &p)?;
        pnl += m.trader_pnl(p.price);
    }
    Ok(vault_bal as i128 - cfg.total_collateral as i128 - cfg.total_escrow as i128 - pnl)
}

// ---------- core position math (shared by direct trades and orders) ----------
struct Fill {
    payout: u64,
    fee: u64,
}

/// Increase (or open) `pos` by `size` USD at `price` with `collateral` more margin. Fee is paid on top by the caller.
fn increase(pos: &mut Position, m: &mut Market, cfg: &mut Config, size: u64, collateral: u64, price: u64, mid: u64, now: i64) -> ProgramResult {
    if size == 0 && collateral == 0 {
        return Err(E::ZeroAmount.into());
    }
    // settle funding into margin first
    let f = pos.funding(m);
    if f != 0 {
        msg!("funding settled side={} amount={}", pos.side, f);
    }
    let c = pos.collateral as i128 + f;
    if c < 0 {
        return Err(PE::Liquidatable.into());
    }
    cfg.total_collateral = cfg.total_collateral - pos.collateral + c as u64;
    pos.collateral = c as u64;
    pos.entry_idx = m.idx(pos.side);
    let units = to64((size as u128) * PRICE_SCALE / (price as u128))?;
    pos.size = pos.size.checked_add(size).ok_or(E::Math)?;
    pos.units = pos.units.checked_add(units).ok_or(E::Math)?;
    pos.collateral = pos.collateral.checked_add(collateral).ok_or(E::Math)?;
    cfg.total_collateral = cfg.total_collateral.checked_add(collateral).ok_or(E::Math)?;
    if pos.opened_ts == 0 {
        pos.opened_ts = now;
        // a new position: protection orders of the previous one no longer apply
        pos.epoch = pos.epoch.wrapping_add(1);
    }
    if pos.side == 0 {
        m.long_size += size;
        m.long_units += units;
        if m.long_size > m.max_oi {
            return Err(PE::OpenInterest.into());
        }
    } else {
        m.short_size += size;
        m.short_units += units;
        if m.short_size > m.max_oi {
            return Err(PE::OpenInterest.into());
        }
    }
    check_leverage(pos, m, mid)
}

fn check_leverage(pos: &Position, m: &Market, mid: u64) -> ProgramResult {
    if pos.size == 0 {
        return Ok(());
    }
    let eq = pos.equity(m, mid);
    if eq <= 0 || (pos.size as i128) > eq * m.max_leverage as i128 {
        return Err(PE::Leverage.into());
    }
    Ok(())
}

/// Decrease `pos` by `size` (all if size >= pos.size) at `price`. Returns what the trader receives.
fn decrease(pos: &mut Position, m: &mut Market, cfg: &mut Config, size: u64, price: u64, fee_bps: u16) -> Result<Fill, ProgramError> {
    if pos.size == 0 {
        return Err(E::ZeroAmount.into());
    }
    let size = size.min(pos.size);
    let full = size == pos.size;
    let units = if full { pos.units } else { to64((pos.units as u128) * (size as u128) / (pos.size as u128))? };
    let coll = if full { pos.collateral } else { to64((pos.collateral as u128) * (size as u128) / (pos.size as u128))? };
    let pnl = side_pnl(pos.side, units, size, price);
    let funding = funding_owed(size, m.idx(pos.side) - pos.entry_idx);
    if funding != 0 {
        msg!("funding settled side={} amount={}", pos.side, funding);
    }
    let fee = bps(size, fee_bps);
    let payout = i2u(coll as i128 + pnl + funding - fee as i128);
    if pos.side == 0 {
        m.long_size -= size;
        m.long_units = m.long_units.saturating_sub(units);
    } else {
        m.short_size -= size;
        m.short_units = m.short_units.saturating_sub(units);
    }
    pos.size -= size;
    pos.units -= units;
    pos.collateral -= coll;
    cfg.total_collateral -= coll;
    if pos.size == 0 {
        // dust margin left after rounding goes back with the payout
        let rest = pos.collateral;
        cfg.total_collateral -= rest;
        pos.collateral = 0;
        pos.opened_ts = 0;
        return Ok(Fill { payout: payout + rest, fee });
    }
    Ok(Fill { payout, fee })
}

fn trigger_ok(o: &Order, p: &Price) -> bool {
    let long = o.side == 0;
    match o.kind {
        // limit open: long fills at or below the trigger, short at or above
        order_kind::LIMIT_OPEN => {
            let px = fill(p, long);
            if long {
                px <= o.trigger
            } else {
                px >= o.trigger
            }
        }
        order_kind::TAKE_PROFIT => {
            if long {
                p.price >= o.trigger
            } else {
                p.price <= o.trigger
            }
        }
        order_kind::STOP_LOSS => {
            if long {
                p.price <= o.trigger
            } else {
                p.price >= o.trigger
            }
        }
        // reduce only limit: the closing fill must be at the trader's price or better
        order_kind::LIMIT_CLOSE => {
            let px = fill(p, !long);
            if long {
                px >= o.trigger
            } else {
                px <= o.trigger
            }
        }
        order_kind::TRAILING_STOP => match o.trail_stop() {
            Some(stop) => {
                if long {
                    p.price <= stop
                } else {
                    p.price >= stop
                }
            }
            None => false,
        },
        _ => false,
    }
}

// ---------- entry ----------
pub fn process<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let tag = *data.first().ok_or(E::BadData)?;
    match tag {
        ix::INIT_CONFIG => init_config(pid, a, data),
        ix::ADD_MARKET => add_market(pid, a, data),
        ix::SET_PARAMS => set_params(pid, a, data),
        ix::DEPOSIT_LP => deposit_lp(pid, a, data),
        ix::WITHDRAW_LP => withdraw_lp(pid, a, data),
        ix::OPEN => open(pid, a, data),
        ix::CLOSE => close(pid, a, data),
        ix::ADD_COLLATERAL => add_collateral(pid, a, data),
        ix::REMOVE_COLLATERAL => remove_collateral(pid, a, data),
        ix::LIQUIDATE => liquidate(pid, a),
        ix::PLACE_ORDER => place_order(pid, a, data),
        ix::CANCEL_ORDER => cancel_order(pid, a),
        ix::EXECUTE_ORDER => execute_order(pid, a),
        ix::UPDATE_FUNDING => update_funding(pid, a),
        ix::BOOK_DIVIDEND => book_dividend(pid, a, data),
        ix::SET_DIVIDEND_MINT => set_dividend_mint(pid, a),
        ix::UPDATE_TRAIL => update_trail(pid, a),
        ix::PRUNE_ORDER => prune_order(pid, a),
        ix::EDIT_ORDER => edit_order(pid, a, data),
        _ => Err(E::BadData.into()),
    }
}

/// 0 init_config: [admin s w, config w, auth, vault w, lp_mint w, usdc_mint, token_2022, system]
///   data: keeper(32) params
fn init_config<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [admin, config, auth, vault, lp, usdc, token, sys, ..] = a else { return Err(E::BadAccount.into()) };
    signer(admin)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(sys, &system_program::ID)?;
    let (ck, cb) = pda(&[b"config"], pid);
    let (ak, _) = pda(&[b"auth"], pid);
    let (vk, vb) = pda(&[b"vault"], pid);
    let (lk, lb) = pda(&[b"lp"], pid);
    expect_key(config, &ck)?;
    expect_key(auth, &ak)?;
    expect_key(vault, &vk)?;
    expect_key(lp, &lk)?;
    let mi = read_mint(usdc)?;
    if mi.decimals != USDC_DECIMALS {
        return Err(E::BadAccount.into());
    }
    let mut r = args(data, 32 + PARAMS_LEN)?;
    let keeper = r.pk();
    let params = read_params(&mut r);
    validate_params(&params)?;
    create_pda(admin, config, sys, pid, &[b"config", &[cb]], CONFIG_LEN)?;
    // vault: Token-2022 account for USDC owned by auth
    let rent = Rent::get()?;
    invoke_signed(&system_instruction::create_account(admin.key, vault.key, rent.minimum_balance(165), 165, &TOKEN_2022), &[admin.clone(), vault.clone(), sys.clone()], &[&[b"vault", &[vb]]])?;
    let mut d = vec![18u8]; // InitializeAccount3
    d.extend_from_slice(ak.as_ref());
    invoke(&Instruction { program_id: TOKEN_2022, accounts: vec![AccountMeta::new(vk, false), AccountMeta::new_readonly(*usdc.key, false)], data: d }, &[vault.clone(), usdc.clone(), token.clone()])?;
    // LP mint, 6 dp, authority auth
    invoke_signed(&system_instruction::create_account(admin.key, lp.key, rent.minimum_balance(82), 82, &TOKEN_2022), &[admin.clone(), lp.clone(), sys.clone()], &[&[b"lp", &[lb]]])?;
    let mut d = vec![20u8, USDC_DECIMALS]; // InitializeMint2
    d.extend_from_slice(ak.as_ref());
    d.push(0); // no freeze authority
    invoke(&Instruction { program_id: TOKEN_2022, accounts: vec![AccountMeta::new(lk, false)], data: d }, &[lp.clone(), token.clone()])?;
    let cfg = Config { admin: *admin.key, keeper, usdc: *usdc.key, params, total_collateral: 0, total_escrow: 0, markets: vec![] };
    save_config(config, &cfg)
}

/// 1 add_market: [admin s w, config w, market w, system]  data: symbol(8) feed(32) max_lev u8 max_oi u64 multiplier u64
fn add_market<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [admin, config, market, sys, ..] = a else { return Err(E::BadAccount.into()) };
    signer(admin)?;
    let mut cfg = load_config(config, pid)?;
    expect_key(admin, &cfg.admin)?;
    if cfg.markets.len() >= MAX_MARKETS {
        return Err(E::BadData.into());
    }
    let mut r = args(data, 8 + 32 + 1 + 8 + 8)?;
    let symbol: [u8; 8] = r.take(8).try_into().unwrap();
    let feed: [u8; 32] = r.take(32).try_into().unwrap();
    let max_leverage = r.u8();
    let max_oi = r.u64();
    let multiplier = r.u64();
    validate_leverage(max_leverage, cfg.params.maint_bps)?;
    if max_oi == 0 || feed == [0u8; 32] {
        return Err(E::BadData.into());
    }
    let (mk, mb) = pda(&[b"market", &symbol], pid);
    expect_key(market, &mk)?;
    create_pda(admin, market, sys, pid, &[b"market", &symbol, &[mb]], MARKET_LEN)?;
    let m = Market { symbol, feed, max_leverage, max_oi, long_size: 0, long_units: 0, short_size: 0, short_units: 0, idx_long: 0, idx_short: 0, last_funding_ts: now()?, multiplier, dividends: 0, last_price: 0, last_price_ts: 0, bump: mb };
    save_market(market, &m)?;
    cfg.markets.push(mk);
    save_config(config, &cfg)
}

/// 2 set_params: [admin s, config w, (market w)]  data: keeper(32) params [max_lev u8 max_oi u64 when a market is passed]
fn set_params<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [admin, config, rest @ ..] = a else { return Err(E::BadAccount.into()) };
    signer(admin)?;
    let mut cfg = load_config(config, pid)?;
    expect_key(admin, &cfg.admin)?;
    let mut r = args(data, 32 + PARAMS_LEN)?;
    cfg.keeper = r.pk();
    cfg.params = read_params(&mut r);
    validate_params(&cfg.params)?;
    if let Some(ma) = rest.first() {
        let mut m = load_market(ma, pid)?;
        if data.len() >= 1 + 32 + PARAMS_LEN + 9 {
            m.max_leverage = r.u8();
            m.max_oi = r.u64();
        }
        save_market(ma, &m)?;
    }
    // the new maintenance level has to fit every listed market's leverage
    if let Some(ma) = rest.first() {
        validate_leverage(load_market(ma, pid)?.max_leverage, cfg.params.maint_bps)?;
    }
    save_config(config, &cfg)
}

/// 3 deposit_lp: [user s, config, auth, vault w, lp_mint w, usdc_mint, user_usdc w, user_lp w, token, (market, pyth)*]  data: amount u64 min_shares u64
fn deposit_lp<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [user, config, auth, vault, lp, usdc, user_usdc, user_lp, token, rest @ ..] = a else { return Err(E::BadAccount.into()) };
    signer(user)?;
    let cfg = load_config(config, pid)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(auth, &pda(&[b"auth"], pid).0)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    expect_key(lp, &pda(&[b"lp"], pid).0)?;
    let mut r = args(data, 16)?;
    let amount = r.u64();
    let min_shares = r.u64();
    if amount == 0 {
        return Err(E::ZeroAmount.into());
    }
    check_ta(user_usdc, usdc.key, user.key)?;
    check_ta(user_lp, lp.key, user.key)?;
    let t = now()?;
    let nav = pool_value(&cfg, vault_balance(vault, usdc.key, auth.key)?, rest, pid, t)?;
    let supply = read_mint(lp)?.supply;
    let shares = if supply == 0 {
        if amount < MIN_LP_SUPPLY {
            return Err(PE::PoolLiquidity.into());
        }
        amount
    } else {
        if nav <= 0 {
            return Err(PE::PoolLiquidity.into());
        }
        to64((amount as u128) * (supply as u128) / (nav as u128))?
    };
    if shares < min_shares || shares == 0 {
        return Err(E::Slippage.into());
    }
    pay_in(user_usdc, usdc, vault, user, token, amount)?;
    let (_, b) = pda(&[b"auth"], pid);
    invoke_signed(&ix_mint_to(lp.key, user_lp.key, auth.key, shares), &[lp.clone(), user_lp.clone(), auth.clone(), token.clone()], &[&[b"auth", &[b]]])
}

/// 4 withdraw_lp: same accounts as deposit  data: shares u64 min_out u64
fn withdraw_lp<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [user, config, auth, vault, lp, usdc, user_usdc, user_lp, token, rest @ ..] = a else { return Err(E::BadAccount.into()) };
    signer(user)?;
    let cfg = load_config(config, pid)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(auth, &pda(&[b"auth"], pid).0)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    expect_key(lp, &pda(&[b"lp"], pid).0)?;
    let mut r = args(data, 16)?;
    let shares = r.u64();
    let min_out = r.u64();
    if shares == 0 {
        return Err(E::ZeroAmount.into());
    }
    check_ta(user_usdc, usdc.key, user.key)?;
    check_ta(user_lp, lp.key, user.key)?;
    let t = now()?;
    let bal = vault_balance(vault, usdc.key, auth.key)?;
    let nav = pool_value(&cfg, bal, rest, pid, t)?;
    let supply = read_mint(lp)?.supply;
    if nav <= 0 || supply == 0 {
        return Err(PE::PoolLiquidity.into());
    }
    let left = supply.checked_sub(shares).ok_or(E::Insufficient)?;
    if left != 0 && left < MIN_LP_SUPPLY {
        return Err(PE::PoolLiquidity.into());
    }
    let out = to64((shares as u128) * (nav as u128) / (supply as u128))?;
    if out < min_out {
        return Err(E::Slippage.into());
    }
    // margin, escrow and every winning trader stay covered after the withdrawal
    let mut owed_pnl: i128 = 0;
    for (i, _) in cfg.markets.iter().enumerate() {
        let m = load_market(&rest[i * 2], pid)?;
        if m.long_size == 0 && m.short_size == 0 {
            continue;
        }
        let p = read_pyth(&rest[i * 2 + 1], &m.feed, t, cfg.params.max_age, u16::MAX)?;
        owed_pnl += m.trader_pnl(p.price).max(0);
        // and the pool keeps 10% of open interest as a buffer
        owed_pnl += ((m.long_size + m.short_size) / 10) as i128;
    }
    let reserved = cfg.total_collateral as i128 + cfg.total_escrow as i128 + owed_pnl;
    if (bal as i128) - (out as i128) < reserved {
        return Err(PE::PoolLiquidity.into());
    }
    invoke(&ix_burn(user_lp.key, lp.key, user.key, shares), &[user_lp.clone(), lp.clone(), user.clone(), token.clone()])?;
    pay_out(vault, usdc, user_usdc, auth, token, out, pid)
}

/// 5 open(side u8, size u64, collateral u64, acceptable_price u64, capped u8): [user s w, config w, market w, pyth, position w, auth, vault w, usdc_mint, user_usdc w, token, system]
fn open<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [user, config, market, pyth, position, auth, vault, usdc, user_usdc, token, sys, ..] = a else { return Err(E::BadAccount.into()) };
    signer(user)?;
    let mut cfg = load_config(config, pid)?;
    if cfg.params.paused != 0 {
        return Err(PE::Paused.into());
    }
    let mut m = load_market(market, pid)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(auth, &pda(&[b"auth"], pid).0)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    check_ta(user_usdc, usdc.key, user.key)?;
    let mut r = args(data, 1 + 24)?;
    let side = r.u8();
    let size = r.u64();
    let collateral = r.u64();
    let acceptable = r.u64();
    // Optional trailing flag: 1 = cap leverage at 5x for the capped-leverage flow.
    let capped = data.len() >= 27 && data[26] != 0;
    if side > 1 || size == 0 {
        return Err(E::BadData.into());
    }
    if collateral == 0 || (size as u128) > (collateral as u128) * (if capped { 5u8.min(m.max_leverage) } else { m.max_leverage }) as u128 {
        return Err(PE::Leverage.into());
    }
    let t = now()?;
    check_session(&m, t)?;
    let p = read_pyth(pyth, &m.feed, t, cfg.params.max_age, cfg.params.max_conf_bps)?;
    check_monotonic(&m, &p)?;
    let px = fill(&p, side == 0);
    if (side == 0 && px > acceptable) || (side == 1 && px < acceptable) {
        return Err(E::Slippage.into());
    }
    m.accrue(t, cfg.params.fund_bps_hour);
    let mut pos = get_or_create_position(pid, user, position, market.key, side, sys)?;
    let fee = bps(size, cfg.params.open_fee_bps);
    increase(&mut pos, &mut m, &mut cfg, size, collateral, px, p.price, t)?;
    pay_in(user_usdc, usdc, vault, user, token, collateral + fee)?;
    mark_price(&mut m, &p);
    msg!("open side={} size={} collateral={} price={} fee={}", side, size, collateral, px, fee);
    save_position(position, &pos)?;
    save_market(market, &m)?;
    save_config(config, &cfg)
}

fn get_or_create_position<'a>(pid: &Pubkey, payer: &AccountInfo<'a>, position: &AccountInfo<'a>, market: &Pubkey, side: u8, sys: &AccountInfo<'a>) -> Result<Position, ProgramError> {
    let (pk, pb) = pos_key(market, payer.key, side, pid);
    expect_key(position, &pk)?;
    if is_uninit(position) {
        expect_key(sys, &system_program::ID)?;
        create_pda(payer, position, sys, pid, &[b"pos", market.as_ref(), payer.key.as_ref(), &[side], &[pb]], POSITION_LEN_V2)?;
        return Ok(Position { owner: *payer.key, market: *market, side, bump: pb, ..Default::default() });
    }
    let p = load_position(position, pid)?;
    if &p.owner != payer.key || &p.market != market || p.side != side {
        return Err(E::BadAccount.into());
    }
    if position.data_len() < POSITION_LEN_V2 {
        // older account: grow it to hold the epoch, the owner tops up the rent
        expect_key(sys, &system_program::ID)?;
        let need = Rent::get()?.minimum_balance(POSITION_LEN_V2).saturating_sub(position.lamports());
        if need > 0 {
            invoke(&system_instruction::transfer(payer.key, position.key, need), &[payer.clone(), position.clone(), sys.clone()])?;
        }
        #[allow(deprecated)]
        position.realloc(POSITION_LEN_V2, true)?;
    }
    Ok(p)
}

/// 6 close: [user s, config w, market w, pyth, position w, auth, vault w, usdc_mint, user_usdc w, token, ..protection orders w]
///   data: size u64 (0 = all), acceptable u64. A full close cancels the protection orders passed after token.
fn close<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [user, config, market, pyth, position, auth, vault, usdc, user_usdc, token, orders @ ..] = a else { return Err(E::BadAccount.into()) };
    signer(user)?;
    let mut cfg = load_config(config, pid)?;
    let mut m = load_market(market, pid)?;
    let mut pos = load_position(position, pid)?;
    expect_key(user, &pos.owner)?;
    expect_key(market, &pos.market)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(auth, &pda(&[b"auth"], pid).0)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    check_ta(user_usdc, usdc.key, user.key)?;
    let mut r = args(data, 16)?;
    let mut size = r.u64();
    let acceptable = r.u64();
    if size == 0 {
        size = pos.size;
    }
    let t = now()?;
    // closing never fails on wide confidence: traders can always exit
    let p = read_pyth(pyth, &m.feed, t, cfg.params.max_age, u16::MAX)?;
    check_monotonic(&m, &p)?;
    let px = fill(&p, pos.side == 1);
    if (pos.side == 0 && px < acceptable) || (pos.side == 1 && px > acceptable) {
        return Err(E::Slippage.into());
    }
    m.accrue(t, cfg.params.fund_bps_hour);
    let fee_bps = cfg.params.open_fee_bps;
        let f = decrease(&mut pos, &mut m, &mut cfg, size, px, fee_bps)?;
    if pos.size > 0 {
        check_leverage(&pos, &m, p.price)?;
    }
    pay_out(vault, usdc, user_usdc, auth, token, f.payout, pid)?;
    msg!("close side={} size={} price={} payout={} fee={}", pos.side, size, px, f.payout, f.fee);
    if pos.size == 0 {
        cancel_siblings(pid, &pos, user, orders)?;
    }
    mark_price(&mut m, &p);
    save_position(position, &pos)?;
    save_market(market, &m)?;
    save_config(config, &cfg)
}

/// 7 add_collateral: [user s, config w, market w, position w, vault w, usdc_mint, user_usdc w, token]  data: amount u64
fn add_collateral<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [user, config, market, position, vault, usdc, user_usdc, token, ..] = a else { return Err(E::BadAccount.into()) };
    signer(user)?;
    let mut cfg = load_config(config, pid)?;
    let m = load_market(market, pid)?;
    let mut pos = load_position(position, pid)?;
    expect_key(user, &pos.owner)?;
    expect_key(market, &pos.market)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    check_ta(user_usdc, usdc.key, user.key)?;
    let amount = args(data, 8)?.u64();
    if amount == 0 || pos.size == 0 {
        return Err(E::ZeroAmount.into());
    }
    pay_in(user_usdc, usdc, vault, user, token, amount)?;
    pos.collateral += amount;
    cfg.total_collateral += amount;
    let _ = m;
    save_position(position, &pos)?;
    save_config(config, &cfg)
}

/// 8 remove_collateral: [user s, config w, market w, pyth, position w, auth, vault w, usdc_mint, user_usdc w, token]  data: amount u64
fn remove_collateral<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [user, config, market, pyth, position, auth, vault, usdc, user_usdc, token, ..] = a else { return Err(E::BadAccount.into()) };
    signer(user)?;
    let mut cfg = load_config(config, pid)?;
    let mut m = load_market(market, pid)?;
    let mut pos = load_position(position, pid)?;
    expect_key(user, &pos.owner)?;
    expect_key(market, &pos.market)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(auth, &pda(&[b"auth"], pid).0)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    check_ta(user_usdc, usdc.key, user.key)?;
    let amount = args(data, 8)?.u64();
    if amount == 0 || amount > pos.collateral {
        return Err(E::Insufficient.into());
    }
    let t = now()?;
    let p = read_pyth(pyth, &m.feed, t, cfg.params.max_age, cfg.params.max_conf_bps)?;
    check_monotonic(&m, &p)?;
    // an empty position (margin left after a liquidation) can always be withdrawn
    if pos.size > 0 {
        check_session(&m, t)?;
    }
    m.accrue(t, cfg.params.fund_bps_hour);
    mark_price(&mut m, &p);
    pos.collateral -= amount;
    cfg.total_collateral -= amount;
    check_leverage(&pos, &m, p.price)?;
    pay_out(vault, usdc, user_usdc, auth, token, amount, pid)?;
    save_position(position, &pos)?;
    save_market(market, &m)?;
    save_config(config, &cfg)
}

/// 9 liquidate: [liquidator s, config w, market w, pyth, position w, auth, vault w, usdc_mint, liquidator_usdc w, owner_usdc w, token, (owner w, ..protection orders w)]
/// The optional tail cancels the position's protection orders and refunds their rent to the owner.
fn liquidate<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>]) -> ProgramResult {
    let [liq, config, market, pyth, position, auth, vault, usdc, liq_usdc, owner_usdc, token, tail @ ..] = a else { return Err(E::BadAccount.into()) };
    signer(liq)?;
    let mut cfg = load_config(config, pid)?;
    let mut m = load_market(market, pid)?;
    let mut pos = load_position(position, pid)?;
    expect_key(market, &pos.market)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(auth, &pda(&[b"auth"], pid).0)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    check_ta(liq_usdc, usdc.key, liq.key)?;
    if pos.size == 0 {
        return Err(E::ZeroAmount.into());
    }
    let t = now()?;
    let equity = is_equity_symbol(&m.symbol);
    if equity && !us_cash_open(t) {
        return Err(PE::HoursClosed.into());
    }
    // Equity liquidations also honor the confidence cap; crypto may still exit on a wide print.
    let max_conf = if equity { cfg.params.max_conf_bps } else { u16::MAX };
    let p = read_pyth(pyth, &m.feed, t, cfg.params.max_age, max_conf)?;
    check_monotonic(&m, &p)?;
    m.accrue(t, cfg.params.fund_bps_hour);
    mark_price(&mut m, &p);
    let eq = pos.equity(&m, p.price);
    let maint = (pos.size as i128) * cfg.params.maint_bps as i128 / 10_000;
    if eq >= maint {
        return Err(PE::NotLiquidatable.into());
    }
    let size = pos.size;
    // close at mid with no trading fee; the liquidator gets its fee out of what is left, the owner the rest
    let f = decrease(&mut pos, &mut m, &mut cfg, size, p.price, 0)?;
    let liq_fee = bps(size, cfg.params.liq_fee_bps).min(f.payout);
    let to_owner = f.payout - liq_fee;
    pay_out(vault, usdc, liq_usdc, auth, token, liq_fee, pid)?;
    // The owner cannot be allowed to block their own liquidation by closing, freezing or setting
    // memo-required on their USDC account. If the push would fail, the remainder stays in the
    // (now empty) position as margin the owner withdraws later with remove_collateral.
    if to_owner > 0 {
        if can_receive(owner_usdc, usdc.key, &pos.owner) {
            pay_out(vault, usdc, owner_usdc, auth, token, to_owner, pid)?;
        } else {
            pos.collateral = to_owner;
            cfg.total_collateral = cfg.total_collateral.checked_add(to_owner).ok_or(E::Math)?;
            msg!("owner account cannot receive: {} kept as margin in the position", to_owner);
        }
    }
    msg!("liquidated side={} size={} price={} equity={} liq_fee={} owner={}", pos.side, size, p.price, eq, liq_fee, to_owner);
    if let [owner, orders @ ..] = tail {
        expect_key(owner, &pos.owner)?;
        cancel_siblings(pid, &pos, owner, orders)?;
    }
    save_position(position, &pos)?;
    save_market(market, &m)?;
    save_config(config, &cfg)
}

/// 10 place_order: [user s w, config w, market, order w, position w, vault w, usdc_mint, user_usdc w, token, system, (pyth)]
///   data: nonce u64, kind u8, side u8, trigger u64, size u64, collateral u64, [trail_dist u64, trail_bps u16]
/// Limit opens escrow collateral plus the opening fee. Take profit, stop loss, trailing stop and limit
/// close need an open position and remember its epoch. A trailing stop also takes the market's Pyth
/// account so its high water mark starts at the current price (or waits for its activation price).
fn place_order<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [user, config, market, order, position, vault, usdc, user_usdc, token, sys, extra @ ..] = a else { return Err(E::BadAccount.into()) };
    signer(user)?;
    let mut cfg = load_config(config, pid)?;
    let m = load_market(market, pid)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    expect_key(sys, &system_program::ID)?;
    check_ta(user_usdc, usdc.key, user.key)?;
    let mut r = args(data, 8 + 2 + 24)?;
    let nonce = r.u64();
    let kind = r.u8();
    let side = r.u8();
    let trigger = r.u64();
    let size = r.u64();
    let collateral = r.u64();
    let (trail_dist, trail_bps) = if data.len() >= 1 + 34 + 10 { (r.u64(), r.u16()) } else { (0, 0) };
    if side > 1 || kind > order_kind::LIMIT_CLOSE || (trigger == 0 && kind != order_kind::TRAILING_STOP) {
        return Err(PE::BadOrder.into());
    }
    if kind == order_kind::TRAILING_STOP && !trail_ok(trail_dist, trail_bps) {
        return Err(PE::BadOrder.into());
    }
    let (ok, ob) = pda(&[b"order", user.key.as_ref(), &nonce.to_le_bytes()], pid);
    expect_key(order, &ok)?;
    let pos = get_or_create_position(pid, user, position, market.key, side, sys)?;
    save_position(position, &pos)?;
    let mut fee = 0;
    if kind == order_kind::LIMIT_OPEN {
        if size == 0 || collateral == 0 || (size as u128) > (collateral as u128) * (m.max_leverage as u128) {
            return Err(PE::Leverage.into());
        }
        fee = bps(size, cfg.params.open_fee_bps);
        pay_in(user_usdc, usdc, vault, user, token, collateral + fee)?;
        cfg.total_escrow += collateral + fee;
    } else if pos.size == 0 {
        return Err(PE::BadOrder.into());
    }
    let t = now()?;
    let mut o = Order {
        owner: *user.key, market: *market.key, side, kind, trigger, size, collateral, fee, nonce, created: t,
        epoch: pos.epoch, flags: F_V2 | if kind == order_kind::LIMIT_OPEN { 0 } else { F_EPOCH }, trail_dist: 0, trail_bps: 0, hwm: 0,
    };
    if kind == order_kind::TRAILING_STOP {
        let pyth = extra.first().ok_or(E::BadAccount)?;
        let p = read_pyth(pyth, &m.feed, t, cfg.params.max_age, cfg.params.max_conf_bps)?;
        check_monotonic(&m, &p)?;
        o.trail_dist = if trail_bps > 0 { 0 } else { trail_dist };
        o.trail_bps = trail_bps;
        o.track(p.price);
    }
    create_pda(user, order, sys, pid, &[b"order", user.key.as_ref(), &nonce.to_le_bytes(), &[ob]], ORDER_LEN_V2)?;
    o.write(&mut order.try_borrow_mut_data()?);
    msg!("order placed kind={} side={} trigger={} size={} nonce={}", kind, side, trigger, size, nonce);
    save_config(config, &cfg)
}

fn trail_ok(dist: u64, b: u16) -> bool {
    (b > 0 && b <= MAX_TRAIL_BPS) || (b == 0 && dist > 0)
}

/// Closes protection orders of the position (owner, market, side) passed in `orders`, refunding their
/// rent to `owner`. Accounts already closed in this transaction are skipped; anything else is refused.
fn cancel_siblings(pid: &Pubkey, pos: &Position, owner: &AccountInfo, orders: &[AccountInfo]) -> Result<u32, ProgramError> {
    let mut n = 0;
    for acc in orders {
        if acc.lamports() == 0 {
            continue;
        }
        owned(acc, pid)?;
        let o = Order::read(&acc.try_borrow_data()?)?;
        if o.owner != pos.owner || o.market != pos.market || o.side != pos.side || !order_kind::protects(o.kind) {
            return Err(E::BadAccount.into());
        }
        expect_key(acc, &pda(&[b"order", o.owner.as_ref(), &o.nonce.to_le_bytes()], pid).0)?;
        close_account(acc, owner)?;
        n += 1;
    }
    if n > 0 {
        msg!("orders cancelled with position count={}", n);
    }
    Ok(n)
}

fn close_account(acc: &AccountInfo, dst: &AccountInfo) -> ProgramResult {
    let l = acc.lamports();
    **dst.try_borrow_mut_lamports()? += l;
    **acc.try_borrow_mut_lamports()? = 0;
    acc.try_borrow_mut_data()?.fill(0);
    Ok(())
}

/// 11 cancel_order: [user s w, config w, order w, auth, vault w, usdc_mint, user_usdc w, token]
fn cancel_order<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>]) -> ProgramResult {
    let [user, config, order, auth, vault, usdc, user_usdc, token, ..] = a else { return Err(E::BadAccount.into()) };
    signer(user)?;
    let mut cfg = load_config(config, pid)?;
    owned(order, pid)?;
    let o = Order::read(&order.try_borrow_data()?)?;
    expect_key(user, &o.owner)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(auth, &pda(&[b"auth"], pid).0)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    check_ta(user_usdc, usdc.key, user.key)?;
    if o.kind == order_kind::LIMIT_OPEN {
        let back = o.collateral + o.fee;
        cfg.total_escrow -= back;
        pay_out(vault, usdc, user_usdc, auth, token, back, pid)?;
    }
    close_account(order, user)?;
    save_config(config, &cfg)
}

/// 12 execute_order (anyone, normally the keeper): [executor s w, config w, market w, pyth, order w, position w, auth, vault w, usdc_mint, owner_usdc w, owner w, token, ..sibling protection orders w]
/// The order account's rent goes back to its owner. A protection fill that empties the position also
/// cancels the sibling orders passed after token (take profit cancels stop loss and the reverse).
fn execute_order<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>]) -> ProgramResult {
    let [exec, config, market, pyth, order, position, auth, vault, usdc, owner_usdc, owner, token, siblings @ ..] = a else { return Err(E::BadAccount.into()) };
    signer(exec)?;
    let mut cfg = load_config(config, pid)?;
    let mut m = load_market(market, pid)?;
    owned(order, pid)?;
    let mut o = Order::read(&order.try_borrow_data()?)?;
    expect_key(market, &o.market)?;
    expect_key(owner, &o.owner)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(auth, &pda(&[b"auth"], pid).0)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    let mut pos = load_position(position, pid)?;
    if pos.owner != o.owner || pos.market != o.market || pos.side != o.side {
        return Err(E::BadAccount.into());
    }
    let t = now()?;
    // A take profit is never urgent, so it waits for a tight print instead of filling across a wide
    // band; a stop loss must always be able to exit.
    let max_conf = if o.kind == order_kind::STOP_LOSS || o.kind == order_kind::TRAILING_STOP { u16::MAX } else { cfg.params.max_conf_bps };
    // The position this order protected is gone (closed, liquidated, or closed and opened again):
    // never let an old trigger act on a newer position. Orders carry the position epoch; orders
    // placed before epochs existed fall back to the open time.
    let stale = if o.flags & F_EPOCH != 0 { o.epoch != pos.epoch } else { pos.opened_ts > o.created };
    if order_kind::protects(o.kind) && (pos.size == 0 || stale) {
        close_account(order, owner)?;
        msg!("order dropped nonce={} position closed", o.nonce);
        return save_config(config, &cfg);
    }
    let p = read_pyth(pyth, &m.feed, t, cfg.params.max_age, max_conf)?;
    check_monotonic(&m, &p)?;
    if o.kind == order_kind::LIMIT_OPEN {
        check_session(&m, t)?;
    }
    if o.kind == order_kind::TRAILING_STOP {
        o.track(p.price);
    }
    if !trigger_ok(&o, &p) {
        return Err(PE::NotTriggered.into());
    }
    if cfg.params.paused != 0 && o.kind == order_kind::LIMIT_OPEN {
        return Err(PE::Paused.into());
    }
    m.accrue(t, cfg.params.fund_bps_hour);
    if o.kind == order_kind::LIMIT_OPEN {
        cfg.total_escrow -= o.collateral + o.fee;
        let px = fill(&p, o.side == 0);
        increase(&mut pos, &mut m, &mut cfg, o.size, o.collateral, px, p.price, t)?;
        msg!("limit filled side={} size={} price={}", o.side, o.size, px);
    } else {
        check_ta(owner_usdc, usdc.key, &o.owner)?;
        let size = if o.size == 0 { pos.size } else { o.size.min(pos.size) };
        let px = fill(&p, o.side == 1);
        let fee_bps = cfg.params.open_fee_bps;
        let f = decrease(&mut pos, &mut m, &mut cfg, size, px, fee_bps)?;
        pay_out(vault, usdc, owner_usdc, auth, token, f.payout, pid)?;
        let what = match o.kind {
            order_kind::TAKE_PROFIT => "take profit",
            order_kind::STOP_LOSS => "stop loss",
            order_kind::TRAILING_STOP => "trailing stop",
            _ => "limit close",
        };
        msg!("{} filled side={} size={} price={} payout={} nonce={}", what, o.side, size, px, f.payout, o.nonce);
        if pos.size == 0 {
            cancel_siblings(pid, &pos, owner, siblings)?;
        }
    }
    mark_price(&mut m, &p);
    close_account(order, owner)?;
    save_position(position, &pos)?;
    save_market(market, &m)?;
    save_config(config, &cfg)
}

/// 16 update_trail (anyone, normally the keeper): [any s, config, market w, pyth, order w]
/// Moves a trailing stop's high water mark to the verified Pyth price when that is better for the
/// position (or starts it once the activation price is reached). Never moves it backwards.
fn update_trail<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>]) -> ProgramResult {
    let [who, config, market, pyth, order, ..] = a else { return Err(E::BadAccount.into()) };
    signer(who)?;
    let cfg = load_config(config, pid)?;
    let mut m = load_market(market, pid)?;
    owned(order, pid)?;
    let mut o = Order::read(&order.try_borrow_data()?)?;
    expect_key(market, &o.market)?;
    if o.kind != order_kind::TRAILING_STOP || order.data_len() < ORDER_LEN_V2 {
        return Err(PE::BadOrder.into());
    }
    let p = read_pyth(pyth, &m.feed, now()?, cfg.params.max_age, cfg.params.max_conf_bps)?;
    // only the newest print may move a mark: an older one (cherry picked from max_age) is refused,
    // and every move advances the market's last print so the next one must be newer still
    check_monotonic(&m, &p)?;
    if !o.track(p.price) {
        return Err(PE::NotTriggered.into());
    }
    o.write(&mut order.try_borrow_mut_data()?);
    mark_price(&mut m, &p);
    save_market(market, &m)?;
    msg!("trail moved nonce={} hwm={} stop={}", o.nonce, o.hwm, o.trail_stop().unwrap_or(0));
    Ok(())
}

/// 17 prune_order (anyone): [any s, order w, position, owner w]
/// Closes a protection order whose position is empty or was replaced (epoch changed), refunding
/// its rent to the owner.
fn prune_order<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>]) -> ProgramResult {
    let [who, order, position, owner, ..] = a else { return Err(E::BadAccount.into()) };
    signer(who)?;
    owned(order, pid)?;
    let o = Order::read(&order.try_borrow_data()?)?;
    expect_key(owner, &o.owner)?;
    expect_key(position, &pos_key(&o.market, &o.owner, o.side, pid).0)?;
    if !order_kind::protects(o.kind) {
        return Err(PE::BadOrder.into());
    }
    let stale = if position.lamports() == 0 {
        true
    } else {
        let pos = load_position(position, pid)?;
        pos.size == 0 || (if o.flags & F_EPOCH != 0 { o.epoch != pos.epoch } else { pos.opened_ts > o.created })
    };
    if !stale {
        return Err(PE::BadOrder.into());
    }
    close_account(order, owner)?;
    msg!("order pruned nonce={}", o.nonce);
    Ok(())
}

/// 18 edit_order (owner): [user s, order w, (config, market, pyth)]  data: trigger u64, size u64, [trail_dist u64, trail_bps u16]
/// Limit opens can move their trigger only (the escrow stays). Protection orders can change trigger
/// and size (0 = whole position); trailing stops also their distance. Changing a trailing stop's
/// activation or distance restarts its high water mark from the current price (config, market and pyth needed).
fn edit_order<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [user, order, extra @ ..] = a else { return Err(E::BadAccount.into()) };
    signer(user)?;
    owned(order, pid)?;
    let mut o = Order::read(&order.try_borrow_data()?)?;
    expect_key(user, &o.owner)?;
    let mut r = args(data, 16)?;
    let trigger = r.u64();
    let size = r.u64();
    let (dist, b) = if data.len() >= 1 + 16 + 10 { (r.u64(), r.u16()) } else { (o.trail_dist, o.trail_bps) };
    if o.kind == order_kind::LIMIT_OPEN {
        if trigger == 0 {
            return Err(PE::BadOrder.into());
        }
        o.trigger = trigger;
    } else if o.kind == order_kind::TRAILING_STOP {
        if !trail_ok(dist, b) || order.data_len() < ORDER_LEN_V2 {
            return Err(PE::BadOrder.into());
        }
        let restart = trigger != o.trigger || dist != o.trail_dist || b != o.trail_bps;
        o.trigger = trigger;
        o.size = size;
        o.trail_dist = if b > 0 { 0 } else { dist };
        o.trail_bps = b;
        if restart {
            let [config, market, pyth, ..] = extra else { return Err(E::BadAccount.into()) };
            let cfg = load_config(config, pid)?;
            let m = load_market(market, pid)?;
            expect_key(market, &o.market)?;
            let p = read_pyth(pyth, &m.feed, now()?, cfg.params.max_age, cfg.params.max_conf_bps)?;
            check_monotonic(&m, &p)?;
            o.hwm = 0;
            o.track(p.price);
        }
    } else {
        if trigger == 0 {
            return Err(PE::BadOrder.into());
        }
        o.trigger = trigger;
        o.size = size;
    }
    o.write(&mut order.try_borrow_mut_data()?);
    msg!("order edited nonce={} trigger={} size={}", o.nonce, o.trigger, o.size);
    Ok(())
}

/// 13 update_funding (anyone): [config, market w]
fn update_funding<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>]) -> ProgramResult {
    let [config, market, ..] = a else { return Err(E::BadAccount.into()) };
    let cfg = load_config(config, pid)?;
    let mut m = load_market(market, pid)?;
    let (l0, s0) = (m.idx_long, m.idx_short);
    m.accrue(now()?, cfg.params.fund_bps_hour);
    msg!("funding accrued long={} short={} oi_long={} oi_short={}", m.idx_long - l0, m.idx_short - s0, m.long_size, m.short_size);
    save_market(market, &m)
}

/// 15 set_dividend_mint (admin): [admin s w, config, market w, x_mint, system]
/// Binds a stock market to its Token-2022 xStock mint (grows the market account by 32 bytes).
/// From then on book_dividend needs that mint and can never book above its on-chain multiplier.
fn set_dividend_mint<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>]) -> ProgramResult {
    let [admin, config, market, x, sys, ..] = a else { return Err(E::BadAccount.into()) };
    signer(admin)?;
    let cfg = load_config(config, pid)?;
    expect_key(admin, &cfg.admin)?;
    expect_key(sys, &system_program::ID)?;
    let m = load_market(market, pid)?;
    let (cur, _) = read_scaled(x, now()?)?;
    if dividend_mint(market)?.is_some() {
        return Err(E::AlreadyInitialized.into());
    }
    if market.data_len() < MARKET_LEN_V2 {
        let need = Rent::get()?.minimum_balance(MARKET_LEN_V2).saturating_sub(market.lamports());
        if need > 0 {
            invoke(&system_instruction::transfer(admin.key, market.key, need), &[admin.clone(), market.clone(), sys.clone()])?;
        }
        market.resize(MARKET_LEN_V2)?;
    }
    market.try_borrow_mut_data()?[MARKET_DIV_MINT_OFFSET..MARKET_LEN_V2].copy_from_slice(x.key.as_ref());
    msg!("dividend mint bound market={} mint={} mint_multiplier={} booked={}", market.key, x.key, cur, m.multiplier);
    Ok(())
}
fn dividend_mint(market: &AccountInfo) -> Result<Option<Pubkey>, ProgramError> {
    let d = market.try_borrow_data()?;
    if d.len() < MARKET_LEN_V2 {
        return Ok(None);
    }
    let k = rd_pk(&d, MARKET_DIV_MINT_OFFSET);
    Ok(if k == Pubkey::default() { None } else { Some(k) })
}

/// 14 book_dividend (keeper): [keeper s, config, market w, (x_mint when the market is bound)]  data: new_multiplier u64 (1e12)
/// Longs receive and shorts pay (new / old - 1) of their notional: the dividend Backed paid into the xStock.
fn book_dividend<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [keeper, config, market, rest @ ..] = a else { return Err(E::BadAccount.into()) };
    signer(keeper)?;
    let cfg = load_config(config, pid)?;
    if keeper.key != &cfg.keeper && keeper.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    let mut m = load_market(market, pid)?;
    let new_m = args(data, 8)?.u64();
    if new_m <= m.multiplier || m.multiplier == 0 {
        return Err(E::BadData.into());
    }
    // a single dividend is a small step; refuse anything above 10% as a bad read
    if (new_m as u128) * 10 > (m.multiplier as u128) * 11 {
        return Err(E::BadData.into());
    }
    // A bound market only books what the xStock mint itself shows, so a leaked keeper key cannot
    // walk the multiplier up 10% at a time and drain the pool through long funding.
    if let Some(mint) = dividend_mint(market)? {
        let x = rest.first().ok_or(E::BadAccount)?;
        expect_key(x, &mint)?;
        let (onchain, _) = read_scaled(x, now()?)?;
        // read_scaled truncates the f64 multiplier; the keeper rounds its decimal form, so allow 1e-12
        if new_m > onchain.saturating_add(1) {
            msg!("booked multiplier {} above the mint's {}", new_m, onchain);
            return Err(E::BadData.into());
        }
    }
    m.accrue(now()?, cfg.params.fund_bps_hour);
    let delta = ((new_m as u128 - m.multiplier as u128) * FUND_SCALE as u128 / m.multiplier as u128) as i128;
    m.idx_long += delta;
    m.idx_short -= delta;
    m.multiplier = new_m;
    m.dividends += 1;
    msg!("dividend booked multiplier={} per_notional_1e12={}", new_m, delta);
    save_market(market, &m)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn mk() -> Market {
        Market { symbol: *b"SPYx\0\0\0\0", feed: [0; 32], max_leverage: 20, max_oi: u64::MAX, long_size: 0, long_units: 0, short_size: 0, short_units: 0, idx_long: 0, idx_short: 0, last_funding_ts: 0, multiplier: 1_000_000_000_000, dividends: 0, last_price: 0, last_price_ts: 0, bump: 0 }
    }
    fn cfg() -> Config {
        Config { admin: Pubkey::default(), keeper: Pubkey::default(), usdc: Pubkey::default(), params: Params { open_fee_bps: 6, liq_fee_bps: 50, maint_bps: 250, max_conf_bps: 100, max_age: 60, fund_bps_hour: 10, paused: 0 }, total_collateral: 0, total_escrow: 0, markets: vec![] }
    }
    #[test]
    fn long_pnl_and_leverage() {
        let (mut m, mut c) = (mk(), cfg());
        let mut p = Position { side: 0, ..Default::default() };
        // 1,000 USD at 10x on a $500 asset
        increase(&mut p, &mut m, &mut c, 1_000_000_000, 100_000_000, 500_000_000, 500_000_000, 1).unwrap();
        assert_eq!(p.units, 2_000_000); // 2 units
        assert_eq!(p.pnl(550_000_000), 100_000_000); // +10% price = +100 USD
        assert_eq!(p.pnl(450_000_000), -100_000_000);
        // 21x fails
        let mut q = Position { side: 0, ..Default::default() };
        assert!(increase(&mut q, &mut m, &mut c, 2_100_000_000, 100_000_000, 500_000_000, 500_000_000, 1).is_err());
    }
    #[test]
    fn short_close_pays_profit() {
        let (mut m, mut c) = (mk(), cfg());
        let mut p = Position { side: 1, ..Default::default() };
        increase(&mut p, &mut m, &mut c, 1_000_000_000, 100_000_000, 500_000_000, 500_000_000, 1).unwrap();
        let f = decrease(&mut p, &mut m, &mut c, 1_000_000_000, 450_000_000, 6).unwrap();
        // margin 100 + 100 profit - 0.6 fee
        assert_eq!(f.payout, 199_400_000);
        assert_eq!(c.total_collateral, 0);
        assert_eq!(m.short_size, 0);
    }
    #[test]
    fn dividend_moves_value_from_shorts_to_longs() {
        let (mut m, mut c) = (mk(), cfg());
        let mut l = Position { side: 0, ..Default::default() };
        let mut s = Position { side: 1, ..Default::default() };
        increase(&mut l, &mut m, &mut c, 1_000_000_000, 100_000_000, 500_000_000, 500_000_000, 1).unwrap();
        increase(&mut s, &mut m, &mut c, 1_000_000_000, 100_000_000, 500_000_000, 500_000_000, 1).unwrap();
        // +0.3% multiplier step
        let delta = (3_000_000_000u128 * FUND_SCALE as u128 / 1_000_000_000_000) as i128;
        m.idx_long += delta;
        m.idx_short -= delta;
        assert_eq!(l.funding(&m), 3_000_000);
        assert_eq!(s.funding(&m), -3_000_000);
    }
    #[test]
    fn skew_funding_charges_crowded_side() {
        let (mut m, mut c) = (mk(), cfg());
        let mut l = Position { side: 0, ..Default::default() };
        increase(&mut l, &mut m, &mut c, 1_000_000_000, 100_000_000, 500_000_000, 500_000_000, 0).unwrap();
        m.last_funding_ts = 0;
        m.accrue(3600, 10); // fully long skewed, 10 bps an hour
        assert_eq!(l.funding(&m), -1_000_000); // 0.1% of 1,000 USD
    }
}

#[cfg(test)]
mod hours_tests {
    use super::*;

    #[test]
    fn sunday_is_closed() {
        // 2026-11-29 15:00 America/New_York (Sunday) = 2026-11-29 20:00 UTC
        assert!(!us_cash_open(1795982400));
    }

    #[test]
    fn friday_afternoon_open() {
        // 2026-11-27 15:00 EST = 2026-11-27 20:00 UTC
        assert!(us_cash_open(1795809600));
    }

    #[test]
    fn friday_after_close() {
        // 2026-11-27 16:00 EST = 2026-11-27 21:00 UTC
        assert!(!us_cash_open(1795813200));
    }

    #[test]
    fn friday_at_open() {
        // 2026-11-27 09:30 EST = 2026-11-27 14:30 UTC
        assert!(us_cash_open(1795789800));
    }

    #[test]
    fn friday_before_open() {
        // 2026-11-27 09:29 EST
        assert!(!us_cash_open(1795789740));
    }

    #[test]
    fn july_weekday_edt() {
        // 2026-07-15 10:00 EDT = 2026-07-15 14:00 UTC
        assert!(us_cash_open(1784124000));
    }

    #[test]
    fn equity_symbol() {
        let mut s = [0u8; 8];
        s[..4].copy_from_slice(b"SPYx");
        assert!(is_equity_symbol(&s));
        let mut sol = [0u8; 8];
        sol[..3].copy_from_slice(b"SOL");
        assert!(!is_equity_symbol(&sol));
    }
}
