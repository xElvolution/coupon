//! coupon_floor: buy a minimum-dividend floor; shortfall is paid from a USDC vault.
//! 0 init / 1 buy_floor / 2 pay_shortfall. See account lists on each fn.
use solana_program::{
    account_info::AccountInfo,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction},
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};

solana_program::declare_id!("HU26fcL5xBKQNN8R5efyGkZZN2MgCHymCJBfJquw4XUu");

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

const TOKEN_2022: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const USDC_DECIMALS: u8 = 6;
const X_DECIMALS: u8 = 8;
const TAG_CFG: &[u8; 8] = b"CFLCFG01";
const TAG_POS: &[u8; 8] = b"CFLPOS01";
const CFG_LEN: usize = 80;
const POS_LEN: usize = 112;
const MIN_FEE_MICRO: u64 = 10_000;
const MIN_FEE_BPS: u64 = 500;
// Shared coupon error codes (common crate): 1 bad account, 2 unauthorized, 3 math, 7 zero, 10 bad data, 14 already init
const E_BAD_ACCOUNT: u32 = 1;
const E_UNAUTHORIZED: u32 = 2;
const E_MATH: u32 = 3;
const E_ZERO: u32 = 7;
const E_BAD_DATA: u32 = 10;
const E_ALREADY: u32 = 14;
fn err(c: u32) -> ProgramError { ProgramError::Custom(c) }

pub fn process<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    if pid != &ID { return Err(err(E_BAD_ACCOUNT)); }
    if data.is_empty() { return Err(err(E_BAD_DATA)); }
    match data[0] {
        0 => init(pid, a),
        1 => buy_floor(pid, a, data),
        2 => pay_shortfall(pid, a, data),
        _ => Err(err(E_BAD_DATA)),
    }
}

fn pda(seeds: &[&[u8]], pid: &Pubkey) -> (Pubkey, u8) { Pubkey::find_program_address(seeds, pid) }
fn signer(a: &AccountInfo) -> ProgramResult { if !a.is_signer { Err(err(E_UNAUTHORIZED)) } else { Ok(()) } }
fn expect_key(a: &AccountInfo, k: &Pubkey) -> ProgramResult { if a.key != k { Err(err(E_BAD_ACCOUNT)) } else { Ok(()) } }
fn owned(a: &AccountInfo, pid: &Pubkey) -> ProgramResult { if a.owner != pid { Err(err(E_BAD_ACCOUNT)) } else { Ok(()) } }

struct Config { admin: Pubkey, usdc: Pubkey, bump: u8 }
impl Config {
    fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < 74 || &d[0..8] != TAG_CFG { return Err(err(E_BAD_ACCOUNT)); }
        Ok(Self { admin: Pubkey::new_from_array(d[8..40].try_into().unwrap()), usdc: Pubkey::new_from_array(d[40..72].try_into().unwrap()), bump: d[72] })
    }
    fn write(&self, d: &mut [u8]) {
        d[0..8].copy_from_slice(TAG_CFG);
        d[8..40].copy_from_slice(self.admin.as_ref());
        d[40..72].copy_from_slice(self.usdc.as_ref());
        d[72] = self.bump;
    }
}

struct Position {
    owner: Pubkey, symbol: [u8; 8], floor_micro: u64, shares: u64, fee: u64, maturity: i64, nonce: u64, paid: u8, bump: u8,
}
impl Position {
    fn read(d: &[u8]) -> Result<Self, ProgramError> {
        if d.len() < 108 || &d[0..8] != TAG_POS { return Err(err(E_BAD_ACCOUNT)); }
        Ok(Self {
            owner: Pubkey::new_from_array(d[8..40].try_into().unwrap()),
            symbol: d[40..48].try_into().unwrap(),
            floor_micro: u64::from_le_bytes(d[48..56].try_into().unwrap()),
            shares: u64::from_le_bytes(d[56..64].try_into().unwrap()),
            fee: u64::from_le_bytes(d[64..72].try_into().unwrap()),
            maturity: i64::from_le_bytes(d[72..80].try_into().unwrap()),
            nonce: u64::from_le_bytes(d[80..88].try_into().unwrap()),
            paid: d[88], bump: d[89],
        })
    }
    fn write(&self, d: &mut [u8]) {
        d[0..8].copy_from_slice(TAG_POS);
        d[8..40].copy_from_slice(self.owner.as_ref());
        d[40..48].copy_from_slice(&self.symbol);
        d[48..56].copy_from_slice(&self.floor_micro.to_le_bytes());
        d[56..64].copy_from_slice(&self.shares.to_le_bytes());
        d[64..72].copy_from_slice(&self.fee.to_le_bytes());
        d[72..80].copy_from_slice(&self.maturity.to_le_bytes());
        d[80..88].copy_from_slice(&self.nonce.to_le_bytes());
        d[88] = self.paid; d[89] = self.bump;
    }
}

fn load_config(a: &AccountInfo, pid: &Pubkey) -> Result<Config, ProgramError> {
    owned(a, pid)?;
    let c = Config::read(&a.try_borrow_data()?)?;
    expect_key(a, &pda(&[b"config"], pid).0)?;
    Ok(c)
}

fn create_pda<'a>(payer: &AccountInfo<'a>, acc: &AccountInfo<'a>, sys: &AccountInfo<'a>, pid: &Pubkey, seeds: &[&[u8]], len: usize) -> ProgramResult {
    if acc.lamports() > 0 { return Err(err(E_ALREADY)); }
    let rent = Rent::get()?.minimum_balance(len);
    invoke_signed(&system_instruction::create_account(payer.key, acc.key, rent, len as u64, pid), &[payer.clone(), acc.clone(), sys.clone()], &[seeds])
}

fn coverage_micro(floor_micro: u64, shares: u64) -> Option<u64> {
    let v = (floor_micro as u128).checked_mul(shares as u128)?;
    let q = v / 10u128.pow(X_DECIMALS as u32);
    if q > u64::MAX as u128 { None } else { Some(q as u64) }
}

fn min_fee(floor_micro: u64, shares: u64) -> Result<u64, ProgramError> {
    let cov = coverage_micro(floor_micro, shares).ok_or(err(E_MATH))?;
    let pct = cov.saturating_mul(MIN_FEE_BPS) / 10_000;
    Ok(MIN_FEE_MICRO.max(pct).max(1))
}

fn ix_transfer(src: &Pubkey, mint: &Pubkey, dst: &Pubkey, auth: &Pubkey, amount: u64) -> Instruction {
    let mut data = vec![12u8];
    data.extend_from_slice(&amount.to_le_bytes());
    data.push(USDC_DECIMALS);
    Instruction {
        program_id: TOKEN_2022,
        accounts: vec![
            AccountMeta::new(*src, false),
            AccountMeta::new_readonly(*mint, false),
            AccountMeta::new(*dst, false),
            AccountMeta::new_readonly(*auth, true),
        ],
        data,
    }
}

/// 0 init: [admin s w, config w, auth, vault w, usdc, token, sys]
fn init<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>]) -> ProgramResult {
    let [admin, config, auth, vault, usdc, token, sys, ..] = a else { return Err(err(E_BAD_ACCOUNT)) };
    signer(admin)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(sys, &system_program::ID)?;
    let (ck, cb) = pda(&[b"config"], pid);
    let (ak, _) = pda(&[b"auth"], pid);
    let (vk, vb) = pda(&[b"vault"], pid);
    expect_key(config, &ck)?;
    expect_key(auth, &ak)?;
    expect_key(vault, &vk)?;
    if config.lamports() > 0 { return Err(err(E_ALREADY)); }
    create_pda(admin, config, sys, pid, &[b"config", &[cb]], CFG_LEN)?;
    let rent = Rent::get()?;
    invoke_signed(&system_instruction::create_account(admin.key, vault.key, rent.minimum_balance(165), 165, &TOKEN_2022), &[admin.clone(), vault.clone(), sys.clone()], &[&[b"vault", &[vb]]])?;
    let mut d = vec![18u8];
    d.extend_from_slice(ak.as_ref());
    invoke(&Instruction { program_id: TOKEN_2022, accounts: vec![AccountMeta::new(vk, false), AccountMeta::new_readonly(*usdc.key, false)], data: d }, &[vault.clone(), usdc.clone(), token.clone()])?;
    Config { admin: *admin.key, usdc: *usdc.key, bump: cb }.write(&mut config.try_borrow_mut_data()?);
    Ok(())
}

/// 1 buy_floor(symbol bytes8, floor_micro u64, shares u64, maturity i64, fee u64, nonce u64): [user s w, config, vault w, usdc, user_usdc w, position w, token, sys]
fn buy_floor<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [user, config, vault, usdc, user_usdc, position, token, sys, ..] = a else { return Err(err(E_BAD_ACCOUNT)) };
    signer(user)?;
    expect_key(token, &TOKEN_2022)?;
    expect_key(sys, &system_program::ID)?;
    let cfg = load_config(config, pid)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    if data.len() < 1 + 8 + 8 + 8 + 8 + 8 + 8 { return Err(err(E_BAD_DATA)); }
    let symbol: [u8; 8] = data[1..9].try_into().unwrap();
    let floor_micro = u64::from_le_bytes(data[9..17].try_into().unwrap());
    let shares = u64::from_le_bytes(data[17..25].try_into().unwrap());
    let maturity = i64::from_le_bytes(data[25..33].try_into().unwrap());
    let fee = u64::from_le_bytes(data[33..41].try_into().unwrap());
    let nonce = u64::from_le_bytes(data[41..49].try_into().unwrap());
    if floor_micro == 0 || shares == 0 { return Err(err(E_ZERO)); }
    if fee < min_fee(floor_micro, shares)? { return Err(err(E_BAD_DATA)); }
    let (pk, pb) = pda(&[b"pos", user.key.as_ref(), &nonce.to_le_bytes()], pid);
    expect_key(position, &pk)?;
    create_pda(user, position, sys, pid, &[b"pos", user.key.as_ref(), &nonce.to_le_bytes(), &[pb]], POS_LEN)?;
    invoke(&ix_transfer(user_usdc.key, usdc.key, vault.key, user.key, fee), &[user_usdc.clone(), usdc.clone(), vault.clone(), user.clone(), token.clone()])?;
    Position { owner: *user.key, symbol, floor_micro, shares, fee, maturity, nonce, paid: 0, bump: pb }.write(&mut position.try_borrow_mut_data()?);
    Ok(())
}

/// 2 pay_shortfall(actual_micro u64): [admin s, config, auth, vault w, usdc, user_usdc w, position w, token]
fn pay_shortfall<'a>(pid: &Pubkey, a: &'a [AccountInfo<'a>], data: &[u8]) -> ProgramResult {
    let [admin, config, auth, vault, usdc, user_usdc, position, token, ..] = a else { return Err(err(E_BAD_ACCOUNT)) };
    signer(admin)?;
    expect_key(token, &TOKEN_2022)?;
    let cfg = load_config(config, pid)?;
    expect_key(admin, &cfg.admin)?;
    expect_key(usdc, &cfg.usdc)?;
    expect_key(vault, &pda(&[b"vault"], pid).0)?;
    expect_key(auth, &pda(&[b"auth"], pid).0)?;
    owned(position, pid)?;
    let mut p = Position::read(&position.try_borrow_data()?)?;
    if p.paid != 0 { return Err(err(E_ALREADY)); }
    if data.len() < 1 + 8 { return Err(err(E_BAD_DATA)); }
    let actual = u64::from_le_bytes(data[1..9].try_into().unwrap());
    let payout = if actual >= p.floor_micro { 0 } else { coverage_micro(p.floor_micro - actual, p.shares).ok_or(err(E_MATH))? };
    if payout > 0 {
        let (_, ab) = pda(&[b"auth"], pid);
        invoke_signed(&ix_transfer(vault.key, usdc.key, user_usdc.key, auth.key, payout), &[vault.clone(), usdc.clone(), user_usdc.clone(), auth.clone(), token.clone()], &[&[b"auth", &[ab]]])?;
    }
    p.paid = 1;
    p.write(&mut position.try_borrow_mut_data()?);
    Ok(())
}
