//! LiteSVM tests for coupon_floor v2: the built .so, real Token-2022 USDC, and an xStock mint
//! hand-built with the ScaledUiAmount extension (type 25) so the test can raise the multiplier
//! the way Backed does when a dividend is paid.
use litesvm::LiteSVM;
use litesvm_token::{CreateAccount, CreateMint, MintTo};
use solana_account::Account;
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;
use std::str::FromStr;

const TOKEN_2022: &str = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const PID: &str = "2phh7ZLPS5GRdyXZmE9RpsrWdgoAD61nQUg7NYMr1Tcp";
const USD: u64 = 1_000_000;
const SH: u64 = 100_000_000;
const T0: i64 = 1_790_000_000;
const DAY: i64 = 86_400;

fn a(s: &str) -> Address {
    Address::from_str(s).unwrap()
}
fn tok() -> Address {
    a(TOKEN_2022)
}
fn sys() -> Address {
    Address::default()
}
fn w(k: Address) -> AccountMeta {
    AccountMeta::new(k, false)
}
fn r(k: Address) -> AccountMeta {
    AccountMeta::new_readonly(k, false)
}
fn s(k: Address) -> AccountMeta {
    AccountMeta::new(k, true)
}

struct Env {
    svm: LiteSVM,
    pid: Address,
    admin: Keypair,
    keeper: Keypair,
    usdc: Address,
    admin_ta: Address,
    xmint: Address,
    now: i64,
}

impl Env {
    fn new() -> Self {
        let mut svm = LiteSVM::new();
        let pid = a(PID);
        svm.add_program_from_file(pid, concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/coupon_floor.so")).unwrap();
        let admin = Keypair::new();
        let keeper = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();
        svm.airdrop(&keeper.pubkey(), 10_000_000_000).unwrap();
        let t = tok();
        let usdc = CreateMint::new(&mut svm, &admin).decimals(6).token_program_id(&t).send().unwrap();
        let admin_ta = CreateAccount::new(&mut svm, &admin, &usdc).owner(&admin.pubkey()).token_program_id(&t).send().unwrap();
        MintTo::new(&mut svm, &admin, &usdc, &admin_ta, 1_000_000 * USD).token_program_id(&t).send().unwrap();
        let xmint = Keypair::new().pubkey();
        let mut e = Env { svm, pid, admin, keeper, usdc, admin_ta, xmint, now: T0 };
        e.set_clock(T0);
        e.set_mult(1.0, 0, 1.0);
        e
    }
    fn pda(&self, seeds: &[&[u8]]) -> Address {
        Address::find_program_address(seeds, &self.pid).0
    }
    fn set_clock(&mut self, t: i64) {
        self.now = t;
        let mut c: Clock = self.svm.get_sysvar();
        c.unix_timestamp = t;
        c.slot += 1;
        self.svm.set_sysvar(&c);
    }
    fn warp(&mut self, dt: i64) {
        let t = self.now + dt;
        self.set_clock(t);
    }
    /// Token-2022 mint, 8 decimals, with a ScaledUiAmount extension: cur, then next from ts.
    fn set_mult(&mut self, cur: f64, ts: i64, next: f64) {
        let mut d = vec![0u8; 166 + 4 + 56];
        d[0..4].copy_from_slice(&1u32.to_le_bytes());
        d[4..36].copy_from_slice(self.admin.pubkey().as_ref());
        d[36..44].copy_from_slice(&(1_000 * SH).to_le_bytes());
        d[44] = 8;
        d[45] = 1;
        d[165] = 1; // account type: mint
        d[166..168].copy_from_slice(&25u16.to_le_bytes());
        d[168..170].copy_from_slice(&56u16.to_le_bytes());
        d[170..202].copy_from_slice(self.admin.pubkey().as_ref());
        d[202..210].copy_from_slice(&cur.to_le_bytes());
        d[210..218].copy_from_slice(&ts.to_le_bytes());
        d[218..226].copy_from_slice(&next.to_le_bytes());
        self.svm.set_account(self.xmint, Account { lamports: 5_000_000, data: d, owner: tok(), executable: false, rent_epoch: 0 }).unwrap();
    }
    fn send(&mut self, ix: Instruction, signers: &[&Keypair]) -> Result<Vec<String>, String> {
        let payer = signers[0].pubkey();
        let tx = Transaction::new_signed_with_payer(&[ix], Some(&payer), signers, self.svm.latest_blockhash());
        let res = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        match res {
            Ok(m) => Ok(m.logs),
            Err(e) => Err(format!("{:?} {:?}", e.err, e.meta.logs)),
        }
    }
    fn user(&mut self, usd: u64) -> (Keypair, Address) {
        let u = Keypair::new();
        self.svm.airdrop(&u.pubkey(), 10_000_000_000).unwrap();
        let (t, m) = (tok(), self.usdc);
        let ta = CreateAccount::new(&mut self.svm, &u, &m).owner(&u.pubkey()).token_program_id(&t).send().unwrap();
        if usd > 0 {
            MintTo::new(&mut self.svm, &self.admin, &m, &ta, usd * USD).token_program_id(&t).send().unwrap();
        }
        (u, ta)
    }
    fn bal(&self, ta: &Address) -> u64 {
        u64::from_le_bytes(self.svm.get_account(ta).unwrap().data[64..72].try_into().unwrap())
    }
    fn vault(&self) -> u64 {
        self.bal(&self.pda(&[b"vault"]))
    }
    fn cfg(&self) -> Vec<u8> {
        self.svm.get_account(&self.pda(&[b"config"])).unwrap().data
    }
    fn outstanding(&self) -> u64 {
        u64::from_le_bytes(self.cfg()[104..112].try_into().unwrap())
    }
    fn open_count(&self) -> u64 {
        u64::from_le_bytes(self.cfg()[112..120].try_into().unwrap())
    }
    fn series(&self) -> Address {
        self.pda(&[b"series", self.xmint.as_ref()])
    }
    fn cover_key(&self, u: &Address, nonce: u64) -> Address {
        self.pda(&[b"cover", u.as_ref(), &nonce.to_le_bytes()])
    }
    fn init(&mut self, max_age: u32, max_move_bps: u16) {
        let mut d = vec![0u8];
        d.extend_from_slice(self.keeper.pubkey().as_ref());
        d.extend_from_slice(&max_age.to_le_bytes());
        d.extend_from_slice(&max_move_bps.to_le_bytes());
        d.extend_from_slice(&GRACE.to_le_bytes());
        d.extend_from_slice(&CUTOFF.to_le_bytes());
        d.extend_from_slice(&MAX_DIV_BPS.to_le_bytes());
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(self.admin.pubkey()), w(self.pda(&[b"config"])), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), r(tok()), r(sys())],
            data: d,
        };
        let adm = self.admin.insecure_clone();
        self.send(ix, &[&adm]).unwrap();
        let mut d = vec![2u8];
        d.extend_from_slice(b"SPYx\0\0\0\0");
        let ix = Instruction { program_id: self.pid, accounts: vec![s(self.admin.pubkey()), r(self.pda(&[b"config"])), w(self.series()), r(self.xmint), r(sys())], data: d };
        self.send(ix, &[&adm]).unwrap();
        self.post(&adm, 600 * USD).unwrap();
        let ex = T0 + EX_IN;
        self.set_series(&adm, ex, 3 * USD, 500).unwrap();
    }
    fn set_series(&mut self, who: &Keypair, ex: i64, max_floor: u64, fee_bps: u16) -> Result<Vec<String>, String> {
        let mut d = vec![7u8];
        d.extend_from_slice(&ex.to_le_bytes());
        d.extend_from_slice(&max_floor.to_le_bytes());
        d.extend_from_slice(&fee_bps.to_le_bytes());
        let ix = Instruction { program_id: self.pid, accounts: vec![s(who.pubkey()), r(self.pda(&[b"config"])), w(self.series())], data: d };
        self.send(ix, &[who])
    }
    fn fund(&mut self, usd: u64) {
        let (t, m, src, v) = (tok(), self.usdc, self.admin_ta, self.pda(&[b"vault"]));
        let mut d = vec![12u8];
        d.extend_from_slice(&(usd * USD).to_le_bytes());
        d.push(6);
        let ix = Instruction { program_id: t, accounts: vec![w(src), r(m), w(v), s(self.admin.pubkey())], data: d };
        let adm = self.admin.insecure_clone();
        self.send(ix, &[&adm]).unwrap();
    }
    fn post(&mut self, who: &Keypair, price: u64) -> Result<Vec<String>, String> {
        let mut d = vec![3u8];
        d.extend_from_slice(&price.to_le_bytes());
        let ix = Instruction { program_id: self.pid, accounts: vec![s(who.pubkey()), r(self.pda(&[b"config"])), w(self.series())], data: d };
        self.send(ix, &[who])
    }
    fn buy(&mut self, u: &Keypair, uta: Address, floor: u64, shares: u64, term: i64, fee: u64, nonce: u64) -> Result<Vec<String>, String> {
        let mut d = vec![4u8];
        for v in [floor, shares, (self.now + term) as u64, fee, nonce] {
            d.extend_from_slice(&v.to_le_bytes());
        }
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![
                s(u.pubkey()), w(self.pda(&[b"config"])), w(self.pda(&[b"vault"])), r(self.usdc), w(uta),
                w(self.cover_key(&u.pubkey(), nonce)), r(self.series()), r(self.xmint), r(tok()), r(sys()),
            ],
            data: d,
        };
        self.send(ix, &[u])
    }
    fn settle(&mut self, caller: &Keypair, owner: &Address, owner_ta: Address, nonce: u64) -> Result<Vec<String>, String> {
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![
                s(caller.pubkey()), w(self.pda(&[b"config"])), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc),
                w(owner_ta), w(self.cover_key(owner, nonce)), r(self.series()), r(self.xmint), r(tok()),
            ],
            data: vec![5u8],
        };
        self.send(ix, &[caller])
    }
    fn withdraw(&mut self, who: &Keypair, dst: Address, usd_micro: u64) -> Result<Vec<String>, String> {
        let mut d = vec![6u8];
        d.extend_from_slice(&usd_micro.to_le_bytes());
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(who.pubkey()), r(self.pda(&[b"config"])), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(dst), r(tok())],
            data: d,
        };
        self.send(ix, &[who])
    }
    fn cover(&self, owner: &Address, nonce: u64) -> Vec<u8> {
        self.svm.get_account(&self.cover_key(owner, nonce)).unwrap().data
    }
}

fn err_code(e: &Result<Vec<String>, String>, code: u32) {
    let s = e.as_ref().err().unwrap_or_else(|| panic!("expected error {code}, got Ok"));
    assert!(s.contains(&format!("Custom({code})")), "expected Custom({code}), got {s}");
}
fn u64at(d: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(d[o..o + 8].try_into().unwrap())
}

// next dividend expected 20 days in; buys close 1 day before; "no dividend" pays 3 days after
const EX_IN: i64 = 20 * DAY;
const GRACE: u32 = 3 * 86_400;
const CUTOFF: u32 = 86_400;
const MAX_DIV_BPS: u16 = 1_000;
// floor $2.00 per share on 40 shares = $80 max payout; min fee 5% = $4
const FLOOR: u64 = 2 * USD;
const SHARES: u64 = 40 * SH;
const MAX: u64 = 80 * USD;
const FEE: u64 = 4 * USD;

#[test]
fn solvency_counts_every_open_cover() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    // vault 100 + fee 4 >= 80: ok
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1).unwrap();
    assert_eq!(e.outstanding(), MAX);
    assert_eq!(e.vault(), 104 * USD);
    // second cover needs 160 against 104 + 4: refused, even though one cover alone would fit
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 2), 20);
    e.fund(60);
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 2).unwrap();
    assert_eq!(e.outstanding(), 2 * MAX);
    assert_eq!(e.open_count(), 2);
}

#[test]
fn fee_and_term_are_bounded() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(1_000);
    let (u, uta) = e.user(100);
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE - 1, 1), 26);
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 60, FEE, 1), 25);
    // must run past the expected ex-date plus grace (23 days)
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 22 * DAY, FEE, 1), 25);
    // floor above the series cap of $3.00
    err_code(&e.buy(&u, uta, 4 * USD, SHARES, 30 * DAY, 8 * USD, 1), 29);
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 401 * DAY, FEE, 1), 25);
    err_code(&e.buy(&u, uta, 0, SHARES, 30 * DAY, FEE, 1), 7);
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1).unwrap();
    // same nonce twice cannot overwrite a cover
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1), 14);
}

#[test]
fn stranger_settles_small_dividend_and_owner_gets_the_shortfall() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(1_000);
    let (u, uta) = e.user(100);
    e.buy(&u, uta, FLOOR, SHARES, 90 * DAY, FEE, 7).unwrap();
    let before = e.bal(&uta);
    // no dividend yet and not matured: nobody can settle
    let (stranger, _) = e.user(0);
    err_code(&e.settle(&stranger, &u.pubkey(), uta, 7), 21);
    // Backed raises the multiplier 0.2%: dividend = 0.002 x $600 = $1.20 per share
    e.warp(10 * DAY);
    e.set_mult(1.002, 0, 1.002);
    let k = e.keeper.insecure_clone();
    e.post(&k, 600 * USD).unwrap();
    // payout to a stranger's own account is refused
    let (_, sta) = e.user(0);
    err_code(&e.settle(&stranger, &u.pubkey(), sta, 7), 1);
    e.settle(&stranger, &u.pubkey(), uta, 7).unwrap();
    // (2.00 - 1.20) x 40 = $32
    assert_eq!(e.bal(&uta) - before, 32 * USD);
    let c = e.cover(&u.pubkey(), 7);
    assert_eq!(c[136], 1);
    assert_eq!(u64at(&c, 144), 32 * USD);
    assert_eq!(u64at(&c, 152), 1_200_000);
    assert_eq!(e.outstanding(), 0);
    assert_eq!(e.open_count(), 0);
    // settling twice is refused
    err_code(&e.settle(&stranger, &u.pubkey(), uta, 7), 27);
}

#[test]
fn dividend_above_floor_pays_nothing_and_frees_reserve() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    e.buy(&u, uta, FLOOR, SHARES, 90 * DAY, FEE, 1).unwrap();
    e.warp(5 * DAY);
    // scheduled multiplier change: effective at a timestamp in the past counts
    e.set_mult(1.0, e.now - 10, 1.005); // $3.00 dividend
    let k = e.keeper.insecure_clone();
    e.post(&k, 600 * USD).unwrap();
    let before = e.bal(&uta);
    e.settle(&k, &u.pubkey(), uta, 1).unwrap();
    assert_eq!(e.bal(&uta), before);
    assert_eq!(u64at(&e.cover(&u.pubkey(), 1), 144), 0);
    assert_eq!(e.outstanding(), 0);
    // the freed reserve takes a new cover again
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 2).unwrap();
}

#[test]
fn no_dividend_by_maturity_pays_the_full_floor() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1).unwrap();
    let before = e.bal(&uta);
    e.warp(30 * DAY - 5);
    let (x, _) = e.user(0);
    err_code(&e.settle(&x, &u.pubkey(), uta, 1), 21);
    e.warp(10);
    // no price needed on this path, even with a stale series price
    e.settle(&x, &u.pubkey(), uta, 1).unwrap();
    assert_eq!(e.bal(&uta) - before, MAX);
    assert_eq!(e.vault(), 100 * USD + FEE - MAX);
}

#[test]
fn owner_can_claim_their_own_cover() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 3).unwrap();
    e.warp(DAY);
    e.set_mult(1.001, 0, 1.001); // $0.60
    let k = e.keeper.insecure_clone();
    e.post(&k, 600 * USD).unwrap();
    let before = e.bal(&uta);
    e.settle(&u, &u.pubkey(), uta, 3).unwrap();
    assert_eq!(e.bal(&uta) - before, 56 * USD); // (2.00 - 0.60) x 40
}

#[test]
fn dividend_path_needs_a_fresh_price() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1).unwrap();
    e.warp(2 * 3_600);
    e.set_mult(1.002, 0, 1.002);
    let (x, _) = e.user(0);
    err_code(&e.settle(&x, &u.pubkey(), uta, 1), 22);
    let k = e.keeper.insecure_clone();
    e.post(&k, 590 * USD).unwrap();
    e.settle(&x, &u.pubkey(), uta, 1).unwrap();
}

#[test]
fn keeper_price_is_bounded_and_strangers_cannot_post() {
    let mut e = Env::new();
    e.init(3_600, 2_000); // 20% max move
    let k = e.keeper.insecure_clone();
    let (x, _) = e.user(0);
    err_code(&e.post(&x, 600 * USD), 2);
    err_code(&e.post(&k, 721 * USD), 23);
    err_code(&e.post(&k, 479 * USD), 23);
    err_code(&e.post(&k, 0), 7);
    e.post(&k, 720 * USD).unwrap();
    // 750 is within 20% of the last price but 25% from the admin anchor: refused, now and later
    err_code(&e.post(&k, 750 * USD), 23);
    e.warp(30 * DAY);
    err_code(&e.post(&k, 750 * USD), 23);
    // the admin re-anchors; the keeper then moves within 20% of the new anchor
    let adm = e.admin.insecure_clone();
    e.post(&adm, 100 * USD).unwrap();
    err_code(&e.post(&k, 130 * USD), 23);
    e.post(&k, 119 * USD).unwrap();
}

#[test]
fn withdraw_never_dips_below_open_covers() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1).unwrap();
    // vault 104, outstanding 80: 24 is free
    let (adm, dst) = (e.admin.insecure_clone(), e.admin_ta);
    err_code(&e.withdraw(&adm, dst, 24 * USD + 1), 20);
    let (x, xta) = e.user(0);
    err_code(&e.withdraw(&x, xta, USD), 2);
    e.withdraw(&adm, dst, 24 * USD).unwrap();
    assert_eq!(e.vault(), MAX);
}

#[test]
fn paused_refuses_new_covers_but_settles_old_ones() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1).unwrap();
    let mut d = vec![1u8];
    d.extend_from_slice(e.keeper.pubkey().as_ref());
    d.extend_from_slice(&3_600u32.to_le_bytes());
    d.extend_from_slice(&2_000u16.to_le_bytes());
    d.push(1);
    d.extend_from_slice(&GRACE.to_le_bytes());
    d.extend_from_slice(&CUTOFF.to_le_bytes());
    d.extend_from_slice(&MAX_DIV_BPS.to_le_bytes());
    let ix = Instruction { program_id: e.pid, accounts: vec![s(e.admin.pubkey()), w(e.pda(&[b"config"]))], data: d.clone() };
    let (x, _) = e.user(0);
    let ix2 = Instruction { program_id: e.pid, accounts: vec![s(x.pubkey()), w(e.pda(&[b"config"]))], data: d };
    err_code(&e.send(ix2, &[&x]), 2);
    let adm = e.admin.insecure_clone();
    e.send(ix, &[&adm]).unwrap();
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 2), 24);
    e.warp(30 * DAY);
    e.settle(&x, &u.pubkey(), uta, 1).unwrap();
}

#[test]
fn short_covers_between_dividends_cannot_farm_the_reserve() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(1_000);
    let (u, uta) = e.user(100);
    // a one hour cover is refused outright
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 3_600, FEE, 1), 25);
    // inside the cutoff before the ex-date: refused
    e.warp(EX_IN - 3_600);
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1), 30);
    // after the ex-date, until the admin prices the next one: refused
    e.warp(2 * DAY);
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1), 30);
    // a series with no ex-date sells nothing
    let adm = e.admin.insecure_clone();
    e.set_series(&adm, 0, 3 * USD, 500).unwrap();
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1), 30);
}

#[test]
fn no_dividend_pays_only_after_the_ex_date_plus_grace() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(1_000);
    let (u, uta) = e.user(100);
    e.buy(&u, uta, FLOOR, SHARES, EX_IN + GRACE as i64, FEE, 1).unwrap();
    // the admin moving the series date later does not change this cover's terms
    let adm = e.admin.insecure_clone();
    e.set_series(&adm, T0 + 60 * DAY, 3 * USD, 500).unwrap();
    let (x, _) = e.user(0);
    e.warp(EX_IN + GRACE as i64 - 1);
    err_code(&e.settle(&x, &u.pubkey(), uta, 1), 21);
    e.warp(1);
    e.settle(&x, &u.pubkey(), uta, 1).unwrap();
}

#[test]
fn series_pricing_is_admin_only_and_fee_rate_applies() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(1_000);
    let (x, _) = e.user(0);
    err_code(&e.set_series(&x, T0 + EX_IN, 3 * USD, 500), 2);
    let adm = e.admin.insecure_clone();
    err_code(&e.set_series(&adm, T0 + EX_IN, 3 * USD, 499), 10);
    e.set_series(&adm, T0 + EX_IN, 3 * USD, 1_500).unwrap();
    let (u, uta) = e.user(100);
    // 15% of $80 = $12
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, 12 * USD - 1, 1), 26);
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, 12 * USD, 1).unwrap();
}

#[test]
fn a_split_is_not_a_dividend_and_refunds_the_fee() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1).unwrap();
    let before = e.bal(&uta);
    e.warp(DAY);
    e.set_mult(2.0, 0, 2.0); // 2 for 1
    let (x, _) = e.user(0);
    // no price needed, it is not valued as a dividend
    e.warp(2 * 3_600);
    e.settle(&x, &u.pubkey(), uta, 1).unwrap();
    assert_eq!(e.bal(&uta) - before, FEE);
    let c = e.cover(&u.pubkey(), 1);
    assert_eq!(c[136], 2);
    assert_eq!(e.outstanding(), 0);
}

#[test]
fn a_scheduled_multiplier_change_blocks_new_covers() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    let at = e.now + 600;
    e.set_mult(1.0, at, 1.002);
    err_code(&e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 1), 31);
}

#[test]
fn a_prefunded_cover_address_cannot_block_a_buy() {
    let mut e = Env::new();
    e.init(3_600, 2_000);
    e.fund(100);
    let (u, uta) = e.user(100);
    let k = e.cover_key(&u.pubkey(), 9);
    e.svm.set_account(k, Account { lamports: 1_000_000, data: vec![], owner: sys(), executable: false, rent_epoch: 0 }).unwrap();
    e.buy(&u, uta, FLOOR, SHARES, 30 * DAY, FEE, 9).unwrap();
    assert_eq!(e.cover(&u.pubkey(), 9)[136], 0);
}
