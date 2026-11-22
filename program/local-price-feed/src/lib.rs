//! Local validator stand-in for the Pyth receiver. It writes PriceUpdateV2 accounts (Full
//! verification) at PDAs ["price", feed_id]. The first writer of a feed becomes its only writer.
//! data: feed_id(32) price i64 conf u64 expo i32 publish_time i64
use solana_program::{
    account_info::AccountInfo, entrypoint, entrypoint::ProgramResult, program::invoke_signed, program_error::ProgramError,
    pubkey::Pubkey, rent::Rent, system_instruction, sysvar::Sysvar,
};

entrypoint!(process);
const DISC: [u8; 8] = [34, 241, 35, 99, 157, 126, 244, 205];
const LEN: usize = 134;

pub fn process(pid: &Pubkey, a: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [auth, acc, sys, ..] = a else { return Err(ProgramError::NotEnoughAccountKeys) };
    if !auth.is_signer || data.len() < 60 {
        return Err(ProgramError::InvalidArgument);
    }
    let feed = &data[0..32];
    let (k, b) = Pubkey::find_program_address(&[b"price", feed], pid);
    if acc.key != &k {
        return Err(ProgramError::InvalidSeeds);
    }
    if acc.lamports() == 0 {
        let rent = Rent::get()?.minimum_balance(LEN);
        invoke_signed(&system_instruction::create_account(auth.key, acc.key, rent, LEN as u64, pid), &[auth.clone(), acc.clone(), sys.clone()], &[&[b"price", feed, &[b]]])?;
        let mut d = acc.try_borrow_mut_data()?;
        d[..8].copy_from_slice(&DISC);
        d[8..40].copy_from_slice(auth.key.as_ref());
    }
    let mut d = acc.try_borrow_mut_data()?;
    if &d[8..40] != auth.key.as_ref() {
        return Err(ProgramError::IllegalOwner);
    }
    let prev_publish = i64::from_le_bytes(d[93..101].try_into().unwrap());
    d[40] = 1; // Full
    d[41..73].copy_from_slice(feed);
    d[73..81].copy_from_slice(&data[32..40]); // price
    d[81..89].copy_from_slice(&data[40..48]); // conf
    d[89..93].copy_from_slice(&data[48..52]); // expo
    d[93..101].copy_from_slice(&data[52..60]); // publish_time
    d[101..109].copy_from_slice(&prev_publish.to_le_bytes());
    d[109..117].copy_from_slice(&data[32..40]); // ema = price
    d[117..125].copy_from_slice(&data[40..48]);
    Ok(())
}
