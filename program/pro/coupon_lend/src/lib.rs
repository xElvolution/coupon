//! coupon_lend: borrow USDC against coupon (d) tokens, and the coupon's own dividends pay the loan.
//!
//! Lenders deposit USDC into one pool and earn the interest borrowers pay. Borrowers lock d tokens
//! in a per loan escrow and borrow up to `ltv_bps` of their value. Every dividend the locked coupons
//! earn is claimed by a permissionless keeper (`harvest`: coupon_vault claim, then split of the
//! claimed xStock into share and coupon), and `sell_income` sells those through the 0.30% coupon
//! pools for USDC that repays the debt. Anything above the debt goes to the borrower.
//!
//! Accounts (PDAs of this program):
//!   config  ["config"]               admin, USDC mint, lender shares, scaled debt, borrow index, rate curve
//!   auth    ["auth"]                 owner of the pool USDC account (its associated account)
//!   market  ["lmarket", d_mint]      one per coupon: vault market, mints, pools, LTV, liquidation
//!                                    threshold, bonus, risk prices
//!   loan    ["loan", market, owner]  collateral, scaled debt and income history of one borrower
//!   escrow  ["esc", loan]            system PDA that owns the loan's token accounts
//!   lender  ["lender", owner]        pool shares of one lender
//!
//! Prices: anchored to Pyth. Each market has an oracle account (["oracle", lmarket]) naming the
//! xStock's Pyth feed. A coupon is never valued above `cap_bps` of the stock's Pyth price, and a
//! share stays between the stock price minus that cap and the stock price. Inside those bounds the
//! coupon pool price is a secondary signal: a risk price follows it by at most 10% per hour.
//! Borrowing and collateral withdrawals use the lowest of pool price, risk price and the Pyth cap,
//! and the whole market can borrow against at most `depth_bps` of the coupon pool's USDC reserve;
//! liquidations use the risk price, so a single trade cannot force one. Pool reserves must be the
//! pool's associated token accounts. Without a fresh, fully verified Pyth price nothing is priced.
//!
//! Admin powers: init config, list a coupon, set the rate curve and the LTV, liquidation threshold
//! (never above 70%, the One Margin coupon haircut) and bonus, and pause new borrowing. The admin
//! cannot move user funds.

use coupon_common::*;
use pro_common::*;
use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint::ProgramResult,
    msg,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey::Pubkey,
    system_program,
    sysvar::Sysvar,
};

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub const CONFIG_LEN: usize = 160;
pub const MARKET_LEN: usize = 256;
pub const LOAN_LEN: usize = 144;
pub const LENDER_LEN: usize = 64;
pub const ORACLE_LEN: usize = 80;
const TAG_ORACLE: &[u8; 8] = b"CPNLORC1";
/// Longest Pyth age an admin may allow. Devnet builds accept the last devnet print of the xStock
/// feeds (Pyth stopped pushing them), mainnet builds a few minutes at most.
#[cfg(feature = "devnet")]
pub const MAX_AGE_LIMIT: u32 = 200 * 86_400;
#[cfg(not(feature = "devnet"))]
pub const MAX_AGE_LIMIT: u32 = 300;
const TAG_CONFIG: &[u8; 8] = b"CPNLCFG1";
const TAG_MARKET: &[u8; 8] = b"CPNLMKT1";
const TAG_LOAN: &[u8; 8] = b"CPNLOAN1";
const TAG_LENDER: &[u8; 8] = b"CPNLNDR1";
/// One Margin values coupons at 70% of market, so no coupon loan may be liquidated above that.
pub const LIQ_CEILING_BPS: u16 = 7000;
const INDEX_ONE: u128 = 1_000_000_000_000_000_000;
/// Income sales must clear at least 97% of the risk price.
const SALE_FLOOR_BPS: u128 = 9700;
/// Below this debt (USDC base units) a liquidation may repay everything.
const DUST_DEBT: u64 = 10_000_000;

pub mod ix {
    pub const INIT_CONFIG: u8 = 0;
    pub const ADD_MARKET: u8 = 1;
    pub const SET_PARAMS: u8 = 2;
    pub const DEPOSIT: u8 = 3;
    pub const WITHDRAW: u8 = 4;
    pub const OPEN_LOAN: u8 = 5;
    pub const ADD_COLLATERAL: u8 = 6;
    pub const WITHDRAW_COLLATERAL: u8 = 7;
    pub const BORROW: u8 = 8;
    pub const REPAY: u8 = 9;
    pub const HARVEST: u8 = 10;
    pub const SELL_INCOME: u8 = 11;
    pub const LIQUIDATE: u8 = 12;
    pub const POKE: u8 = 13;
    pub const CLOSE_LOAN: u8 = 14;
    pub const SET_ORACLE: u8 = 15;
}

// ---------- state ----------
struct Config {
    admin: Pubkey,
    usdc: Pubkey,
    shares: u64,
    debt_scaled: u128,
    index: u128,
    last: i64,
    base_bps: u16,
    slope_bps: u16,
    jump_bps: u16,
    kink_bps: u16,
    paused: bool,
    auth_bump: u8,
    bad_debt: u64,
    interest: u64,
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
    Ok(Config {
        admin: rd_pk(&d, 8),
        usdc: rd_pk(&d, 40),
        shares: rd_u64(&d, 72),
        debt_scaled: rd_u128(&d, 80),
        index: rd_u128(&d, 96),
        last: rd_i64(&d, 112),
        base_bps: rd_u16(&d, 120),
        slope_bps: rd_u16(&d, 122),
        jump_bps: rd_u16(&d, 124),
        kink_bps: rd_u16(&d, 126),
        paused: d[128] == 1,
        auth_bump: d[129],
        bad_debt: rd_u64(&d, 130),
        interest: rd_u64(&d, 138),
    })
}
fn save_config(a: &AccountInfo, c: &Config) -> ProgramResult {
    let mut d = a.try_borrow_mut_data()?;
    d[..8].copy_from_slice(TAG_CONFIG);
    d[8..40].copy_from_slice(c.admin.as_ref());
    d[40..72].copy_from_slice(c.usdc.as_ref());
    wr_u64(&mut d, 72, c.shares);
    wr_u128(&mut d, 80, c.debt_scaled);
    wr_u128(&mut d, 96, c.index);
    wr_i64(&mut d, 112, c.last);
    wr_u16(&mut d, 120, c.base_bps);
    wr_u16(&mut d, 122, c.slope_bps);
    wr_u16(&mut d, 124, c.jump_bps);
    wr_u16(&mut d, 126, c.kink_bps);
    d[128] = c.paused as u8;
    d[129] = c.auth_bump;
    wr_u64(&mut d, 130, c.bad_debt);
    wr_u64(&mut d, 138, c.interest);
    Ok(())
}
impl Config {
    fn total_debt(&self) -> Result<u64, ProgramError> {
        to64(div(mul(self.debt_scaled, self.index)?, INDEX_ONE)?)
    }
    /// borrow APR in bps at utilization `u_bps`: base + slope * u, plus jump above the kink
    fn rate_bps(&self, u_bps: u128) -> u128 {
        let k = self.kink_bps as u128;
        let mut r = self.base_bps as u128 + self.slope_bps as u128 * u_bps.min(k) / 10_000;
        if u_bps > k {
            r += self.jump_bps as u128 * (u_bps - k) / 10_000;
        }
        r
    }
    /// accrues interest into the borrow index up to `now`; `cash` is the pool's USDC balance
    fn accrue(&mut self, now: i64, cash: u64) -> ProgramResult {
        let dt = now.saturating_sub(self.last);
        if dt <= 0 {
            return Ok(());
        }
        let debt = self.total_debt()? as u128;
        if debt > 0 {
            let u = div(mul(debt, 10_000)?, debt + cash as u128)?;
            let r = self.rate_bps(u);
            let grow = div(mul(mul(self.index, r)?, dt as u128)?, 10_000 * YEAR as u128)?;
            let before = debt;
            self.index = self.index.checked_add(grow).ok_or_else(|| ProgramError::from(E::Math))?;
            let after = self.total_debt()? as u128;
            self.interest = self.interest.saturating_add(after.saturating_sub(before) as u64);
        }
        self.last = now;
        Ok(())
    }
    fn nav(&self, cash: u64) -> Result<u64, ProgramError> {
        cash.checked_add(self.total_debt()?).ok_or_else(|| E::Math.into())
    }
}

struct Market {
    vmarket: Pubkey,
    x: Pubkey,
    p: Pubkey,
    d: Pubkey,
    d_pool: Pubkey,
    p_pool: Pubkey,
    ltv: u16,
    liq: u16,
    bonus: u16,
    ema_d: u64,
    ema_p: u64,
    ema_ts: i64,
    collateral: u64,
    income: u64,
}
fn load_market(a: &AccountInfo, pid: &Pubkey) -> Result<Market, ProgramError> {
    if a.owner != pid {
        return Err(E::BadAccount.into());
    }
    let d = a.try_borrow_data()?;
    if d.len() < MARKET_LEN || &d[..8] != TAG_MARKET {
        return Err(E::BadAccount.into());
    }
    let m = Market {
        vmarket: rd_pk(&d, 8),
        x: rd_pk(&d, 40),
        p: rd_pk(&d, 72),
        d: rd_pk(&d, 104),
        d_pool: rd_pk(&d, 136),
        p_pool: rd_pk(&d, 168),
        ltv: rd_u16(&d, 200),
        liq: rd_u16(&d, 202),
        bonus: rd_u16(&d, 204),
        ema_d: rd_u64(&d, 206),
        ema_p: rd_u64(&d, 214),
        ema_ts: rd_i64(&d, 222),
        collateral: rd_u64(&d, 230),
        income: rd_u64(&d, 238),
    };
    let (k, _) = Pubkey::find_program_address(&[b"lmarket", m.d.as_ref()], pid);
    if a.key != &k {
        return Err(E::BadAccount.into());
    }
    Ok(m)
}
fn save_market(a: &AccountInfo, m: &Market) -> ProgramResult {
    let mut d = a.try_borrow_mut_data()?;
    d[..8].copy_from_slice(TAG_MARKET);
    d[8..40].copy_from_slice(m.vmarket.as_ref());
    d[40..72].copy_from_slice(m.x.as_ref());
    d[72..104].copy_from_slice(m.p.as_ref());
    d[104..136].copy_from_slice(m.d.as_ref());
    d[136..168].copy_from_slice(m.d_pool.as_ref());
    d[168..200].copy_from_slice(m.p_pool.as_ref());
    wr_u16(&mut d, 200, m.ltv);
    wr_u16(&mut d, 202, m.liq);
    wr_u16(&mut d, 204, m.bonus);
    wr_u64(&mut d, 206, m.ema_d);
    wr_u64(&mut d, 214, m.ema_p);
    wr_i64(&mut d, 222, m.ema_ts);
    wr_u64(&mut d, 230, m.collateral);
    wr_u64(&mut d, 238, m.income);
    Ok(())
}
impl Market {
    /// moves the coupon risk price toward the pool price, never above the Pyth cap (call once per
    /// instruction); the pool price is clamped to the cap first so it cannot drag the step either
    fn step_d(&mut self, spot: u64, now: i64, x: u64, cap_bps: u16) {
        self.ema_d = bound_d(step_price(bound_d(self.ema_d, x, cap_bps), bound_d(spot, x, cap_bps), now - self.ema_ts), x, cap_bps);
        self.ema_ts = now;
    }
    fn step_p(&mut self, spot: u64, now: i64, x: u64, cap_bps: u16) {
        self.ema_p = bound_p(step_price(bound_p(self.ema_p, x, cap_bps), bound_p(spot, x, cap_bps), now - self.ema_ts), x, cap_bps);
    }
}

struct Loan {
    owner: Pubkey,
    market: Pubkey,
    collateral: u64,
    debt_scaled: u128,
    borrowed: u64,
    repaid_income: u64,
    harvested_x: u64,
    opened: i64,
    esc_bump: u8,
}
fn load_loan(a: &AccountInfo, pid: &Pubkey) -> Result<Loan, ProgramError> {
    if a.owner != pid {
        return Err(E::BadAccount.into());
    }
    let d = a.try_borrow_data()?;
    if d.len() < LOAN_LEN || &d[..8] != TAG_LOAN {
        return Err(E::BadAccount.into());
    }
    let l = Loan {
        owner: rd_pk(&d, 8),
        market: rd_pk(&d, 40),
        collateral: rd_u64(&d, 72),
        debt_scaled: rd_u128(&d, 80),
        borrowed: rd_u64(&d, 96),
        repaid_income: rd_u64(&d, 104),
        harvested_x: rd_u64(&d, 112),
        opened: rd_i64(&d, 120),
        esc_bump: d[128],
    };
    let (k, _) = Pubkey::find_program_address(&[b"loan", l.market.as_ref(), l.owner.as_ref()], pid);
    if a.key != &k {
        return Err(E::BadAccount.into());
    }
    Ok(l)
}
fn save_loan(a: &AccountInfo, l: &Loan) -> ProgramResult {
    let mut d = a.try_borrow_mut_data()?;
    d[..8].copy_from_slice(TAG_LOAN);
    d[8..40].copy_from_slice(l.owner.as_ref());
    d[40..72].copy_from_slice(l.market.as_ref());
    wr_u64(&mut d, 72, l.collateral);
    wr_u128(&mut d, 80, l.debt_scaled);
    wr_u64(&mut d, 96, l.borrowed);
    wr_u64(&mut d, 104, l.repaid_income);
    wr_u64(&mut d, 112, l.harvested_x);
    wr_i64(&mut d, 120, l.opened);
    d[128] = l.esc_bump;
    Ok(())
}
impl Loan {
    fn debt(&self, c: &Config) -> Result<u64, ProgramError> {
        // round up so a loan is never shown as repaid while dust is owed
        let n = mul(self.debt_scaled, c.index)?;
        to64(div(n.checked_add(INDEX_ONE - 1).ok_or_else(|| ProgramError::from(E::Math))?, INDEX_ONE)?)
    }
}

/// Pyth anchor of one market.
struct Oracle {
    feed: [u8; 32],
    cap_bps: u16,
    max_age: u32,
    max_conf_bps: u16,
    depth_bps: u16,
}
fn oracle_key(pid: &Pubkey, lmarket: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"oracle", lmarket.as_ref()], pid)
}
fn load_oracle(a: &AccountInfo, lmarket: &Pubkey, pid: &Pubkey) -> Result<Oracle, ProgramError> {
    if a.owner != pid || a.key != &oracle_key(pid, lmarket).0 {
        return Err(PE::NoOracle.into());
    }
    let d = a.try_borrow_data()?;
    if d.len() < ORACLE_LEN || &d[..8] != TAG_ORACLE {
        return Err(PE::NoOracle.into());
    }
    Ok(Oracle {
        feed: d[8..40].try_into().unwrap(),
        cap_bps: rd_u16(&d, 40),
        max_age: u32::from_le_bytes(d[42..46].try_into().unwrap()),
        max_conf_bps: rd_u16(&d, 46),
        depth_bps: rd_u16(&d, 48),
    })
}
/// The market's oracle and the xStock's Pyth price (micro USD) right now.
fn pyth_x(pid: &Pubkey, lmarket: &AccountInfo, oracle: &AccountInfo, pyth: &AccountInfo, now: i64) -> Result<(Oracle, u64), ProgramError> {
    let o = load_oracle(oracle, lmarket.key, pid)?;
    let (x, _) = read_pyth(pyth, &o.feed, now, o.max_age, o.max_conf_bps)?;
    Ok((o, x))
}

// ---------- shared account head ----------
/// Most instructions start with: [0 actor s w, 1 config w, 2 pool_usdc w, 3 usdc mint, 4 auth, 5 token, 6 system]
struct Head<'a, 'b> {
    actor: &'b AccountInfo<'a>,
    config: &'b AccountInfo<'a>,
    pool_usdc: &'b AccountInfo<'a>,
    usdc: &'b AccountInfo<'a>,
    auth: &'b AccountInfo<'a>,
    cfg: Config,
    cash: u64,
    now: i64,
}
fn head<'a, 'b>(pid: &Pubkey, a: &'b [AccountInfo<'a>]) -> Result<Head<'a, 'b>, ProgramError> {
    if a.len() < 7 {
        return Err(ProgramError::NotEnoughAccountKeys);
    }
    signer(&a[0])?;
    let mut cfg = load_config(&a[1], pid)?;
    expect_key(&a[3], &cfg.usdc)?;
    let (ak, _) = Pubkey::find_program_address(&[b"auth"], pid);
    expect_key(&a[4], &ak)?;
    expect_key(&a[5], &TOKEN_2022)?;
    expect_key(&a[6], &system_program::ID)?;
    let cash = check_ta(&a[2], &cfg.usdc, &ak)?;
    expect_key(&a[2], &ata(&ak, &cfg.usdc))?;
    let now = Clock::get()?.unix_timestamp;
    cfg.accrue(now, cash)?;
    Ok(Head { actor: &a[0], config: &a[1], pool_usdc: &a[2], usdc: &a[3], auth: &a[4], cfg, cash, now })
}

pub fn process(pid: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (&tag, rest) = data.split_first().ok_or(E::BadData)?;
    match tag {
        ix::INIT_CONFIG => init_config(pid, accounts, rest),
        ix::ADD_MARKET => add_market(pid, accounts, rest),
        ix::SET_PARAMS => set_params(pid, accounts, rest),
        ix::DEPOSIT => deposit(pid, accounts, arg_u64(rest, 0)?),
        ix::WITHDRAW => withdraw(pid, accounts, arg_u64(rest, 0)?),
        ix::OPEN_LOAN => open_loan(pid, accounts),
        ix::ADD_COLLATERAL => add_collateral(pid, accounts, arg_u64(rest, 0)?),
        ix::WITHDRAW_COLLATERAL => withdraw_collateral(pid, accounts, arg_u64(rest, 0)?),
        ix::BORROW => borrow(pid, accounts, arg_u64(rest, 0)?),
        ix::REPAY => repay(pid, accounts, arg_u64(rest, 0)?),
        ix::HARVEST => harvest(pid, accounts),
        ix::SELL_INCOME => sell_income(pid, accounts, *rest.first().ok_or(E::BadData)?),
        ix::LIQUIDATE => liquidate(pid, accounts, arg_u64(rest, 0)?),
        ix::POKE => poke(pid, accounts),
        ix::CLOSE_LOAN => close_loan(pid, accounts),
        ix::SET_ORACLE => set_oracle(pid, accounts, rest),
        _ => Err(E::BadData.into()),
    }
}

fn rate_args(rest: &[u8]) -> Result<(u16, u16, u16, u16), ProgramError> {
    if rest.len() < 8 {
        return Err(E::BadData.into());
    }
    let (b, s, j, k) = (rd_u16(rest, 0), rd_u16(rest, 2), rd_u16(rest, 4), rd_u16(rest, 6));
    if b > 5000 || s > 10_000 || j > 50_000 || k == 0 || k > 9_500 {
        return Err(PE::BadParams.into());
    }
    Ok((b, s, j, k))
}
fn risk_args(rest: &[u8], o: usize) -> Result<(u16, u16, u16), ProgramError> {
    if rest.len() < o + 6 {
        return Err(E::BadData.into());
    }
    let (ltv, liq, bonus) = (rd_u16(rest, o), rd_u16(rest, o + 2), rd_u16(rest, o + 4));
    // the borrow limit sits below the liquidation threshold, which never exceeds the 70% haircut
    if ltv == 0 || ltv >= liq || liq > LIQ_CEILING_BPS || bonus == 0 || bonus > 1500 {
        return Err(PE::BadParams.into());
    }
    Ok((ltv, liq, bonus))
}

/// 0 init_config(base u16, slope u16, jump u16, kink u16): [admin s w, config w, usdc, auth, pool_usdc, system]
fn init_config(pid: &Pubkey, a: &[AccountInfo], rest: &[u8]) -> ProgramResult {
    let [admin, config, usdc, auth, pool_usdc, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    let (b, s, j, k) = rate_args(rest)?;
    let mi = read_mint(usdc)?;
    if mi.decimals != USDC_DECIMALS {
        return Err(E::BadAccount.into());
    }
    let (ck, cb) = Pubkey::find_program_address(&[b"config"], pid);
    expect_key(config, &ck)?;
    let (ak, ab) = Pubkey::find_program_address(&[b"auth"], pid);
    expect_key(auth, &ak)?;
    check_ta(pool_usdc, usdc.key, &ak)?;
    expect_key(pool_usdc, &ata(&ak, usdc.key))?;
    create_pda(admin, config, sys, pid, &[b"config", &[cb]], CONFIG_LEN)?;
    let c = Config {
        admin: *admin.key,
        usdc: *usdc.key,
        shares: 0,
        debt_scaled: 0,
        index: INDEX_ONE,
        last: Clock::get()?.unix_timestamp,
        base_bps: b,
        slope_bps: s,
        jump_bps: j,
        kink_bps: k,
        paused: false,
        auth_bump: ab,
        bad_debt: 0,
        interest: 0,
    };
    save_config(config, &c)?;
    msg!("event:lend_init admin={} usdc={}", admin.key, usdc.key);
    Ok(())
}

/// 1 add_market(ltv u16, liq u16, bonus u16): [admin s w, config, lmarket w, vault_market, d_mint, d_pool,
///  d_pool_d, d_pool_usdc, p_pool, p_pool_p, p_pool_usdc, system]
fn add_market(pid: &Pubkey, a: &[AccountInfo], rest: &[u8]) -> ProgramResult {
    let [admin, config, lmarket, vmarket, dm, dpool, dres, dusdc, ppool, pres, pusdc, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    let cfg = load_config(config, pid)?;
    if admin.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    let (ltv, liq, bonus) = risk_args(rest, 0)?;
    let vm = load_vault_market(vmarket)?;
    expect_key(dm, &vm.d)?;
    check_pool(dpool, &vm.d, vmarket.key)?;
    check_pool(ppool, &vm.p, vmarket.key)?;
    let pd = spot_price(dres, dusdc, &vm.d, &cfg.usdc, dpool.key)?;
    let pp = spot_price(pres, pusdc, &vm.p, &cfg.usdc, ppool.key)?;
    let (k, b) = Pubkey::find_program_address(&[b"lmarket", vm.d.as_ref()], pid);
    expect_key(lmarket, &k)?;
    create_pda(admin, lmarket, sys, pid, &[b"lmarket", vm.d.as_ref(), &[b]], MARKET_LEN)?;
    let m = Market {
        vmarket: *vmarket.key,
        x: vm.x,
        p: vm.p,
        d: vm.d,
        d_pool: *dpool.key,
        p_pool: *ppool.key,
        ltv,
        liq,
        bonus,
        ema_d: pd,
        ema_p: pp,
        ema_ts: Clock::get()?.unix_timestamp,
        collateral: 0,
        income: 0,
    };
    save_market(lmarket, &m)?;
    lmarket.try_borrow_mut_data()?[246] = b;
    msg!("event:lend_market d={} ltv={} liq={} bonus={} px_d={} px_p={}", vm.d, ltv, liq, bonus, pd, pp);
    Ok(())
}

/// 2 set_params(base, slope, jump, kink, paused u8, [ltv, liq, bonus]): [admin s, config w, pool_usdc, (lmarket w)]
fn set_params(pid: &Pubkey, a: &[AccountInfo], rest: &[u8]) -> ProgramResult {
    let [admin, config, pool_usdc, more @ ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    let mut cfg = load_config(config, pid)?;
    if admin.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    let (ak, _) = Pubkey::find_program_address(&[b"auth"], pid);
    let cash = check_ta(pool_usdc, &cfg.usdc, &ak)?;
    cfg.accrue(Clock::get()?.unix_timestamp, cash)?; // old rate up to now
    let (b, s, j, k) = rate_args(rest)?;
    cfg.base_bps = b;
    cfg.slope_bps = s;
    cfg.jump_bps = j;
    cfg.kink_bps = k;
    cfg.paused = *rest.get(8).ok_or(E::BadData)? == 1;
    save_config(config, &cfg)?;
    if let Some(lm) = more.first() {
        let mut m = load_market(lm, pid)?;
        let (ltv, liq, bonus) = risk_args(rest, 9)?;
        m.ltv = ltv;
        m.liq = liq;
        m.bonus = bonus;
        save_market(lm, &m)?;
        msg!("event:lend_risk d={} ltv={} liq={} bonus={}", m.d, ltv, liq, bonus);
    }
    msg!("event:lend_rate base={} slope={} jump={} kink={} paused={}", b, s, j, k, cfg.paused);
    Ok(())
}

fn lender_key(pid: &Pubkey, owner: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"lender", owner.as_ref()], pid)
}

/// 3 deposit(usdc): head + [7 lender w, 8 lender_usdc w]
fn deposit(pid: &Pubkey, a: &[AccountInfo], amount: u64) -> ProgramResult {
    let mut h = head(pid, a)?;
    let [lender, lusdc, ..] = &a[7..] else { return Err(ProgramError::NotEnoughAccountKeys) };
    if amount == 0 {
        return Err(E::ZeroAmount.into());
    }
    let (lk, lb) = lender_key(pid, h.actor.key);
    expect_key(lender, &lk)?;
    if is_uninit(lender) {
        create_pda(h.actor, lender, &a[6], pid, &[b"lender", h.actor.key.as_ref(), &[lb]], LENDER_LEN)?;
        let mut d = lender.try_borrow_mut_data()?;
        d[..8].copy_from_slice(TAG_LENDER);
        d[8..40].copy_from_slice(h.actor.key.as_ref());
    } else if lender.owner != pid || &lender.try_borrow_data()?[..8] != TAG_LENDER {
        return Err(E::BadAccount.into());
    }
    if check_ta(lusdc, &h.cfg.usdc, h.actor.key)? < amount {
        return Err(E::Insufficient.into());
    }
    let nav = h.cfg.nav(h.cash)?;
    let minted = if h.cfg.shares == 0 || nav == 0 { amount } else { to64(div(mul(amount as u128, h.cfg.shares as u128)?, nav as u128)?)? };
    if minted == 0 {
        return Err(E::ZeroAmount.into());
    }
    user_transfer(lusdc, h.usdc, h.pool_usdc, h.actor, amount, USDC_DECIMALS, &[])?;
    h.cfg.shares = h.cfg.shares.checked_add(minted).ok_or_else(|| ProgramError::from(E::Math))?;
    save_config(h.config, &h.cfg)?;
    let mut d = lender.try_borrow_mut_data()?;
    let s = rd_u64(&d, 40).checked_add(minted).ok_or_else(|| ProgramError::from(E::Math))?;
    wr_u64(&mut d, 40, s);
    let dep = rd_u64(&d, 48).saturating_add(amount);
    wr_u64(&mut d, 48, dep);
    msg!("event:lend_deposit lender={} usdc={} shares={} nav={}", h.actor.key, amount, minted, nav + amount);
    Ok(())
}

/// 4 withdraw(shares): head + [7 lender w, 8 lender_usdc w]. Pays out at NAV, from cash only.
fn withdraw(pid: &Pubkey, a: &[AccountInfo], shares: u64) -> ProgramResult {
    let mut h = head(pid, a)?;
    let [lender, lusdc, ..] = &a[7..] else { return Err(ProgramError::NotEnoughAccountKeys) };
    let (lk, _) = lender_key(pid, h.actor.key);
    expect_key(lender, &lk)?;
    if lender.owner != pid {
        return Err(E::BadAccount.into());
    }
    let held = rd_u64(&lender.try_borrow_data()?, 40);
    if shares == 0 || shares > held {
        return Err(E::Insufficient.into());
    }
    check_ta(lusdc, &h.cfg.usdc, h.actor.key)?;
    let nav = h.cfg.nav(h.cash)?;
    let out = to64(div(mul(shares as u128, nav as u128)?, h.cfg.shares as u128)?)?;
    if out > h.cash {
        return Err(PE::PoolCash.into());
    }
    pda_transfer(h.pool_usdc, h.usdc, lusdc, h.auth, out, USDC_DECIMALS, &[], &[b"auth", &[h.cfg.auth_bump]])?;
    h.cfg.shares -= shares;
    save_config(h.config, &h.cfg)?;
    let mut d = lender.try_borrow_mut_data()?;
    wr_u64(&mut d, 40, held - shares);
    let basis = rd_u64(&d, 48);
    let cut = (basis as u128 * shares as u128 / held as u128) as u64;
    wr_u64(&mut d, 48, basis - cut);
    msg!("event:lend_withdraw lender={} shares={} usdc={}", h.actor.key, shares, out);
    Ok(())
}

/// 5 open_loan: [owner s w, config, lmarket, loan w, escrow, system]
fn open_loan(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [owner, config, lmarket, loan, esc, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(owner)?;
    load_config(config, pid)?;
    load_market(lmarket, pid)?;
    let (lk, lb) = Pubkey::find_program_address(&[b"loan", lmarket.key.as_ref(), owner.key.as_ref()], pid);
    expect_key(loan, &lk)?;
    let (ek, eb) = Pubkey::find_program_address(&[b"esc", lk.as_ref()], pid);
    expect_key(esc, &ek)?;
    create_pda(owner, loan, sys, pid, &[b"loan", lmarket.key.as_ref(), owner.key.as_ref(), &[lb]], LOAN_LEN)?;
    let l = Loan { owner: *owner.key, market: *lmarket.key, collateral: 0, debt_scaled: 0, borrowed: 0, repaid_income: 0, harvested_x: 0, opened: Clock::get()?.unix_timestamp, esc_bump: eb };
    save_loan(loan, &l)?;
    loan.try_borrow_mut_data()?[129] = lb;
    msg!("event:loan_open owner={} market={} escrow={}", owner.key, lmarket.key, ek);
    Ok(())
}

fn loan_ctx(pid: &Pubkey, lmarket: &AccountInfo, loan: &AccountInfo, esc: &AccountInfo) -> Result<(Market, Loan), ProgramError> {
    let m = load_market(lmarket, pid)?;
    let l = load_loan(loan, pid)?;
    expect_key(lmarket, &l.market)?;
    let ek = Pubkey::create_program_address(&[b"esc", loan.key.as_ref(), &[l.esc_bump]], pid).map_err(|_| E::BadAccount)?;
    expect_key(esc, &ek)?;
    Ok((m, l))
}

/// 6 add_collateral(d): head + [7 lmarket w, 8 loan w, 9 escrow, 10 owner_d w, 11 esc_d w, 12 d_mint, 13.. hook]
fn add_collateral(pid: &Pubkey, a: &[AccountInfo], amount: u64) -> ProgramResult {
    let h = head(pid, a)?;
    let [lmarket, loan, esc, od, ed, dm, hook @ ..] = &a[7..] else { return Err(ProgramError::NotEnoughAccountKeys) };
    let (mut m, mut l) = loan_ctx(pid, lmarket, loan, esc)?;
    if h.actor.key != &l.owner {
        return Err(E::Unauthorized.into());
    }
    if amount == 0 {
        return Err(E::ZeroAmount.into());
    }
    expect_key(dm, &m.d)?;
    if check_ta(od, &m.d, &l.owner)? < amount {
        return Err(E::Insufficient.into());
    }
    check_ta(ed, &m.d, esc.key)?;
    user_transfer(od, dm, ed, h.actor, amount, X_DECIMALS, hook)?;
    l.collateral = l.collateral.checked_add(amount).ok_or_else(|| ProgramError::from(E::Math))?;
    m.collateral = m.collateral.checked_add(amount).ok_or_else(|| ProgramError::from(E::Math))?;
    save_loan(loan, &l)?;
    save_market(lmarket, &m)?;
    save_config(h.config, &h.cfg)?;
    msg!("event:loan_collateral owner={} d={} add={} total={}", l.owner, m.d, amount, l.collateral);
    Ok(())
}

/// 7 withdraw_collateral(d): head + [7 lmarket w, 8 loan w, 9 escrow, 10 owner_d w, 11 esc_d w, 12 d_mint,
///  13 d_pool_d, 14 d_pool_usdc, 15 oracle, 16 pyth, 17.. hook]
fn withdraw_collateral(pid: &Pubkey, a: &[AccountInfo], amount: u64) -> ProgramResult {
    let h = head(pid, a)?;
    let [lmarket, loan, esc, od, ed, dm, dres, dusdc, oracle, pyth, hook @ ..] = &a[7..] else { return Err(ProgramError::NotEnoughAccountKeys) };
    let (mut m, mut l) = loan_ctx(pid, lmarket, loan, esc)?;
    if h.actor.key != &l.owner {
        return Err(E::Unauthorized.into());
    }
    if amount == 0 || amount > l.collateral {
        return Err(E::Insufficient.into());
    }
    expect_key(dm, &m.d)?;
    check_ta(od, &m.d, &l.owner)?;
    check_ta(ed, &m.d, esc.key)?;
    let (rt, ru) = pool_reserves(dres, dusdc, &m.d, &h.cfg.usdc, &m.d_pool)?;
    let spot = px_of(rt, ru)?;
    let debt = l.debt(&h.cfg)?;
    let left = l.collateral - amount;
    if debt > 0 {
        let (o, x) = pyth_x(pid, lmarket, oracle, pyth, h.now)?;
        m.step_d(spot, h.now, x, o.cap_bps);
        let px = bound_d(spot.min(m.ema_d), x, o.cap_bps).min(depth_px(ru, o.depth_bps, m.collateral)?);
        let limit = mul(value_of(left, px)? as u128, m.ltv as u128)?;
        if mul(debt as u128, 10_000)? > limit {
            return Err(PE::Unhealthy.into());
        }
    }
    pda_transfer(ed, dm, od, esc, amount, X_DECIMALS, hook, &[b"esc", loan.key.as_ref(), &[l.esc_bump]])?;
    l.collateral = left;
    m.collateral -= amount;
    save_loan(loan, &l)?;
    save_market(lmarket, &m)?;
    save_config(h.config, &h.cfg)?;
    msg!("event:loan_withdraw owner={} d={} out={} left={}", l.owner, m.d, amount, left);
    Ok(())
}

/// 8 borrow(usdc): head + [7 lmarket w, 8 loan w, 9 owner_usdc w, 10 d_pool_d, 11 d_pool_usdc, 12 oracle, 13 pyth]
fn borrow(pid: &Pubkey, a: &[AccountInfo], amount: u64) -> ProgramResult {
    let mut h = head(pid, a)?;
    let [lmarket, loan, ou, dres, dusdc, oracle, pyth, ..] = &a[7..] else { return Err(ProgramError::NotEnoughAccountKeys) };
    let mut m = load_market(lmarket, pid)?;
    let mut l = load_loan(loan, pid)?;
    expect_key(lmarket, &l.market)?;
    if h.actor.key != &l.owner {
        return Err(E::Unauthorized.into());
    }
    if h.cfg.paused {
        return Err(PE::Paused.into());
    }
    if amount == 0 {
        return Err(E::ZeroAmount.into());
    }
    if amount > h.cash {
        return Err(PE::PoolCash.into());
    }
    check_ta(ou, &h.cfg.usdc, &l.owner)?;
    let (rt, ru) = pool_reserves(dres, dusdc, &m.d, &h.cfg.usdc, &m.d_pool)?;
    let spot = px_of(rt, ru)?;
    let (o, x) = pyth_x(pid, lmarket, oracle, pyth, h.now)?;
    m.step_d(spot, h.now, x, o.cap_bps);
    let base = bound_d(spot.min(m.ema_d), x, o.cap_bps);
    let depth = depth_px(ru, o.depth_bps, m.collateral)?;
    let px = base.min(depth);
    let debt_after = l.debt(&h.cfg)?.checked_add(amount).ok_or_else(|| ProgramError::from(E::Math))?;
    let limit = mul(value_of(l.collateral, px)? as u128, m.ltv as u128)?;
    if mul(debt_after as u128, 10_000)? > limit {
        // say which limit bit: the loan's own value, or the market's share of pool depth
        return Err(if depth < base { PE::DepthCap.into() } else { PE::Unhealthy.into() });
    }
    // scaled debt rounds up against the borrower
    let n = mul(amount as u128, INDEX_ONE)?;
    let scaled = div(n.checked_add(h.cfg.index - 1).ok_or_else(|| ProgramError::from(E::Math))?, h.cfg.index)?;
    l.debt_scaled = l.debt_scaled.checked_add(scaled).ok_or_else(|| ProgramError::from(E::Math))?;
    l.borrowed = l.borrowed.saturating_add(amount);
    h.cfg.debt_scaled = h.cfg.debt_scaled.checked_add(scaled).ok_or_else(|| ProgramError::from(E::Math))?;
    pda_transfer(h.pool_usdc, h.usdc, ou, h.auth, amount, USDC_DECIMALS, &[], &[b"auth", &[h.cfg.auth_bump]])?;
    save_loan(loan, &l)?;
    save_market(lmarket, &m)?;
    save_config(h.config, &h.cfg)?;
    msg!("event:loan_borrow owner={} d={} usdc={} debt={} px={}", l.owner, m.d, amount, debt_after, px);
    Ok(())
}

/// Reduces a loan's debt by up to `amount`; returns what was applied.
fn apply_repay(cfg: &mut Config, l: &mut Loan, amount: u64) -> Result<u64, ProgramError> {
    let debt = l.debt(cfg)?;
    let pay = amount.min(debt);
    if pay == 0 {
        return Ok(0);
    }
    let cut = if pay == debt { l.debt_scaled } else { div(mul(pay as u128, INDEX_ONE)?, cfg.index)?.min(l.debt_scaled) };
    l.debt_scaled -= cut;
    cfg.debt_scaled = cfg.debt_scaled.saturating_sub(cut);
    Ok(pay)
}

/// 9 repay(usdc): head + [7 loan w, 8 payer_usdc w]. Anyone may repay any loan; u64::MAX repays all.
fn repay(pid: &Pubkey, a: &[AccountInfo], amount: u64) -> ProgramResult {
    let mut h = head(pid, a)?;
    let [loan, pu, ..] = &a[7..] else { return Err(ProgramError::NotEnoughAccountKeys) };
    let mut l = load_loan(loan, pid)?;
    let have = check_ta(pu, &h.cfg.usdc, h.actor.key)?;
    let pay = apply_repay(&mut h.cfg, &mut l, amount)?;
    if pay == 0 {
        return Err(PE::Nothing.into());
    }
    if have < pay {
        return Err(E::Insufficient.into());
    }
    user_transfer(pu, h.usdc, h.pool_usdc, h.actor, pay, USDC_DECIMALS, &[])?;
    let left = l.debt(&h.cfg)?;
    save_loan(loan, &l)?;
    save_config(h.config, &h.cfg)?;
    msg!("event:loan_repay owner={} payer={} usdc={} debt={}", l.owner, h.actor.key, pay, left);
    Ok(())
}

/// 10 harvest: [0 keeper s, 1 config, 2 lmarket, 3 loan w, 4 escrow, 5 vault_program, 6 vault_config,
///  7 vault_market w, 8 vault_pos(esc_d) w, 9 x_mint, 10 p_mint w, 11 d_mint w, 12 esc_x w, 13 esc_p w,
///  14 esc_d w, 15 vault_x w, 16 vault_auth, 17 token, 18 system]
/// Claims the coupon income of the locked coupons into the escrow, then splits it into share and
/// coupon so `sell_income` can sell both halves through the pools. Permissionless.
fn harvest(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [keeper, config, lmarket, loan, esc, vprog, vconfig, vmarket, vpos, x, p, dm, ex, ep, ed, vx, vauth, tok, sys, ..] = a else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    signer(keeper)?;
    load_config(config, pid)?;
    let (m, mut l) = loan_ctx(pid, lmarket, loan, esc)?;
    expect_key(vprog, &VAULT_ID)?;
    expect_key(vmarket, &m.vmarket)?;
    expect_key(x, &m.x)?;
    expect_key(p, &m.p)?;
    expect_key(dm, &m.d)?;
    expect_key(tok, &TOKEN_2022)?;
    check_ta(ed, &m.d, esc.key)?;
    check_ta(ep, &m.p, esc.key)?;
    let before = check_ta(ex, &m.x, esc.key)?;
    let seeds: &[&[u8]] = &[b"esc", loan.key.as_ref(), &[l.esc_bump]];
    let claim = solana_program::instruction::Instruction {
        program_id: VAULT_ID,
        accounts: vec![
            solana_program::instruction::AccountMeta::new(*esc.key, true),
            solana_program::instruction::AccountMeta::new_readonly(*vconfig.key, false),
            solana_program::instruction::AccountMeta::new(*vmarket.key, false),
            solana_program::instruction::AccountMeta::new(*vpos.key, false),
            solana_program::instruction::AccountMeta::new_readonly(*x.key, false),
            solana_program::instruction::AccountMeta::new_readonly(*p.key, false),
            solana_program::instruction::AccountMeta::new_readonly(*dm.key, false),
            solana_program::instruction::AccountMeta::new(*ex.key, false),
            solana_program::instruction::AccountMeta::new_readonly(*ed.key, false),
            solana_program::instruction::AccountMeta::new(*vx.key, false),
            solana_program::instruction::AccountMeta::new_readonly(*vauth.key, false),
            solana_program::instruction::AccountMeta::new_readonly(*tok.key, false),
            solana_program::instruction::AccountMeta::new_readonly(*sys.key, false),
        ],
        data: vec![5],
    };
    let infos = [esc.clone(), vconfig.clone(), vmarket.clone(), vpos.clone(), x.clone(), p.clone(), dm.clone(), ex.clone(), ed.clone(), vx.clone(), vauth.clone(), tok.clone(), sys.clone(), vprog.clone()];
    invoke_signed(&claim, &infos, &[seeds])?;
    let after = check_ta(ex, &m.x, esc.key)?;
    let claimed = after - before;
    if after == 0 {
        return Err(PE::Nothing.into());
    }
    let vm = load_vault_market(vmarket)?;
    if Clock::get()?.unix_timestamp < vm.maturity {
        // split everything the escrow holds in xStock: p and d at the current multiplier
        let mut data = vec![3u8];
        data.extend_from_slice(&after.to_le_bytes());
        let split = solana_program::instruction::Instruction {
            program_id: VAULT_ID,
            accounts: vec![
                solana_program::instruction::AccountMeta::new(*esc.key, true),
                solana_program::instruction::AccountMeta::new_readonly(*vconfig.key, false),
                solana_program::instruction::AccountMeta::new(*vmarket.key, false),
                solana_program::instruction::AccountMeta::new(*vpos.key, false),
                solana_program::instruction::AccountMeta::new_readonly(*x.key, false),
                solana_program::instruction::AccountMeta::new(*p.key, false),
                solana_program::instruction::AccountMeta::new(*dm.key, false),
                solana_program::instruction::AccountMeta::new(*ex.key, false),
                solana_program::instruction::AccountMeta::new(*ep.key, false),
                solana_program::instruction::AccountMeta::new(*ed.key, false),
                solana_program::instruction::AccountMeta::new(*vx.key, false),
                solana_program::instruction::AccountMeta::new_readonly(*vauth.key, false),
                solana_program::instruction::AccountMeta::new_readonly(*tok.key, false),
                solana_program::instruction::AccountMeta::new_readonly(*sys.key, false),
            ],
            data,
        };
        let infos = [esc.clone(), vconfig.clone(), vmarket.clone(), vpos.clone(), x.clone(), p.clone(), dm.clone(), ex.clone(), ep.clone(), ed.clone(), vx.clone(), vauth.clone(), tok.clone(), sys.clone(), vprog.clone()];
        invoke_signed(&split, &infos, &[seeds])?;
    }
    l.harvested_x = l.harvested_x.saturating_add(claimed);
    save_loan(loan, &l)?;
    msg!("event:loan_harvest owner={} d={} claimed_x={} split_x={}", l.owner, m.d, claimed, after);
    Ok(())
}

/// 11 sell_income(side u8: 0 coupon, 1 share): head + [7 lmarket w, 8 loan w, 9 owner_usdc w,
///  10 oracle, 11 pyth, 12 market_program, 13.. coupon_market trade accounts with the escrow as user]
/// Sells the escrow's income (all shares, or coupons above the collateral) at no less than 97% of
/// the risk price, repays the debt with the USDC and sends any surplus to the borrower.
fn sell_income(pid: &Pubkey, a: &[AccountInfo], side: u8) -> ProgramResult {
    let mut h = head(pid, a)?;
    let [lmarket, loan, ou, oracle, pyth, mprog, slice @ ..] = &a[7..] else { return Err(ProgramError::NotEnoughAccountKeys) };
    let mut m = load_market(lmarket, pid)?;
    let mut l = load_loan(loan, pid)?;
    expect_key(lmarket, &l.market)?;
    check_ta(ou, &h.cfg.usdc, &l.owner)?;
    let esc = Pubkey::create_program_address(&[b"esc", loan.key.as_ref(), &[l.esc_bump]], pid).map_err(|_| E::BadAccount)?;
    let mint = if side == 0 { m.d } else { m.p };
    let (rt, ru) = check_trade_slice(slice, &esc, &mint, &h.cfg.usdc, &m.vmarket)?;
    let spot = to64(div(mul(ru as u128, 100_000_000)?, rt as u128)?)?;
    let held = check_ta(&slice[8], &mint, &esc)?;
    let amount = if side == 0 { held.saturating_sub(l.collateral) } else { held };
    if amount == 0 {
        return Err(PE::Nothing.into());
    }
    let (o, x) = pyth_x(pid, lmarket, oracle, pyth, h.now)?;
    let px = if side == 0 {
        m.step_d(spot, h.now, x, o.cap_bps);
        m.ema_d
    } else {
        m.step_p(spot, h.now, x, o.cap_bps);
        m.ema_p
    };
    let floor = to64(div(mul(value_of(amount, px)? as u128, SALE_FLOOR_BPS)?, 10_000)?)?.max(1);
    let seeds: &[&[u8]] = &[b"esc", loan.key.as_ref(), &[l.esc_bump]];
    let before = check_ta(&slice[9], &h.cfg.usdc, &esc)?;
    cpi_trade(mprog, slice, 2, amount, floor, seeds)?;
    let got = check_ta(&slice[9], &h.cfg.usdc, &esc)?;
    let proceeds = got - before;
    let pay = apply_repay(&mut h.cfg, &mut l, got)?;
    pda_transfer(&slice[9], h.usdc, h.pool_usdc, &slice[0], pay, USDC_DECIMALS, &[], seeds)?;
    pda_transfer(&slice[9], h.usdc, ou, &slice[0], got - pay, USDC_DECIMALS, &[], seeds)?;
    l.repaid_income = l.repaid_income.saturating_add(pay);
    m.income = m.income.saturating_add(pay);
    let left = l.debt(&h.cfg)?;
    save_loan(loan, &l)?;
    save_market(lmarket, &m)?;
    save_config(h.config, &h.cfg)?;
    msg!("event:loan_income owner={} d={} side={} sold={} usdc={} repaid={} surplus={} debt={}", l.owner, m.d, if side == 0 { "coupon" } else { "share" }, amount, proceeds, pay, got - pay, left);
    Ok(())
}

/// 12 liquidate(usdc): head + [7 lmarket w, 8 loan w, 9 escrow, 10 liq_usdc w, 11 liq_d w, 12 esc_d w,
///  13 d_mint, 14 d_pool_d, 15 d_pool_usdc, 16 oracle, 17 pyth, 18.. hook]
/// When the loan's health is below 1 at the risk price, the liquidator repays up to half the debt
/// (all of it for dust or underwater loans) and receives coupons worth the repayment plus the bonus.
fn liquidate(pid: &Pubkey, a: &[AccountInfo], amount: u64) -> ProgramResult {
    let mut h = head(pid, a)?;
    let [lmarket, loan, esc, lu, ld, ed, dm, dres, dusdc, oracle, pyth, hook @ ..] = &a[7..] else { return Err(ProgramError::NotEnoughAccountKeys) };
    let (mut m, mut l) = loan_ctx(pid, lmarket, loan, esc)?;
    expect_key(dm, &m.d)?;
    check_ta(ld, &m.d, h.actor.key)?;
    check_ta(ed, &m.d, esc.key)?;
    let spot = spot_price(dres, dusdc, &m.d, &h.cfg.usdc, &m.d_pool)?;
    let (o, x) = pyth_x(pid, lmarket, oracle, pyth, h.now)?;
    m.step_d(spot, h.now, x, o.cap_bps);
    let debt = l.debt(&h.cfg)?;
    let value = value_of(l.collateral, m.ema_d)?;
    if debt == 0 || mul(value as u128, m.liq as u128)? >= mul(debt as u128, 10_000)? {
        return Err(PE::Healthy.into());
    }
    let max = if value < debt || debt <= DUST_DEBT { debt } else { debt / 2 };
    let mut pay = amount.min(max);
    if pay == 0 {
        return Err(E::ZeroAmount.into());
    }
    let bonus = 10_000 + m.bonus as u128;
    let mut seize = to64(div(mul(units_for(pay, m.ema_d)? as u128, bonus)?, 10_000)?)?;
    if seize > l.collateral {
        seize = l.collateral;
        pay = to64(div(mul(value_of(seize, m.ema_d)? as u128, 10_000)?, bonus)?)?.min(pay);
    }
    if check_ta(lu, &h.cfg.usdc, h.actor.key)? < pay {
        return Err(E::Insufficient.into());
    }
    user_transfer(lu, h.usdc, h.pool_usdc, h.actor, pay, USDC_DECIMALS, &[])?;
    let applied = apply_repay(&mut h.cfg, &mut l, pay)?;
    pda_transfer(ed, dm, ld, esc, seize, X_DECIMALS, hook, &[b"esc", loan.key.as_ref(), &[l.esc_bump]])?;
    l.collateral -= seize;
    m.collateral -= seize;
    let mut written = 0;
    if l.collateral == 0 && l.debt_scaled > 0 {
        // nothing left to seize: the rest of the debt is a loss shared by lenders
        written = l.debt(&h.cfg)?;
        h.cfg.debt_scaled = h.cfg.debt_scaled.saturating_sub(l.debt_scaled);
        l.debt_scaled = 0;
        h.cfg.bad_debt = h.cfg.bad_debt.saturating_add(written);
    }
    let left = l.debt(&h.cfg)?;
    save_loan(loan, &l)?;
    save_market(lmarket, &m)?;
    save_config(h.config, &h.cfg)?;
    msg!("event:loan_liquidate owner={} liquidator={} d={} repaid={} seized={} px={} debt={} written_off={}", l.owner, h.actor.key, m.d, applied, seize, m.ema_d, left, written);
    Ok(())
}

/// 13 poke: [any s, lmarket w, d_pool_d, d_pool_usdc, p_pool_p, p_pool_usdc, config, oracle, pyth].
/// Moves both risk prices toward the pools, inside the Pyth bounds.
fn poke(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [who, lmarket, dres, dusdc, pres, pusdc, config, oracle, pyth, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(who)?;
    let cfg = load_config(config, pid)?;
    let mut m = load_market(lmarket, pid)?;
    let now = Clock::get()?.unix_timestamp;
    let sd = spot_price(dres, dusdc, &m.d, &cfg.usdc, &m.d_pool)?;
    let sp = spot_price(pres, pusdc, &m.p, &cfg.usdc, &m.p_pool)?;
    let (o, x) = pyth_x(pid, lmarket, oracle, pyth, now)?;
    m.step_p(sp, now, x, o.cap_bps);
    m.step_d(sd, now, x, o.cap_bps);
    save_market(lmarket, &m)?;
    msg!("event:lend_price d={} spot_d={} risk_d={} spot_p={} risk_p={} pyth_x={} cap_d={}", m.d, sd, m.ema_d, sp, m.ema_p, x, coupon_cap(x, o.cap_bps));
    Ok(())
}

/// 14 close_loan: head + [7 lmarket w, 8 loan w, 9 escrow, 10 d_mint, 11 owner_d w, 12 esc_d w, 13 x_mint,
///  14 owner_x w, 15 esc_x w, 16 p_mint, 17 owner_p w, 18 esc_p w, 19 owner_usdc w, 20 esc_usdc w,
///  21 esc_d_lp w, 22 esc_p_lp w, 23.. hook (esc_d to owner_d)]
/// With no debt left: returns every token the escrow holds to the owner, closes the escrow token
/// accounts and the loan, and refunds all rent.
fn close_loan(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let h = head(pid, a)?;
    let [lmarket, loan, esc, dm, od, ed, x, ox, ex, p, op, ep, ou, eu, edlp, eplp, hook @ ..] = &a[7..] else { return Err(ProgramError::NotEnoughAccountKeys) };
    let (mut m, l) = loan_ctx(pid, lmarket, loan, esc)?;
    if h.actor.key != &l.owner {
        return Err(E::Unauthorized.into());
    }
    if l.debt_scaled > 0 {
        return Err(PE::HasDebt.into());
    }
    expect_key(dm, &m.d)?;
    expect_key(x, &m.x)?;
    expect_key(p, &m.p)?;
    let seeds: &[&[u8]] = &[b"esc", loan.key.as_ref(), &[l.esc_bump]];
    let moves: [(&AccountInfo, &AccountInfo, &AccountInfo, u8, &[AccountInfo]); 4] =
        [(ed, od, dm, X_DECIMALS, hook), (ex, ox, x, X_DECIMALS, &[]), (ep, op, p, X_DECIMALS, &[]), (eu, ou, h.usdc, USDC_DECIMALS, &[])];
    for (src, dst, mint, dec, extra) in moves {
        let b = check_ta(src, mint.key, esc.key)?;
        check_ta(dst, mint.key, &l.owner)?;
        pda_transfer(src, mint, dst, esc, b, dec, extra, seeds)?;
        pda_close(src, h.actor, esc, seeds)?;
    }
    for lp in [edlp, eplp] {
        if lp.owner == &TOKEN_2022 && lp.lamports() > 0 && rd_pk(&lp.try_borrow_data()?, 32) == *esc.key && rd_u64(&lp.try_borrow_data()?, 64) == 0 {
            pda_close(lp, h.actor, esc, seeds)?;
        }
    }
    m.collateral = m.collateral.saturating_sub(l.collateral);
    save_market(lmarket, &m)?;
    save_config(h.config, &h.cfg)?;
    // close the loan account: lamports back to the owner
    let lam = loan.lamports();
    **h.actor.try_borrow_mut_lamports()? += lam;
    **loan.try_borrow_mut_lamports()? = 0;
    loan.try_borrow_mut_data()?.fill(0);
    msg!("event:loan_close owner={} d={} collateral_back={}", l.owner, m.d, l.collateral);
    Ok(())
}

/// 15 set_oracle(feed [32], cap_bps u16, max_age u32, max_conf_bps u16, depth_bps u16):
///  [admin s w, config, lmarket, oracle w, system]
/// Names the xStock's Pyth feed for a market and its bounds; creates the oracle account the first time.
fn set_oracle(pid: &Pubkey, a: &[AccountInfo], rest: &[u8]) -> ProgramResult {
    let [admin, config, lmarket, oracle, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    let cfg = load_config(config, pid)?;
    if admin.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    let m = load_market(lmarket, pid)?;
    expect_key(sys, &system_program::ID)?;
    if rest.len() < 42 {
        return Err(E::BadData.into());
    }
    let feed: [u8; 32] = rest[..32].try_into().unwrap();
    let cap = rd_u16(rest, 32);
    let max_age = u32::from_le_bytes(rest[34..38].try_into().unwrap());
    let conf = rd_u16(rest, 38);
    let depth = rd_u16(rest, 40);
    // a coupon is never worth half its stock; confidence at most 5%; depth at most 5x the reserve
    if feed == [0u8; 32] || cap == 0 || cap > 5000 || max_age < 5 || max_age > MAX_AGE_LIMIT || conf == 0 || conf > 500 || depth == 0 || depth > 50_000 {
        return Err(PE::BadParams.into());
    }
    let (k, b) = oracle_key(pid, lmarket.key);
    expect_key(oracle, &k)?;
    if oracle.owner != pid {
        create_pda(admin, oracle, sys, pid, &[b"oracle", lmarket.key.as_ref(), &[b]], ORACLE_LEN)?;
    }
    let mut d = oracle.try_borrow_mut_data()?;
    if d.len() < ORACLE_LEN {
        return Err(E::BadAccount.into());
    }
    d[..8].copy_from_slice(TAG_ORACLE);
    d[8..40].copy_from_slice(&feed);
    wr_u16(&mut d, 40, cap);
    d[42..46].copy_from_slice(&max_age.to_le_bytes());
    wr_u16(&mut d, 46, conf);
    wr_u16(&mut d, 48, depth);
    d[66] = b;
    msg!("event:lend_oracle d={} cap_bps={} max_age={} max_conf_bps={} depth_bps={}", m.d, cap, max_age, conf, depth);
    Ok(())
}
