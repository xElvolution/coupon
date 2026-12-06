//! coupon_desk: limit orders, TWAP orders and recurring buys on the coupon (d) and share (p) pools.
//!
//! Each owner has one desk, a system PDA that escrows the input of every open order and trades
//! through coupon_market on the owner's behalf. Orders:
//!   limit      buy below or sell above a price; any keeper may fill it, in one or more parts, once
//!              the pool crosses the price. The limit is enforced here as the swap's minimum output.
//!   twap       the input is split into N equal slices, one per interval; the configured keeper
//!              fills each slice when it is due (or anyone, if the order carries a price guard).
//!   recurring  a weekly or monthly buy: the budget for N buys is escrowed up front and one buy
//!              runs per interval. Cancel at any time to get the rest back.
//! Fills pay the output straight to the owner's token account.
//!
//! Keeper filled slices (TWAP and recurring orders without a limit price) are bounded on chain:
//! the fill must return at least the slice's value at the coupon_lend risk price (which follows the
//! pool by at most 10% an hour inside the xStock's Pyth bounds) less `SLICE_MAX_BPS`, whatever
//! minimum the keeper passes. A sandwich or a keeper passing 1 cannot fill a slice badly.
//!
//! Accounts (PDAs of this program):
//!   config ["config"]               admin, USDC mint, keeper, paused
//!   desk   ["desk", owner]          system account that owns the escrow token accounts
//!   order  ["order", owner, id u64] one order and its fill history
//!
//! Admin powers: init config, change the keeper, pause new orders. The admin cannot move funds.

use coupon_common::*;
use pro_common::*;
use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint::ProgramResult,
    msg,
    program::invoke,
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction,
    system_program,
    sysvar::Sysvar,
};

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub const CONFIG_LEN: usize = 112;
/// coupon_lend, whose market accounts carry the oracle bounded risk prices used as slice references
pub const LEND_ID: Pubkey = solana_program::pubkey!("AaUBb6jigB8uEHhr6VJER5DQBRRZPsiZaqet7fwec2H");
/// worst price a keeper filled slice may get against the reference, and how old the reference may be
pub const SLICE_MAX_BPS: u16 = 300;
pub const REF_MAX_AGE: i64 = 3600;
pub const ORDER_LEN: usize = 208;
const TAG_CONFIG: &[u8; 8] = b"CPNDCFG1";
const TAG_ORDER: &[u8; 8] = b"CPNDORD1";
pub const POS_LEN: usize = 24; // coupon_vault position, opened by the desk on its first coupon buy

pub mod ix {
    pub const INIT_CONFIG: u8 = 0;
    pub const SET_CONFIG: u8 = 1;
    pub const PLACE: u8 = 2;
    pub const CANCEL: u8 = 3;
    pub const FILL: u8 = 4;
    pub const CLOSE: u8 = 5;
    pub const SWEEP: u8 = 6;
}
pub const KIND_LIMIT: u8 = 0;
pub const KIND_TWAP: u8 = 1;
pub const KIND_RECURRING: u8 = 2;
pub const SIDE_BUY: u8 = 0;
pub const SIDE_SELL: u8 = 1;
pub const OPEN: u8 = 0;
pub const DONE: u8 = 1;
pub const CANCELLED: u8 = 2;

struct Config {
    admin: Pubkey,
    usdc: Pubkey,
    keeper: Pubkey,
    paused: bool,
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
    Ok(Config { admin: rd_pk(&d, 8), usdc: rd_pk(&d, 40), keeper: rd_pk(&d, 72), paused: d[104] == 1 })
}

struct Order {
    owner: Pubkey,
    vmarket: Pubkey,
    mint: Pubkey,
    is_d: bool,
    side: u8,
    kind: u8,
    status: u8,
    bump: u8,
    id: u64,
    total_in: u64,
    remaining: u64,
    limit_px: u64,
    slices: u16,
    filled: u16,
    interval: i64,
    next_at: i64,
    expires: i64,
    out_total: u64,
    created: i64,
    last_fill: i64,
}
fn load_order(a: &AccountInfo, pid: &Pubkey) -> Result<Order, ProgramError> {
    if a.owner != pid {
        return Err(E::BadAccount.into());
    }
    let d = a.try_borrow_data()?;
    if d.len() < ORDER_LEN || &d[..8] != TAG_ORDER {
        return Err(E::BadAccount.into());
    }
    let o = Order {
        owner: rd_pk(&d, 8),
        vmarket: rd_pk(&d, 40),
        mint: rd_pk(&d, 72),
        is_d: d[104] == 1,
        side: d[105],
        kind: d[106],
        status: d[107],
        bump: d[108],
        id: rd_u64(&d, 112),
        total_in: rd_u64(&d, 120),
        remaining: rd_u64(&d, 128),
        limit_px: rd_u64(&d, 136),
        slices: rd_u16(&d, 144),
        filled: rd_u16(&d, 146),
        interval: rd_i64(&d, 152),
        next_at: rd_i64(&d, 160),
        expires: rd_i64(&d, 168),
        out_total: rd_u64(&d, 176),
        created: rd_i64(&d, 184),
        last_fill: rd_i64(&d, 192),
    };
    let k = Pubkey::create_program_address(&[b"order", o.owner.as_ref(), &o.id.to_le_bytes(), &[o.bump]], pid).map_err(|_| E::BadAccount)?;
    if a.key != &k {
        return Err(E::BadAccount.into());
    }
    Ok(o)
}
fn save_order(a: &AccountInfo, o: &Order) -> ProgramResult {
    let mut d = a.try_borrow_mut_data()?;
    d[..8].copy_from_slice(TAG_ORDER);
    d[8..40].copy_from_slice(o.owner.as_ref());
    d[40..72].copy_from_slice(o.vmarket.as_ref());
    d[72..104].copy_from_slice(o.mint.as_ref());
    d[104] = o.is_d as u8;
    d[105] = o.side;
    d[106] = o.kind;
    d[107] = o.status;
    d[108] = o.bump;
    wr_u64(&mut d, 112, o.id);
    wr_u64(&mut d, 120, o.total_in);
    wr_u64(&mut d, 128, o.remaining);
    wr_u64(&mut d, 136, o.limit_px);
    wr_u16(&mut d, 144, o.slices);
    wr_u16(&mut d, 146, o.filled);
    wr_i64(&mut d, 152, o.interval);
    wr_i64(&mut d, 160, o.next_at);
    wr_i64(&mut d, 168, o.expires);
    wr_u64(&mut d, 176, o.out_total);
    wr_i64(&mut d, 184, o.created);
    wr_i64(&mut d, 192, o.last_fill);
    Ok(())
}
impl Order {
    fn src_mint(&self, usdc: &Pubkey) -> Pubkey {
        if self.side == SIDE_BUY { *usdc } else { self.mint }
    }
    fn out_mint(&self, usdc: &Pubkey) -> Pubkey {
        if self.side == SIDE_BUY { self.mint } else { *usdc }
    }
    /// the input of the next fill for sliced orders: an equal share of what is left
    fn slice_in(&self) -> u64 {
        let left = (self.slices.saturating_sub(self.filled)).max(1) as u64;
        self.remaining / left
    }
    /// least output the order accepts for `amount_in` (0 when it has no price)
    fn price_floor(&self, amount_in: u64) -> Result<u64, ProgramError> {
        if self.limit_px == 0 {
            return Ok(0);
        }
        // rounded up, in the owner's favour
        let (n, dv) = if self.side == SIDE_BUY {
            // most USDC per token: tokens out >= usdc_in / limit
            (mul(amount_in as u128, 100_000_000)?, self.limit_px as u128)
        } else {
            (mul(amount_in as u128, self.limit_px as u128)?, 100_000_000u128)
        };
        to64(div(n + dv - 1, dv)?)
    }
}

fn desk_key(pid: &Pubkey, owner: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"desk", owner.as_ref()], pid)
}

pub fn process(pid: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (&tag, rest) = data.split_first().ok_or(E::BadData)?;
    match tag {
        ix::INIT_CONFIG => init_config(pid, accounts),
        ix::SET_CONFIG => set_config(pid, accounts, *rest.first().ok_or(E::BadData)?),
        ix::PLACE => place(pid, accounts, rest),
        ix::CANCEL => cancel(pid, accounts),
        ix::FILL => fill(pid, accounts, arg_u64(rest, 0)?, arg_u64(rest, 1)?),
        ix::CLOSE => close(pid, accounts),
        ix::SWEEP => sweep(pid, accounts),
        _ => Err(E::BadData.into()),
    }
}

/// 0 init_config: [admin s w, config w, usdc, keeper, system]
fn init_config(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [admin, config, usdc, keeper, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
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
    d[72..104].copy_from_slice(keeper.key.as_ref());
    msg!("event:desk_init admin={} usdc={} keeper={}", admin.key, usdc.key, keeper.key);
    Ok(())
}

/// 1 set_config(paused u8): [admin s, config w, keeper]
fn set_config(pid: &Pubkey, a: &[AccountInfo], paused: u8) -> ProgramResult {
    let [admin, config, keeper, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    let c = load_config(config, pid)?;
    if admin.key != &c.admin {
        return Err(E::Unauthorized.into());
    }
    let mut d = config.try_borrow_mut_data()?;
    d[72..104].copy_from_slice(keeper.key.as_ref());
    d[104] = (paused == 1) as u8;
    msg!("event:desk_config keeper={} paused={}", keeper.key, paused == 1);
    Ok(())
}

/// 2 place(id u64, kind u8, side u8, total_in u64, limit_px u64, slices u16, interval i64, start_at i64, expires i64):
/// [0 owner s w, 1 config, 2 order w, 3 desk w, 4 owner_src w, 5 desk_src w, 6 src_mint, 7 token, 8 system,
///  9 vault_market, 10 pool, 11.. hook accounts when the input is a coupon]
fn place(pid: &Pubkey, a: &[AccountInfo], r: &[u8]) -> ProgramResult {
    let [owner, config, order, desk, osrc, dsrc, smint, tok, sys, vmarket, pool, hook @ ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(owner)?;
    let c = load_config(config, pid)?;
    if c.paused {
        return Err(PE::Paused.into());
    }
    expect_key(tok, &TOKEN_2022)?;
    expect_key(sys, &system_program::ID)?;
    if r.len() < 52 {
        return Err(E::BadData.into());
    }
    let id = rd_u64(r, 0);
    let (kind, side) = (r[8], r[9]);
    let total_in = rd_u64(r, 10);
    let limit_px = rd_u64(r, 18);
    let slices = rd_u16(r, 26);
    let interval = rd_i64(r, 28);
    let start_at = rd_i64(r, 36);
    let expires = rd_i64(r, 44);
    let now = Clock::get()?.unix_timestamp;
    if side > SIDE_SELL || total_in == 0 {
        return Err(PE::BadParams.into());
    }
    match kind {
        KIND_LIMIT => {
            if limit_px == 0 || slices != 1 || interval != 0 {
                return Err(PE::BadParams.into());
            }
        }
        KIND_TWAP => {
            if !(2..=100).contains(&slices) || interval < 60 || interval > 7 * 86_400 {
                return Err(PE::BadParams.into());
            }
        }
        KIND_RECURRING => {
            if side != SIDE_BUY || slices == 0 || slices > 520 || interval < 86_400 {
                return Err(PE::BadParams.into());
            }
        }
        _ => return Err(PE::BadParams.into()),
    }
    if expires != 0 && expires <= now {
        return Err(PE::Expired.into());
    }
    if (total_in / slices as u64) == 0 {
        return Err(E::ZeroAmount.into());
    }
    let vm = load_vault_market(vmarket)?;
    let pool_mint = {
        let d = pool.try_borrow_data()?;
        if d.len() < 137 {
            return Err(E::EmptyPool.into());
        }
        rd_pk(&d, 72)
    };
    let is_d = pool_mint == vm.d;
    if !is_d && pool_mint != vm.p {
        return Err(E::NotCoupon.into());
    }
    check_pool(pool, &pool_mint, vmarket.key)?;
    if is_d && side == SIDE_BUY && now >= vm.maturity {
        return Err(E::Matured.into());
    }
    let src = if side == SIDE_BUY { c.usdc } else { pool_mint };
    expect_key(smint, &src)?;
    let (dk, _) = desk_key(pid, owner.key);
    expect_key(desk, &dk)?;
    if check_ta(osrc, &src, owner.key)? < total_in {
        return Err(E::Insufficient.into());
    }
    check_ta(dsrc, &src, &dk)?;
    let (ok, ob) = Pubkey::find_program_address(&[b"order", owner.key.as_ref(), &id.to_le_bytes()], pid);
    expect_key(order, &ok)?;
    create_pda(owner, order, sys, pid, &[b"order", owner.key.as_ref(), &id.to_le_bytes(), &[ob]], ORDER_LEN)?;
    // a desk buying coupons opens its coupon_vault position on the first fill and pays its rent
    if is_d && side == SIDE_BUY {
        let need = Rent::get()?.minimum_balance(POS_LEN);
        if desk.lamports() < need {
            invoke(&system_instruction::transfer(owner.key, desk.key, need - desk.lamports()), &[owner.clone(), desk.clone(), sys.clone()])?;
        }
    }
    user_transfer(osrc, smint, dsrc, owner, total_in, if side == SIDE_BUY { USDC_DECIMALS } else { X_DECIMALS }, if is_d && side == SIDE_SELL { hook } else { &[] })?;
    let o = Order {
        owner: *owner.key,
        vmarket: *vmarket.key,
        mint: pool_mint,
        is_d,
        side,
        kind,
        status: OPEN,
        bump: ob,
        id,
        total_in,
        remaining: total_in,
        limit_px,
        slices,
        filled: 0,
        interval,
        next_at: start_at.max(now),
        expires,
        out_total: 0,
        created: now,
        last_fill: 0,
    };
    save_order(order, &o)?;
    msg!(
        "event:order_place owner={} id={} kind={} side={} mint={} in={} limit_px={} slices={} interval={} next={}",
        owner.key, id, kind, side, pool_mint, total_in, limit_px, slices, interval, o.next_at
    );
    Ok(())
}

/// 3 cancel: [0 owner s w, 1 config, 2 order w, 3 desk, 4 owner_src w, 5 desk_src w, 6 src_mint, 7 token, 8.. hook]
fn cancel(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [owner, config, order, desk, osrc, dsrc, smint, tok, hook @ ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(owner)?;
    let c = load_config(config, pid)?;
    expect_key(tok, &TOKEN_2022)?;
    let mut o = load_order(order, pid)?;
    if owner.key != &o.owner {
        return Err(E::Unauthorized.into());
    }
    if o.status != OPEN {
        return Err(PE::Closed.into());
    }
    let src = o.src_mint(&c.usdc);
    expect_key(smint, &src)?;
    let (dk, db) = desk_key(pid, owner.key);
    expect_key(desk, &dk)?;
    check_ta(osrc, &src, owner.key)?;
    check_ta(dsrc, &src, &dk)?;
    let back = o.remaining;
    let dec = if o.side == SIDE_BUY { USDC_DECIMALS } else { X_DECIMALS };
    pda_transfer(dsrc, smint, osrc, desk, back, dec, if o.is_d && o.side == SIDE_SELL { hook } else { &[] }, &[b"desk", owner.key.as_ref(), &[db]])?;
    o.remaining = 0;
    o.status = CANCELLED;
    save_order(order, &o)?;
    msg!("event:order_cancel owner={} id={} returned={} filled={}", owner.key, o.id, back, o.filled);
    Ok(())
}

/// 4 fill(amount_in u64, min_out u64):
/// [0 keeper s w, 1 config, 2 order w, 3 desk w, 4 owner_out w, 5 out_mint, 6 market_program,
///  7.. coupon_market trade accounts with the desk as user (22, plus 8 hook accounts for a coupon pool),
///  then for a coupon buy the hook accounts of the desk to owner transfer (8),
///  then for TWAP and recurring orders the coupon_lend market of the vault market (price reference)]
fn fill(pid: &Pubkey, a: &[AccountInfo], amount_in: u64, min_out: u64) -> ProgramResult {
    let [keeper, config, order, desk, oout, omint, mprog, rest @ ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(keeper)?;
    let c = load_config(config, pid)?;
    let mut o = load_order(order, pid)?;
    if o.status != OPEN || o.remaining == 0 {
        return Err(PE::Closed.into());
    }
    let now = Clock::get()?.unix_timestamp;
    if o.expires != 0 && now >= o.expires {
        return Err(PE::Expired.into());
    }
    if now < o.next_at {
        return Err(PE::NotDue.into());
    }
    let amount = if o.kind == KIND_LIMIT {
        // no dust fills: at least 1% of the order (or all that is left)
        if amount_in == 0 || amount_in > o.remaining || amount_in < (o.total_in / 100).max(1).min(o.remaining) {
            return Err(PE::BadParams.into());
        }
        amount_in
    } else {
        // sliced orders run on schedule; without a price guard only the configured keeper may fill
        if o.limit_px == 0 && keeper.key != &c.keeper {
            return Err(PE::KeeperOnly.into());
        }
        o.slice_in()
    };
    let (dk, db) = desk_key(pid, &o.owner);
    expect_key(desk, &dk)?;
    let out_mint = o.out_mint(&c.usdc);
    expect_key(omint, &out_mint)?;
    check_ta(oout, &out_mint, &o.owner)?;
    let tlen = TRADE_FIXED + if o.is_d { HOOK_LEN } else { 0 };
    if rest.len() < tlen {
        return Err(ProgramError::NotEnoughAccountKeys);
    }
    let (slice, after) = rest.split_at(tlen);
    check_trade_slice(slice, &dk, &o.mint, &c.usdc, &o.vmarket)?;
    let (src_acc, out_acc) = if o.side == SIDE_BUY { (&slice[9], &slice[8]) } else { (&slice[8], &slice[9]) };
    if check_ta(src_acc, &o.src_mint(&c.usdc), &dk)? < amount {
        return Err(E::Insufficient.into());
    }
    let mut floor = o.price_floor(amount)?.max(min_out).max(1);
    if o.kind != KIND_LIMIT {
        let hl = if o.is_d && o.side == SIDE_BUY { HOOK_LEN } else { 0 };
        let lm = after.get(hl).ok_or(ProgramError::NotEnoughAccountKeys)?;
        let r = ref_price(lm, &o, now)?;
        floor = floor.max(slice_floor(o.side == SIDE_BUY, amount, r, SLICE_MAX_BPS)?);
    }
    let seeds: &[&[u8]] = &[b"desk", o.owner.as_ref(), &[db]];
    let before = check_ta(out_acc, &out_mint, &dk)?;
    cpi_trade(mprog, slice, if o.side == SIDE_BUY { 3 } else { 2 }, amount, floor, seeds)?;
    let got = check_ta(out_acc, &out_mint, &dk)? - before;
    if got < floor {
        return Err(PE::PriceGuard.into());
    }
    let hook: &[AccountInfo] = if o.is_d && o.side == SIDE_BUY {
        if after.len() < HOOK_LEN {
            return Err(ProgramError::NotEnoughAccountKeys);
        }
        &after[..HOOK_LEN]
    } else {
        &[]
    };
    let dec = if o.side == SIDE_BUY { X_DECIMALS } else { USDC_DECIMALS };
    pda_transfer(out_acc, omint, oout, &slice[0], got, dec, hook, seeds)?;
    o.remaining -= amount;
    o.filled = o.filled.saturating_add(1);
    o.out_total = o.out_total.saturating_add(got);
    o.last_fill = now;
    if o.kind != KIND_LIMIT {
        o.next_at = now + o.interval;
    }
    if o.remaining == 0 || (o.kind != KIND_LIMIT && o.filled >= o.slices) {
        o.status = DONE;
    }
    save_order(order, &o)?;
    msg!(
        "event:order_fill owner={} id={} kind={} side={} in={} out={} slice={}/{} left={} keeper={}",
        o.owner, o.id, o.kind, o.side, amount, got, o.filled, o.slices, o.remaining, keeper.key
    );
    Ok(())
}

/// 5 close: [owner s w, order w]. Removes a filled or cancelled order and refunds its rent.
fn close(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [owner, order, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(owner)?;
    let o = load_order(order, pid)?;
    if owner.key != &o.owner {
        return Err(E::Unauthorized.into());
    }
    if o.status == OPEN {
        return Err(PE::BadParams.into());
    }
    let lam = order.lamports();
    **owner.try_borrow_mut_lamports()? += lam;
    **order.try_borrow_mut_lamports()? = 0;
    order.try_borrow_mut_data()?.fill(0);
    msg!("event:order_close owner={} id={}", owner.key, o.id);
    Ok(())
}

/// 6 sweep: [any s, desk, owner, desk_x w, owner_x w, x_mint, token]. Coupon income the desk
/// collected while it escrowed coupons always goes to the owner.
fn sweep(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [who, desk, owner, dx, ox, x, tok, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(who)?;
    expect_key(tok, &TOKEN_2022)?;
    let (dk, db) = desk_key(pid, owner.key);
    expect_key(desk, &dk)?;
    let b = check_ta(dx, x.key, &dk)?;
    check_ta(ox, x.key, owner.key)?;
    if b == 0 {
        return Err(PE::Nothing.into());
    }
    pda_transfer(dx, x, ox, desk, b, X_DECIMALS, &[], &[b"desk", owner.key.as_ref(), &[db]])?;
    msg!("event:desk_sweep owner={} x={} amount={}", owner.key, x.key, b);
    Ok(())
}

/// The coupon_lend risk price of the order's token: the market must be coupon_lend's, for the
/// order's vault market, and poked within `REF_MAX_AGE`.
fn ref_price(lm: &AccountInfo, o: &Order, now: i64) -> Result<u64, ProgramError> {
    if lm.owner != &LEND_ID {
        return Err(PE::NoOracle.into());
    }
    let d = lm.try_borrow_data()?;
    if d.len() < 246 || &d[..8] != b"CPNLMKT1" || rd_pk(&d, 8) != o.vmarket {
        return Err(PE::NoOracle.into());
    }
    let (k, _) = Pubkey::find_program_address(&[b"lmarket", rd_pk(&d, 104).as_ref()], &LEND_ID);
    if lm.key != &k {
        return Err(PE::NoOracle.into());
    }
    let px = if o.is_d { rd_u64(&d, 206) } else { rd_u64(&d, 214) };
    let ts = rd_i64(&d, 222);
    if now - ts > REF_MAX_AGE {
        msg!("price reference is {}s old, poke the lend market first", now - ts);
        return Err(PE::StalePrice.into());
    }
    Ok(px)
}
