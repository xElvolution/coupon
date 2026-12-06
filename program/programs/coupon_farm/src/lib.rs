//! coupon_farm: real yield farms for coupon_market LP tokens.
//!
//! LPs stake the LP token of a coupon_market pool and earn a pro rata share of USDC that the
//! protocol sweeps in from real revenue (perps trading and liquidation fees, prediction market
//! fees, floor premiums). Nothing is minted: every reward unit is USDC that was transferred into
//! the farm's reward vault by `sweep`, and the program can only pay out what the vault holds.
//!
//! Accounting is MasterChef style. Each farm keeps `acc` (USDC raw per unit of weight, scaled by
//! 1e12). A staker's claimable reward is `weight * acc / 1e12 - debt + pending`. Weight equals the
//! staked amount today; `boost_bps` and the farm's `boost_authority` are reserved so a future
//! governance token can raise a staker's weight without migrating any account.
//!
//! Accounts (PDAs of this program):
//!   config ["config"]               admin, USDC mint
//!   farm   ["farm", lp_mint]        one per coupon_market pool. Owns the stake vault (LP) and the
//!                                   reward vault (USDC), both its associated token accounts.
//!   stake  ["stake", farm, owner]   one per staker per farm
//!
//! Rewards stream. A sweep does not credit stakers at once: it (plus anything still streaming)
//! is released linearly over REWARD_PERIOD (7 days, Synthetix style `reward_rate` x time). Staking
//! just before a sweep and leaving right after earns only the seconds actually staked, so nobody
//! can sandwich a sweep. Seconds that pass with nothing staked are held as `undistributed` and
//! streamed again over a new period once someone stakes, so no swept USDC is ever stranded.

use coupon_common::*;
use solana_program::{
    account_info::AccountInfo, entrypoint::ProgramResult, msg, program::{invoke, invoke_signed}, program_error::ProgramError, pubkey::Pubkey,
    system_program, sysvar::Sysvar,
};

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub const ACC_SCALE: u128 = 1_000_000_000_000;
/// reward_rate is USDC raw per second scaled by RATE_SCALE
pub const RATE_SCALE: u128 = 1_000_000_000;
pub const REWARD_PERIOD: i64 = 7 * 86_400;
pub const CONFIG_LEN: usize = 8 + 32 + 32 + 1;
pub const FARM_LEN: usize = 320;
pub const STAKE_LEN: usize = 160;
const TAG_CONFIG: &[u8; 8] = b"CPNFCFG1";
const TAG_FARM: &[u8; 8] = b"CPNFARM1";
const TAG_STAKE: &[u8; 8] = b"CPNFSTK1";

pub mod ix {
    pub const INIT_CONFIG: u8 = 0;
    pub const INIT_FARM: u8 = 1;
    pub const STAKE: u8 = 2;
    pub const UNSTAKE: u8 = 3;
    pub const CLAIM: u8 = 4;
    pub const SWEEP: u8 = 5;
}

/// Where swept revenue came from (logged and counted per farm).
pub mod source {
    pub const PERPS_FEES: u8 = 1;
    pub const LIQUIDATION_FEES: u8 = 2;
    pub const PREDICT_FEES: u8 = 3;
    pub const FLOOR_PREMIUMS: u8 = 4;
    pub const MAX: u8 = 4;
}

// ---------- state ----------
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Farm {
    pub lp_mint: Pubkey,
    pub pool: Pubkey,
    pub stake_vault: Pubkey,
    pub reward_vault: Pubkey,
    pub total_staked: u64,
    pub total_weight: u64,
    pub acc: u128,
    pub undistributed: u64,
    pub total_swept: u64,
    pub total_claimed: u64,
    pub last_sweep_ts: i64,
    pub sweeps: u64,
    pub created_ts: i64,
    pub by_source: [u64; 4],
    pub boost_authority: Pubkey,
    pub bump: u8,
    pub reward_rate: u128,
    pub period_finish: i64,
    pub last_update: i64,
}
// layout offsets (bytes)
// 0 tag | 8 lp | 40 pool | 72 stake_vault | 104 reward_vault | 136 total_staked | 144 total_weight
// 152 acc u128 | 168 undistributed | 176 total_swept | 184 total_claimed | 192 last_sweep_ts | 200 sweeps
// 208 created_ts | 216 by_source[4] | 248 boost_authority | 280 bump | 288 reward_rate u128
// 304 period_finish | 312 last_update (zero on farms created before streaming: nothing streaming)
impl Farm {
    pub fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < FARM_LEN || &d[..8] != TAG_FARM {
            return Err(E::BadAccount.into());
        }
        let u128at = |o: usize| u128::from_le_bytes(d[o..o + 16].try_into().unwrap());
        Ok(Farm {
            lp_mint: rd_pk(d, 8),
            pool: rd_pk(d, 40),
            stake_vault: rd_pk(d, 72),
            reward_vault: rd_pk(d, 104),
            total_staked: rd_u64(d, 136),
            total_weight: rd_u64(d, 144),
            acc: u128at(152),
            undistributed: rd_u64(d, 168),
            total_swept: rd_u64(d, 176),
            total_claimed: rd_u64(d, 184),
            last_sweep_ts: rd_i64(d, 192),
            sweeps: rd_u64(d, 200),
            created_ts: rd_i64(d, 208),
            by_source: [rd_u64(d, 216), rd_u64(d, 224), rd_u64(d, 232), rd_u64(d, 240)],
            boost_authority: rd_pk(d, 248),
            bump: d[280],
            reward_rate: u128at(288),
            period_finish: rd_i64(d, 304),
            last_update: rd_i64(d, 312),
        })
    }
    pub fn write(&self, d: &mut [u8]) {
        d[..8].copy_from_slice(TAG_FARM);
        d[8..40].copy_from_slice(self.lp_mint.as_ref());
        d[40..72].copy_from_slice(self.pool.as_ref());
        d[72..104].copy_from_slice(self.stake_vault.as_ref());
        d[104..136].copy_from_slice(self.reward_vault.as_ref());
        d[136..144].copy_from_slice(&self.total_staked.to_le_bytes());
        d[144..152].copy_from_slice(&self.total_weight.to_le_bytes());
        d[152..168].copy_from_slice(&self.acc.to_le_bytes());
        d[168..176].copy_from_slice(&self.undistributed.to_le_bytes());
        d[176..184].copy_from_slice(&self.total_swept.to_le_bytes());
        d[184..192].copy_from_slice(&self.total_claimed.to_le_bytes());
        d[192..200].copy_from_slice(&self.last_sweep_ts.to_le_bytes());
        d[200..208].copy_from_slice(&self.sweeps.to_le_bytes());
        d[208..216].copy_from_slice(&self.created_ts.to_le_bytes());
        for i in 0..4 {
            d[216 + i * 8..224 + i * 8].copy_from_slice(&self.by_source[i].to_le_bytes());
        }
        d[248..280].copy_from_slice(self.boost_authority.as_ref());
        d[280] = self.bump;
        d[288..304].copy_from_slice(&self.reward_rate.to_le_bytes());
        d[304..312].copy_from_slice(&self.period_finish.to_le_bytes());
        d[312..320].copy_from_slice(&self.last_update.to_le_bytes());
    }
    /// Releases the stream up to `now` into `acc` (or `undistributed` when nothing is staked).
    pub fn update(&mut self, now: i64) -> Result<(), ProgramError> {
        let end = now.min(self.period_finish);
        if end > self.last_update && self.reward_rate > 0 {
            let emitted = to64(cm(self.reward_rate, (end - self.last_update) as u128)? / RATE_SCALE)?;
            if self.total_weight == 0 {
                self.undistributed = self.undistributed.checked_add(emitted).ok_or(E::Math)?;
            } else {
                self.acc = self.acc.checked_add(cd(cm(emitted as u128, ACC_SCALE)?, self.total_weight as u128)?).ok_or(E::Math)?;
            }
        }
        self.last_update = self.last_update.max(now);
        Ok(())
    }
    /// USDC still to be released by the current stream.
    pub fn streaming(&self, now: i64) -> u64 {
        if now >= self.period_finish {
            return 0;
        }
        (self.reward_rate.saturating_mul((self.period_finish - now) as u128) / RATE_SCALE) as u64
    }
    /// Starts a new REWARD_PERIOD stream carrying `amount` plus what was still streaming and anything
    /// held while nothing was staked.
    pub fn notify(&mut self, amount: u64, now: i64) -> Result<(), ProgramError> {
        self.update(now)?;
        let total = (amount as u128) + (self.streaming(now) as u128) + (self.undistributed as u128);
        self.undistributed = 0;
        self.reward_rate = cm(total, RATE_SCALE)? / REWARD_PERIOD as u128;
        self.period_finish = now + REWARD_PERIOD;
        self.last_update = now;
        Ok(())
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Stake {
    pub farm: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    pub weight: u64,
    pub debt: u128,
    pub pending: u64,
    pub claimed: u64,
    pub boost_bps: u16,
    pub bump: u8,
}
// 0 tag | 8 farm | 40 owner | 72 amount | 80 weight | 88 debt u128 | 104 pending | 112 claimed | 120 boost_bps u16 | 122 bump
impl Stake {
    pub fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < STAKE_LEN || &d[..8] != TAG_STAKE {
            return Err(E::BadAccount.into());
        }
        Ok(Stake {
            farm: rd_pk(d, 8),
            owner: rd_pk(d, 40),
            amount: rd_u64(d, 72),
            weight: rd_u64(d, 80),
            debt: u128::from_le_bytes(d[88..104].try_into().unwrap()),
            pending: rd_u64(d, 104),
            claimed: rd_u64(d, 112),
            boost_bps: u16::from_le_bytes([d[120], d[121]]),
            bump: d[122],
        })
    }
    pub fn write(&self, d: &mut [u8]) {
        d[..8].copy_from_slice(TAG_STAKE);
        d[8..40].copy_from_slice(self.farm.as_ref());
        d[40..72].copy_from_slice(self.owner.as_ref());
        d[72..80].copy_from_slice(&self.amount.to_le_bytes());
        d[80..88].copy_from_slice(&self.weight.to_le_bytes());
        d[88..104].copy_from_slice(&self.debt.to_le_bytes());
        d[104..112].copy_from_slice(&self.pending.to_le_bytes());
        d[112..120].copy_from_slice(&self.claimed.to_le_bytes());
        d[120..122].copy_from_slice(&self.boost_bps.to_le_bytes());
        d[122] = self.bump;
    }
    /// Moves everything earned since the last touch into `pending`.
    pub fn settle(&mut self, acc: u128) -> Result<(), ProgramError> {
        let earned = cd(cm(self.weight as u128, acc)?, ACC_SCALE)?;
        let add = earned.checked_sub(self.debt).ok_or(E::Math)?;
        self.pending = self.pending.checked_add(to64(add)?).ok_or(E::Math)?;
        Ok(())
    }
    pub fn reweigh(&mut self, acc: u128) -> Result<(), ProgramError> {
        // weight = amount * boost; boost is 1x (10_000 bps) until a governance boost is wired in
        self.weight = to64(cd(cm(self.amount as u128, self.boost_bps as u128)?, 10_000)?)?;
        self.debt = cd(cm(self.weight as u128, acc)?, ACC_SCALE)?;
        Ok(())
    }
}

/// Pending reward of a stake against a farm at `now` (streamed up to then), for clients and CPIs.
pub fn pending_of(s: &Stake, f: &Farm, now: i64) -> u64 {
    let mut f = f.clone();
    let _ = f.update(now);
    let earned = (s.weight as u128).saturating_mul(f.acc) / ACC_SCALE;
    s.pending.saturating_add(earned.saturating_sub(s.debt) as u64)
}

fn now() -> Result<i64, ProgramError> {
    Ok(solana_program::clock::Clock::get()?.unix_timestamp)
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
fn load_farm(a: &AccountInfo, pid: &Pubkey) -> Result<Farm, ProgramError> {
    if a.owner != pid {
        return Err(E::BadAccount.into());
    }
    let f = Farm::read(&a.try_borrow_data()?)?;
    let k = Pubkey::create_program_address(&[b"farm", f.lp_mint.as_ref(), &[f.bump]], pid).map_err(|_| E::BadAccount)?;
    expect_key(a, &k)?;
    Ok(f)
}

pub fn process(pid: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (&tag, rest) = data.split_first().ok_or(E::BadData)?;
    match tag {
        ix::INIT_CONFIG => init_config(pid, accounts),
        ix::INIT_FARM => init_farm(pid, accounts),
        ix::STAKE | ix::UNSTAKE => move_stake(pid, accounts, tag, arg_u64(rest, 0)?),
        ix::CLAIM => claim(pid, accounts),
        ix::SWEEP => sweep(pid, accounts, arg_u64(rest, 0)?, *rest.get(8).ok_or(E::BadData)?),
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
    msg!("event:farm_config admin={} usdc={}", admin.key, usdc.key);
    Ok(())
}

/// 1 init_farm: [admin s w, config, farm w, pool (coupon_market pool PDA), lp_mint, usdc_mint,
///               stake_vault (farm's LP ATA), reward_vault (farm's USDC ATA), system]
/// Only a genuine coupon_market pool gets a farm: the pool account is owned by coupon_market and
/// lists `lp_mint` as its LP mint.
fn init_farm(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [admin, config, farm, pool, lp, usdc, stake_vault, reward_vault, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(admin)?;
    let cfg = load_config(config, pid)?;
    if admin.key != &cfg.admin {
        return Err(E::Unauthorized.into());
    }
    expect_key(usdc, &cfg.usdc)?;
    expect_key(sys, &system_program::ID)?;
    {
        let d = pool.try_borrow_data()?;
        if pool.owner != &MARKET_ID || d.len() < 137 || &d[..8] != b"CPNPOOL1" || &rd_pk(&d, 104) != lp.key {
            msg!("not a coupon_market pool for this LP mint");
            return Err(E::NotCoupon.into());
        }
    }
    read_mint(lp)?;
    let (fk, fb) = Pubkey::find_program_address(&[b"farm", lp.key.as_ref()], pid);
    expect_key(farm, &fk)?;
    // the farm's vaults are its own associated token accounts
    expect_key(stake_vault, &ata(&fk, lp.key))?;
    expect_key(reward_vault, &ata(&fk, usdc.key))?;
    check_ta(stake_vault, lp.key, &fk)?;
    check_ta(reward_vault, usdc.key, &fk)?;
    create_pda(admin, farm, sys, pid, &[b"farm", lp.key.as_ref(), &[fb]], FARM_LEN)?;
    let f = Farm { lp_mint: *lp.key, pool: *pool.key, stake_vault: *stake_vault.key, reward_vault: *reward_vault.key, created_ts: now()?, bump: fb, ..Default::default() };
    f.write(&mut farm.try_borrow_mut_data()?);
    msg!("event:farm_init farm={} lp={} pool={}", farm.key, lp.key, pool.key);
    Ok(())
}

/// 2 stake(amount) / 3 unstake(amount):
/// [user s w, farm w, stake w, lp_mint, user_lp w, stake_vault w, token, system, (payer s w)]
/// The optional payer funds the stake account's rent on first stake, so a program owned staker
/// (an Earn vault PDA, which cannot pay rent itself) can stake through CPI.
fn move_stake(pid: &Pubkey, a: &[AccountInfo], tag: u8, amount: u64) -> ProgramResult {
    let [user, farm, stake, lp, user_lp, stake_vault, tok, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(user)?;
    if amount == 0 {
        return Err(E::ZeroAmount.into());
    }
    expect_key(tok, &TOKEN_2022)?;
    expect_key(sys, &system_program::ID)?;
    let mut f = load_farm(farm, pid)?;
    expect_key(lp, &f.lp_mint)?;
    expect_key(stake_vault, &f.stake_vault)?;
    let bal = check_ta(user_lp, &f.lp_mint, user.key)?;
    let dec = read_mint(lp)?.decimals;
    let (sk, sb) = Pubkey::find_program_address(&[b"stake", farm.key.as_ref(), user.key.as_ref()], pid);
    expect_key(stake, &sk)?;
    if is_uninit(stake) {
        if tag == ix::UNSTAKE {
            return Err(E::Insufficient.into());
        }
        let payer = a.get(8).filter(|p| p.is_signer).unwrap_or(user);
        create_pda(payer, stake, sys, pid, &[b"stake", farm.key.as_ref(), user.key.as_ref(), &[sb]], STAKE_LEN)?;
        Stake { farm: *farm.key, owner: *user.key, boost_bps: 10_000, bump: sb, ..Default::default() }.write(&mut stake.try_borrow_mut_data()?);
    } else if stake.owner != pid {
        return Err(E::BadAccount.into());
    }
    let mut s = Stake::read(&stake.try_borrow_data()?)?;
    if &s.farm != farm.key || &s.owner != user.key {
        return Err(E::BadAccount.into());
    }
    let t = now()?;
    f.update(t)?;
    s.settle(f.acc)?;
    let old_w = s.weight;
    if tag == ix::STAKE {
        if bal < amount {
            return Err(E::Insufficient.into());
        }
        invoke(&ix_transfer(user_lp.key, lp.key, stake_vault.key, user.key, amount, dec), &[user_lp.clone(), lp.clone(), stake_vault.clone(), user.clone()])?;
        s.amount = s.amount.checked_add(amount).ok_or(E::Math)?;
        f.total_staked = f.total_staked.checked_add(amount).ok_or(E::Math)?;
    } else {
        if s.amount < amount {
            return Err(E::Insufficient.into());
        }
        let seeds: &[&[u8]] = &[b"farm", f.lp_mint.as_ref(), &[f.bump]];
        invoke_signed(&ix_transfer(stake_vault.key, lp.key, user_lp.key, farm.key, amount, dec), &[stake_vault.clone(), lp.clone(), user_lp.clone(), farm.clone()], &[seeds])?;
        s.amount -= amount;
        f.total_staked -= amount;
    }
    s.reweigh(f.acc)?;
    f.total_weight = f.total_weight.checked_sub(old_w).ok_or(E::Math)?.checked_add(s.weight).ok_or(E::Math)?;
    // released while nobody was staked: stream it again from now, never credit it in one go
    if f.undistributed > 0 && f.total_weight > 0 {
        f.notify(0, t)?;
    }
    f.write(&mut farm.try_borrow_mut_data()?);
    s.write(&mut stake.try_borrow_mut_data()?);
    msg!(
        "event:{} farm={} user={} amount={} staked={} total_staked={} pending={}",
        if tag == ix::STAKE { "stake" } else { "unstake" }, farm.key, user.key, amount, s.amount, f.total_staked, s.pending
    );
    Ok(())
}

/// 4 claim: [user s w, farm w, stake w, usdc_mint, reward_vault w, user_usdc w, token]
fn claim(pid: &Pubkey, a: &[AccountInfo]) -> ProgramResult {
    let [user, farm, stake, usdc, reward_vault, user_usdc, tok, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(user)?;
    expect_key(tok, &TOKEN_2022)?;
    let mut f = load_farm(farm, pid)?;
    expect_key(reward_vault, &f.reward_vault)?;
    let held = check_ta(reward_vault, usdc.key, farm.key)?;
    check_ta(user_usdc, usdc.key, user.key)?;
    if stake.owner != pid {
        return Err(E::BadAccount.into());
    }
    let mut s = Stake::read(&stake.try_borrow_data()?)?;
    if &s.farm != farm.key || &s.owner != user.key {
        return Err(E::BadAccount.into());
    }
    f.update(now()?)?;
    s.settle(f.acc)?;
    s.debt = cd(cm(s.weight as u128, f.acc)?, ACC_SCALE)?;
    let out = s.pending;
    if out == 0 {
        return Err(E::ZeroAmount.into());
    }
    if out > held {
        return Err(E::Insufficient.into()); // cannot happen: acc only grows by USDC already in the vault
    }
    let seeds: &[&[u8]] = &[b"farm", f.lp_mint.as_ref(), &[f.bump]];
    invoke_signed(&ix_transfer(reward_vault.key, usdc.key, user_usdc.key, farm.key, out, USDC_DECIMALS), &[reward_vault.clone(), usdc.clone(), user_usdc.clone(), farm.clone()], &[seeds])?;
    s.pending = 0;
    s.claimed = s.claimed.checked_add(out).ok_or(E::Math)?;
    f.total_claimed = f.total_claimed.checked_add(out).ok_or(E::Math)?;
    f.write(&mut farm.try_borrow_mut_data()?);
    s.write(&mut stake.try_borrow_mut_data()?);
    msg!("event:claim farm={} user={} usdc={}", farm.key, user.key, out);
    Ok(())
}

/// 5 sweep(amount, source): routes collected protocol revenue (USDC) into the farm's reward vault.
/// [funder s, farm w, usdc_mint, funder_usdc w, reward_vault w, token]
/// Permissionless: anyone who holds the revenue can route it in, the farm only ever pays out
/// what has arrived. `source` tags the revenue stream (1 perps fees, 2 liquidation fees,
/// 3 prediction fees, 4 floor premiums) and is counted per farm.
fn sweep(pid: &Pubkey, a: &[AccountInfo], amount: u64, src: u8) -> ProgramResult {
    let [funder, farm, usdc, funder_usdc, reward_vault, tok, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    signer(funder)?;
    if amount == 0 {
        return Err(E::ZeroAmount.into());
    }
    if src == 0 || src > source::MAX {
        return Err(E::BadData.into());
    }
    expect_key(tok, &TOKEN_2022)?;
    let mut f = load_farm(farm, pid)?;
    expect_key(reward_vault, &f.reward_vault)?;
    check_ta(reward_vault, usdc.key, farm.key)?;
    if check_ta(funder_usdc, usdc.key, funder.key)? < amount {
        return Err(E::Insufficient.into());
    }
    invoke(&ix_transfer(funder_usdc.key, usdc.key, reward_vault.key, funder.key, amount, USDC_DECIMALS), &[funder_usdc.clone(), usdc.clone(), reward_vault.clone(), funder.clone()])?;
    f.notify(amount, now()?)?;
    f.total_swept = f.total_swept.checked_add(amount).ok_or(E::Math)?;
    f.by_source[(src - 1) as usize] = f.by_source[(src - 1) as usize].checked_add(amount).ok_or(E::Math)?;
    f.sweeps += 1;
    f.last_sweep_ts = now()?;
    f.write(&mut farm.try_borrow_mut_data()?);
    msg!("event:sweep farm={} funder={} usdc={} source={} total_staked={} acc={}", farm.key, funder.key, amount, src, f.total_staked, f.acc);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn layout_roundtrip() {
        let f = Farm { lp_mint: Pubkey::new_unique(), pool: Pubkey::new_unique(), stake_vault: Pubkey::new_unique(), reward_vault: Pubkey::new_unique(), total_staked: 5, total_weight: 6, acc: 7 << 70, undistributed: 8, total_swept: 9, total_claimed: 10, last_sweep_ts: -11, sweeps: 12, created_ts: 13, by_source: [1, 2, 3, 4], boost_authority: Pubkey::new_unique(), bump: 254, reward_rate: 5 << 80, period_finish: 99, last_update: -3 };
        let mut d = vec![0u8; FARM_LEN];
        f.write(&mut d);
        assert_eq!(Farm::read(&d).unwrap(), f);
        let s = Stake { farm: Pubkey::new_unique(), owner: Pubkey::new_unique(), amount: 1, weight: 2, debt: 3 << 90, pending: 4, claimed: 5, boost_bps: 10_000, bump: 7 };
        let mut d = vec![0u8; STAKE_LEN];
        s.write(&mut d);
        assert_eq!(Stake::read(&d).unwrap(), s);
    }
    #[test]
    fn pro_rata_stream() {
        let p = REWARD_PERIOD;
        let mut f = Farm::default();
        let mut a = Stake { boost_bps: 10_000, ..Default::default() };
        let mut b = Stake { boost_bps: 10_000, ..Default::default() };
        a.amount = 300;
        a.reweigh(f.acc).unwrap();
        f.total_weight = 300;
        f.notify(7_000_000, 0).unwrap(); // 7 USDC over 7 days
        // half way: a alone earned half
        assert!(3_500_000 - pending_of(&a, &f, p / 2) <= 3);
        // b joins half way with a third of the weight
        f.update(p / 2).unwrap();
        b.settle(f.acc).unwrap();
        b.amount = 100;
        b.reweigh(f.acc).unwrap();
        f.total_weight = 400;
        let (pa, pb) = (pending_of(&a, &f, p), pending_of(&b, &f, p));
        assert!(pa.abs_diff(3_500_000 + 2_625_000) <= 4, "{pa}");
        assert!(pb.abs_diff(875_000) <= 4, "{pb}");
        assert!(pa + pb <= 7_000_000);
        // nothing more after the period
        assert_eq!(pending_of(&a, &f, p * 3), pa);
    }
    #[test]
    fn stake_just_before_a_sweep_earns_only_its_seconds() {
        let mut f = Farm::default();
        let mut honest = Stake { boost_bps: 10_000, amount: 100, ..Default::default() };
        honest.reweigh(f.acc).unwrap();
        f.total_weight = 100;
        // attacker stakes 100x the farm one second before the sweep
        let t = 1_000;
        f.update(t - 1).unwrap();
        let mut whale = Stake { boost_bps: 10_000, amount: 10_000, ..Default::default() };
        whale.reweigh(f.acc).unwrap();
        f.total_weight += 10_000;
        f.notify(10_000_000, t).unwrap();
        // and leaves one minute later
        let got = pending_of(&whale, &f, t + 60);
        assert!(got < 10_000_000 / 10_000 + 2, "whale took {got} of 10 USDC in one minute"); // ~60/604800 of the sweep
    }
    #[test]
    fn released_while_empty_is_streamed_again() {
        let mut f = Farm::default();
        f.notify(1_000_000, 0).unwrap();
        f.update(REWARD_PERIOD).unwrap(); // nobody staked the whole period
        assert!(f.undistributed >= 999_999);
        let mut a = Stake { boost_bps: 10_000, amount: 50, ..Default::default() };
        a.reweigh(f.acc).unwrap();
        f.total_weight = 50;
        f.notify(0, REWARD_PERIOD).unwrap(); // what move_stake does
        assert_eq!(f.undistributed, 0);
        assert!(pending_of(&a, &f, REWARD_PERIOD + 1) < 10, "not credited at once");
        assert!(1_000_000 - pending_of(&a, &f, 2 * REWARD_PERIOD) <= 4);
    }
}
