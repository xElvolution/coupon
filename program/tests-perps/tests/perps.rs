//! LiteSVM tests for coupon_perps: the built .so, real Token-2022, mocked Pyth PriceUpdateV2 accounts.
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
const PYTH_RECEIVER: &str = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";
const DISC: [u8; 8] = [34, 241, 35, 99, 157, 126, 244, 205];
const USD: u64 = 1_000_000;
const T0: i64 = 1_790_000_000;
const MULT0: u64 = 1_000_000_000_000;

fn a(s: &str) -> Address {
    Address::from_str(s).unwrap()
}
fn tok() -> Address {
    a(TOKEN_2022)
}
fn sys() -> Address {
    Address::default()
}

struct Env {
    svm: LiteSVM,
    pid: Address,
    admin: Keypair,
    keeper: Keypair,
    usdc: Address,
    feed: [u8; 32],
    pyth: Address,
    market: Address,
    now: i64,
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

impl Env {
    fn new() -> Self {
        let mut svm = LiteSVM::new();
        let pid = a("FBwcLHjTVrhZZkyntCqDAEqe4mq6RrRBhYY3xuWbaLNg");
        let so = concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/coupon_perps.so");
        svm.add_program_from_file(pid, so).unwrap();
        let admin = Keypair::new();
        let keeper = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();
        svm.airdrop(&keeper.pubkey(), 10_000_000_000).unwrap();
        let t = tok();
        let usdc = CreateMint::new(&mut svm, &admin).decimals(6).token_program_id(&t).send().unwrap();
        let mut feed = [0u8; 32];
        feed[0] = 0x5a;
        feed[31] = 0x01;
        let pyth = Keypair::new().pubkey();
        let mut e = Env { svm, pid, admin, keeper, usdc, feed, pyth, market: Address::default(), now: T0 };
        e.set_clock(T0);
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
    /// write a PriceUpdateV2 with expo -8. `verified` false writes Partial verification.
    fn price_full(&mut self, key: Address, owner: Address, price_usd_1e6: u64, conf_1e6: u64, publish: i64, verified: bool) {
        let mut d = Vec::with_capacity(134);
        d.extend_from_slice(&DISC);
        d.extend_from_slice(&[7u8; 32]);
        if verified {
            d.push(1);
        } else {
            d.push(0);
            d.push(3);
        }
        d.extend_from_slice(&self.feed);
        d.extend_from_slice(&((price_usd_1e6 as i64) * 100).to_le_bytes());
        d.extend_from_slice(&(conf_1e6 * 100).to_le_bytes());
        d.extend_from_slice(&(-8i32).to_le_bytes());
        d.extend_from_slice(&publish.to_le_bytes());
        d.extend_from_slice(&(publish - 1).to_le_bytes());
        d.extend_from_slice(&((price_usd_1e6 as i64) * 100).to_le_bytes());
        d.extend_from_slice(&(conf_1e6 * 100).to_le_bytes());
        d.extend_from_slice(&1u64.to_le_bytes());
        d.resize(134, 0);
        self.svm.set_account(key, Account { lamports: 2_000_000, data: d, owner, executable: false, rent_epoch: 0 }).unwrap();
    }
    fn price(&mut self, p: u64, conf: u64) {
        let (k, n) = (self.pyth, self.now);
        self.price_full(k, a(PYTH_RECEIVER), p, conf, n, true);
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
        let t = tok();
        let mint = self.usdc;
        let ta = CreateAccount::new(&mut self.svm, &u, &mint).owner(&u.pubkey()).token_program_id(&t).send().unwrap();
        if usd > 0 {
            MintTo::new(&mut self.svm, &self.admin, &mint, &ta, usd * USD).token_program_id(&t).send().unwrap();
        }
        (u, ta)
    }
    fn lp_account(&mut self, u: &Keypair) -> Address {
        let t = tok();
        let lp = self.pda(&[b"lp"]);
        CreateAccount::new(&mut self.svm, u, &lp).owner(&u.pubkey()).token_program_id(&t).send().unwrap()
    }
    fn bal(&self, ta: &Address) -> u64 {
        let d = self.svm.get_account(ta).unwrap().data;
        u64::from_le_bytes(d[64..72].try_into().unwrap())
    }
    fn vault(&self) -> u64 {
        self.bal(&self.pda(&[b"vault"]))
    }

    fn params(open_fee: u16, liq_fee: u16, maint: u16, conf: u16, age: u32, fund: u32, paused: u8) -> Vec<u8> {
        let mut v = vec![];
        v.extend_from_slice(&open_fee.to_le_bytes());
        v.extend_from_slice(&liq_fee.to_le_bytes());
        v.extend_from_slice(&maint.to_le_bytes());
        v.extend_from_slice(&conf.to_le_bytes());
        v.extend_from_slice(&age.to_le_bytes());
        v.extend_from_slice(&fund.to_le_bytes());
        v.push(paused);
        v
    }
    /// fees 6 bps, liq fee 50 bps, maintenance 250 bps, conf cap 100 bps, 60 s staleness
    fn init(&mut self, fund_bps_hour: u32) {
        let mut d = vec![0u8];
        d.extend_from_slice(self.keeper.pubkey().as_ref());
        d.extend(Self::params(6, 50, 250, 100, 60, fund_bps_hour, 0));
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(self.admin.pubkey()), w(self.pda(&[b"config"])), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), w(self.pda(&[b"lp"])), r(self.usdc), r(tok()), r(sys())],
            data: d,
        };
        let admin = self.admin.insecure_clone();
        self.send(ix, &[&admin]).unwrap();
        let sym = *b"SPYx\0\0\0\0";
        self.market = self.pda(&[b"market", &sym]);
        let mut d = vec![1u8];
        d.extend_from_slice(&sym);
        d.extend_from_slice(&self.feed);
        d.push(20);
        d.extend_from_slice(&(1_000_000 * USD).to_le_bytes());
        d.extend_from_slice(&MULT0.to_le_bytes());
        let ix = Instruction { program_id: self.pid, accounts: vec![s(self.admin.pubkey()), w(self.pda(&[b"config"])), w(self.market), r(sys())], data: d };
        self.send(ix, &[&admin]).unwrap();
        self.price(500 * USD, 0);
    }
    fn lp_ix(&self, tag: u8, u: &Keypair, uta: Address, ulp: Address, amount: u64, min: u64) -> Instruction {
        let mut d = vec![tag];
        d.extend_from_slice(&amount.to_le_bytes());
        d.extend_from_slice(&min.to_le_bytes());
        Instruction {
            program_id: self.pid,
            accounts: vec![s(u.pubkey()), r(self.pda(&[b"config"])), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), w(self.pda(&[b"lp"])), r(self.usdc), w(uta), w(ulp), r(tok()), r(self.market), r(self.pyth)],
            data: d,
        }
    }
    fn pos_key(&self, u: &Address, side: u8) -> Address {
        self.pda(&[b"pos", self.market.as_ref(), u.as_ref(), &[side]])
    }
    fn open(&mut self, u: &Keypair, uta: Address, side: u8, size: u64, coll: u64) -> Result<Vec<String>, String> {
        let acceptable = if side == 0 { u64::MAX } else { 0 };
        self.open_px(u, uta, side, size, coll, acceptable)
    }
    fn open_px(&mut self, u: &Keypair, uta: Address, side: u8, size: u64, coll: u64, acceptable: u64) -> Result<Vec<String>, String> {
        let mut d = vec![5u8, side];
        d.extend_from_slice(&size.to_le_bytes());
        d.extend_from_slice(&coll.to_le_bytes());
        d.extend_from_slice(&acceptable.to_le_bytes());
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(u.pubkey()), w(self.pda(&[b"config"])), w(self.market), r(self.pyth), w(self.pos_key(&u.pubkey(), side)), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(uta), r(tok()), r(sys())],
            data: d,
        };
        self.send(ix, &[u])
    }
    fn close(&mut self, u: &Keypair, uta: Address, side: u8, size: u64) -> Result<Vec<String>, String> {
        let acceptable = if side == 0 { 0 } else { u64::MAX };
        let mut d = vec![6u8];
        d.extend_from_slice(&size.to_le_bytes());
        d.extend_from_slice(&acceptable.to_le_bytes());
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(u.pubkey()), w(self.pda(&[b"config"])), w(self.market), r(self.pyth), w(self.pos_key(&u.pubkey(), side)), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(uta), r(tok())],
            data: d,
        };
        self.send(ix, &[u])
    }
    fn collateral_ix(&mut self, add: bool, u: &Keypair, uta: Address, side: u8, amount: u64) -> Result<Vec<String>, String> {
        let pos = self.pos_key(&u.pubkey(), side);
        let accounts = if add {
            vec![s(u.pubkey()), w(self.pda(&[b"config"])), w(self.market), w(pos), w(self.pda(&[b"vault"])), r(self.usdc), w(uta), r(tok())]
        } else {
            vec![s(u.pubkey()), w(self.pda(&[b"config"])), w(self.market), r(self.pyth), w(pos), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(uta), r(tok())]
        };
        let mut d = vec![if add { 7u8 } else { 8u8 }];
        d.extend_from_slice(&amount.to_le_bytes());
        self.send(Instruction { program_id: self.pid, accounts, data: d }, &[u])
    }
    fn liquidate(&mut self, liq: &Keypair, liq_ta: Address, owner: &Address, owner_ta: Address, side: u8) -> Result<Vec<String>, String> {
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(liq.pubkey()), w(self.pda(&[b"config"])), w(self.market), r(self.pyth), w(self.pos_key(owner, side)), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(liq_ta), w(owner_ta), r(tok())],
            data: vec![9u8],
        };
        self.send(ix, &[liq])
    }
    fn order_key(&self, u: &Address, nonce: u64) -> Address {
        self.pda(&[b"order", u.as_ref(), &nonce.to_le_bytes()])
    }
    fn place(&mut self, u: &Keypair, uta: Address, nonce: u64, kind: u8, side: u8, trigger: u64, size: u64, coll: u64) -> Result<Vec<String>, String> {
        let mut d = vec![10u8];
        d.extend_from_slice(&nonce.to_le_bytes());
        d.push(kind);
        d.push(side);
        d.extend_from_slice(&trigger.to_le_bytes());
        d.extend_from_slice(&size.to_le_bytes());
        d.extend_from_slice(&coll.to_le_bytes());
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(u.pubkey()), w(self.pda(&[b"config"])), r(self.market), w(self.order_key(&u.pubkey(), nonce)), w(self.pos_key(&u.pubkey(), side)), w(self.pda(&[b"vault"])), r(self.usdc), w(uta), r(tok()), r(sys())],
            data: d,
        };
        self.send(ix, &[u])
    }
    fn cancel(&mut self, u: &Keypair, uta: Address, nonce: u64) -> Result<Vec<String>, String> {
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(u.pubkey()), w(self.pda(&[b"config"])), w(self.order_key(&u.pubkey(), nonce)), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(uta), r(tok())],
            data: vec![11u8],
        };
        self.send(ix, &[u])
    }
    fn execute(&mut self, owner: &Address, owner_ta: Address, nonce: u64, side: u8) -> Result<Vec<String>, String> {
        let k = self.keeper.insecure_clone();
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(k.pubkey()), w(self.pda(&[b"config"])), w(self.market), r(self.pyth), w(self.order_key(owner, nonce)), w(self.pos_key(owner, side)), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(owner_ta), w(*owner), r(tok())],
            data: vec![12u8],
        };
        self.send(ix, &[&k])
    }
    fn book_dividend(&mut self, signer: &Keypair, mult: u64) -> Result<Vec<String>, String> {
        let mut d = vec![14u8];
        d.extend_from_slice(&mult.to_le_bytes());
        let ix = Instruction { program_id: self.pid, accounts: vec![s(signer.pubkey()), r(self.pda(&[b"config"])), w(self.market)], data: d };
        self.send(ix, &[signer])
    }
    fn seed_pool(&mut self, usd: u64) -> (Keypair, Address, Address) {
        let (lp, lta) = self.user(usd);
        let llp = self.lp_account(&lp);
        let ix = self.lp_ix(3, &lp, lta, llp, usd * USD, 0);
        self.send(ix, &[&lp]).unwrap();
        (lp, lta, llp)
    }
    fn pos(&self, u: &Address, side: u8) -> (u64, u64, u64) {
        let d = self.svm.get_account(&self.pos_key(u, side)).unwrap().data;
        let g = |o: usize| u64::from_le_bytes(d[o..o + 8].try_into().unwrap());
        (g(73), g(81), g(89))
    }
    fn market_oi(&self) -> (u64, u64) {
        let d = self.svm.get_account(&self.market).unwrap().data;
        let g = |o: usize| u64::from_le_bytes(d[o..o + 8].try_into().unwrap());
        (g(57), g(73))
    }
    fn totals(&self) -> (u64, u64) {
        let d = self.svm.get_account(&self.pda(&[b"config"])).unwrap().data;
        let g = |o: usize| u64::from_le_bytes(d[o..o + 8].try_into().unwrap());
        (g(121), g(129))
    }
}

fn err_code(e: &Result<Vec<String>, String>, code: u32) {
    let s = e.as_ref().err().unwrap_or_else(|| panic!("expected error {code}, got Ok"));
    assert!(s.contains(&format!("Custom({code})")), "expected Custom({code}), got {s}");
}

#[test]
fn long_round_trip_pays_pnl_minus_fees() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    assert_eq!(e.bal(&uta), 1_000 * USD - 100 * USD - 600_000);
    let (size, units, coll) = e.pos(&u.pubkey(), 0);
    assert_eq!((size, units, coll), (1_000 * USD, 2 * USD, 100 * USD));
    assert_eq!(e.totals().0, 100 * USD);
    e.warp(30);
    e.price(550 * USD, 0);
    e.close(&u, uta, 0, 0).unwrap();
    assert_eq!(e.bal(&uta), 1_000 * USD - 600_000 + 100 * USD - 600_000);
    assert_eq!(e.pos(&u.pubkey(), 0), (0, 0, 0));
    assert_eq!(e.market_oi(), (0, 0));
    assert_eq!(e.totals(), (0, 0));
    assert_eq!(e.vault(), 100_000 * USD - 100 * USD + 1_200_000);
}

#[test]
fn short_profits_when_price_falls_and_fills_cross_confidence() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    e.price(500 * USD, 250_000);
    e.open(&u, uta, 1, 1_000 * USD, 200 * USD).unwrap();
    let (_, units, _) = e.pos(&u.pubkey(), 1);
    assert_eq!(units, (1_000u128 * USD as u128 * USD as u128 / 499_750_000) as u64);
    e.warp(10);
    e.price(450 * USD, 250_000);
    let before = e.bal(&uta);
    e.close(&u, uta, 1, 0).unwrap();
    let value = units as u128 * 450_250_000 / USD as u128;
    let pnl = 1_000 * USD as i128 - value as i128;
    let expect = 200 * USD as i128 + pnl - 600_000;
    assert_eq!(e.bal(&uta) - before, expect as u64);
    assert!(pnl > 99 * USD as i128);
}

#[test]
fn slippage_guard_rejects_bad_fill() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(10_000);
    let (u, uta) = e.user(1_000);
    let r = e.open_px(&u, uta, 0, 1_000 * USD, 100 * USD, 499 * USD);
    assert!(r.unwrap_err().contains("Custom("));
}

#[test]
fn leverage_capped_at_20x() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    err_code(&e.open(&u, uta, 0, 2_001 * USD, 100 * USD), 102);
    e.open(&u, uta, 0, 2_000 * USD, 100 * USD).unwrap();
    err_code(&e.collateral_ix(false, &u, uta, 0, 10 * USD), 102);
    e.collateral_ix(true, &u, uta, 0, 50 * USD).unwrap();
    assert_eq!(e.pos(&u.pubkey(), 0).2, 150 * USD);
    e.collateral_ix(false, &u, uta, 0, 40 * USD).unwrap();
    assert_eq!(e.pos(&u.pubkey(), 0).2, 110 * USD);
    assert_eq!(e.totals().0, 110 * USD);
}

#[test]
fn oracle_checks_stale_wide_unverified_and_fake_owner() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(10_000);
    let (u, uta) = e.user(1_000);
    let (k, n) = (e.pyth, e.now);
    e.price_full(k, a(PYTH_RECEIVER), 500 * USD, 0, n - 61, true);
    err_code(&e.open(&u, uta, 0, 100 * USD, 50 * USD), 100);
    e.price_full(k, a(PYTH_RECEIVER), 500 * USD, 6 * USD, n, true);
    err_code(&e.open(&u, uta, 0, 100 * USD, 50 * USD), 101);
    e.price_full(k, a(PYTH_RECEIVER), 500 * USD, 0, n, false);
    err_code(&e.open(&u, uta, 0, 100 * USD, 50 * USD), 110);
    let fake = Keypair::new().pubkey();
    e.price_full(fake, Keypair::new().pubkey(), 500 * USD, 0, n, true);
    e.pyth = fake;
    assert!(e.open(&u, uta, 0, 100 * USD, 50 * USD).is_err());
    e.pyth = k;
    e.price_full(k, a(PYTH_RECEIVER), 500 * USD, 0, n, true);
    e.open(&u, uta, 0, 100 * USD, 50 * USD).unwrap();
}

#[test]
fn skew_funding_charges_the_crowded_side() {
    let mut e = Env::new();
    e.init(10);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    let after_open = e.bal(&uta);
    e.warp(3600);
    e.price(500 * USD, 0);
    e.close(&u, uta, 0, 0).unwrap();
    assert_eq!(e.bal(&uta) - after_open, 100 * USD - 1_000_000 - 600_000);
}

#[test]
fn balanced_book_pays_no_skew_funding() {
    let mut e = Env::new();
    e.init(10);
    e.seed_pool(100_000);
    let (l, lta) = e.user(1_000);
    let (s_, sta) = e.user(1_000);
    e.open(&l, lta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.open(&s_, sta, 1, 1_000 * USD, 100 * USD).unwrap();
    e.warp(7200);
    e.price(500 * USD, 0);
    let b = e.bal(&lta);
    e.close(&l, lta, 0, 0).unwrap();
    assert_eq!(e.bal(&lta) - b, 100 * USD - 600_000);
}

#[test]
fn dividend_booking_pays_longs_and_charges_shorts() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (l, lta) = e.user(1_000);
    let (sh, sta) = e.user(1_000);
    e.open(&l, lta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.open(&sh, sta, 1, 1_000 * USD, 100 * USD).unwrap();
    let (rando, _) = e.user(0);
    assert!(e.book_dividend(&rando, MULT0 * 1005 / 1000).is_err());
    let k = e.keeper.insecure_clone();
    assert!(e.book_dividend(&k, MULT0 * 111 / 100).is_err());
    e.book_dividend(&k, MULT0 * 1005 / 1000).unwrap();
    assert!(e.book_dividend(&k, MULT0 * 1005 / 1000).is_err());
    e.warp(5);
    e.price(500 * USD, 0);
    let (bl, bs) = (e.bal(&lta), e.bal(&sta));
    e.close(&l, lta, 0, 0).unwrap();
    e.close(&sh, sta, 1, 0).unwrap();
    assert_eq!(e.bal(&lta) - bl, 100 * USD + 5 * USD - 600_000);
    assert_eq!(e.bal(&sta) - bs, 100 * USD - 5 * USD - 600_000);
}

#[test]
fn liquidation_below_maintenance() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let (liq, liq_ta) = e.user(0);
    e.open(&u, uta, 0, 2_000 * USD, 100 * USD).unwrap();
    let after_open = e.bal(&uta);
    e.warp(5);
    e.price(490 * USD, 0);
    err_code(&e.liquidate(&liq, liq_ta, &u.pubkey(), uta, 0), 104);
    e.warp(5);
    e.price(486_250_000, 0);
    e.liquidate(&liq, liq_ta, &u.pubkey(), uta, 0).unwrap();
    assert_eq!(e.bal(&liq_ta), 10 * USD);
    assert_eq!(e.bal(&uta) - after_open, 35 * USD);
    assert_eq!(e.pos(&u.pubkey(), 0).0, 0);
    assert_eq!(e.totals(), (0, 0));
}

#[test]
fn underwater_position_pays_nothing_and_pool_absorbs() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let (liq, liq_ta) = e.user(0);
    e.open(&u, uta, 0, 2_000 * USD, 100 * USD).unwrap();
    let after = e.bal(&uta);
    e.warp(5);
    e.price(470 * USD, 0);
    e.liquidate(&liq, liq_ta, &u.pubkey(), uta, 0).unwrap();
    assert_eq!(e.bal(&liq_ta), 0);
    assert_eq!(e.bal(&uta), after);
    assert_eq!(e.vault(), 100_000 * USD + 100 * USD + 1_200_000);
}

#[test]
fn limit_open_escrows_and_fills_only_when_triggered() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    e.place(&u, uta, 1, 0, 0, 480 * USD, 1_000 * USD, 100 * USD).unwrap();
    assert_eq!(e.bal(&uta), 1_000 * USD - 100 * USD - 600_000);
    assert_eq!(e.totals(), (0, 100 * USD + 600_000));
    err_code(&e.place(&u, uta, 2, 0, 0, 480 * USD, 2_200 * USD, 100 * USD), 102);
    err_code(&e.execute(&u.pubkey(), uta, 1, 0), 105);
    e.warp(5);
    e.price(479 * USD, 0);
    e.execute(&u.pubkey(), uta, 1, 0).unwrap();
    let (size, units, coll) = e.pos(&u.pubkey(), 0);
    assert_eq!((size, coll), (1_000 * USD, 100 * USD));
    assert_eq!(units, (1_000u128 * USD as u128 * USD as u128 / (479 * USD) as u128) as u64);
    assert_eq!(e.totals(), (100 * USD, 0));
    assert!(e.svm.get_account(&e.order_key(&u.pubkey(), 1)).map(|a| a.lamports == 0).unwrap_or(true));
}

#[test]
fn cancel_limit_refunds_escrow() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(10_000);
    let (u, uta) = e.user(1_000);
    e.place(&u, uta, 7, 0, 1, 520 * USD, 500 * USD, 50 * USD).unwrap();
    e.cancel(&u, uta, 7).unwrap();
    assert_eq!(e.bal(&uta), 1_000 * USD);
    assert_eq!(e.totals(), (0, 0));
}

#[test]
fn take_profit_and_stop_loss() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    err_code(&e.place(&u, uta, 1, 1, 1, 450 * USD, 0, 0), 109);
    e.place(&u, uta, 1, 1, 0, 550 * USD, 0, 0).unwrap();
    e.place(&u, uta, 2, 2, 0, 450 * USD, 0, 0).unwrap();
    err_code(&e.execute(&u.pubkey(), uta, 1, 0), 105);
    err_code(&e.execute(&u.pubkey(), uta, 2, 0), 105);
    e.warp(5);
    e.price(551 * USD, 0);
    let b = e.bal(&uta);
    e.execute(&u.pubkey(), uta, 1, 0).unwrap();
    assert_eq!(e.bal(&uta) - b, 100 * USD + 102 * USD - 600_000);
    e.warp(5);
    e.price(440 * USD, 0);
    e.execute(&u.pubkey(), uta, 2, 0).unwrap();
    assert_eq!(e.bal(&uta) - b, 100 * USD + 102 * USD - 600_000);
}

#[test]
fn partial_close_keeps_proportional_margin() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.warp(5);
    e.price(520 * USD, 0);
    let b = e.bal(&uta);
    e.close(&u, uta, 0, 400 * USD).unwrap();
    assert_eq!(e.bal(&uta) - b, 40 * USD + 16 * USD - 240_000);
    assert_eq!(e.pos(&u.pubkey(), 0), (600 * USD, 1_200_000, 60 * USD));
}

#[test]
fn lp_shares_track_nav_and_withdrawals_keep_reserves() {
    let mut e = Env::new();
    e.init(0);
    let (lp, lta, llp) = e.seed_pool(10_000);
    assert_eq!(e.bal(&llp), 10_000 * USD);
    let (u, uta) = e.user(1_000);
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.warp(5);
    e.price(475 * USD, 0);
    // the only LP cannot pull out the margin and the open interest buffer under an open position
    let ix = e.lp_ix(4, &lp, lta, llp, 10_000 * USD, 0);
    err_code(&e.send(ix, &[&lp]), 107);
    let (lp2, l2ta) = e.user(1_000);
    let l2lp = e.lp_account(&lp2);
    let ix = e.lp_ix(3, &lp2, l2ta, l2lp, 1_000 * USD, 0);
    e.send(ix, &[&lp2]).unwrap();
    let nav = 10_000 * USD as u128 + 50 * USD as u128 + 600_000;
    let expect = (1_000 * USD as u128 * 10_000 * USD as u128 / nav) as u64;
    assert_eq!(e.bal(&l2lp), expect);
    e.close(&u, uta, 0, 0).unwrap();
    let ix = e.lp_ix(4, &lp, lta, llp, 10_000 * USD, 0);
    e.send(ix, &[&lp]).unwrap();
    let total = 11_000 * USD as u128 + 50 * USD as u128 + 1_200_000;
    let supply = 10_000 * USD as u128 + expect as u128;
    assert_eq!(e.bal(&lta) as u128, 10_000 * USD as u128 * total / supply);
    assert!(e.bal(&lta) > 10_000 * USD);
}

#[test]
fn open_interest_cap() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(100_000);
    err_code(&e.open(&u, uta, 0, 1_000_001 * USD, 60_000 * USD), 103);
}

// ---------- security regressions ----------

fn set_params_ix(e: &Env, fund: u32, maint: u16, market: Option<(u8, u64)>) -> Instruction {
    let mut d = vec![2u8];
    d.extend_from_slice(e.keeper.pubkey().as_ref());
    d.extend(Env::params(6, 50, maint, 100, 60, fund, 0));
    let mut accounts = vec![s(e.admin.pubkey()), w(e.pda(&[b"config"]))];
    if let Some((lev, oi)) = market {
        d.push(lev);
        d.extend_from_slice(&oi.to_le_bytes());
        accounts.push(w(e.market));
    }
    Instruction { program_id: e.pid, accounts, data: d }
}

#[test]
fn prefunded_position_address_cannot_block_opening() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    // a griefer sends lamports to the victim's future position PDA
    let pos = e.pos_key(&u.pubkey(), 0);
    e.svm.airdrop(&pos, 1_000_000).unwrap();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    assert_eq!(e.pos(&u.pubkey(), 0), (1_000 * USD, 2 * USD, 100 * USD));
}

#[test]
fn older_pyth_print_is_rejected_after_a_newer_one() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.warp(30);
    // a verified print from 20 s before the open is still inside max_age but older than the open
    let (k, n) = (e.pyth, e.now);
    e.price_full(k, a(PYTH_RECEIVER), 600 * USD, 0, n - 50, true);
    err_code(&e.close(&u, uta, 0, 0), 100);
    e.price(500 * USD, 0);
    e.close(&u, uta, 0, 0).unwrap();
}

#[test]
fn owner_cannot_block_liquidation_by_closing_their_usdc_account() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let (liq, liq_ta) = e.user(0);
    e.open(&u, uta, 0, 2_000 * USD, 100 * USD).unwrap();
    e.warp(5);
    e.price(486_250_000, 0);
    // the owner's USDC account no longer exists (closed): the liquidation still goes through
    let gone = Keypair::new().pubkey();
    e.liquidate(&liq, liq_ta, &u.pubkey(), gone, 0).unwrap();
    assert_eq!(e.bal(&liq_ta), 10 * USD);
    // the owner's 35 USD stays as margin in the empty position and is withdrawable
    assert_eq!(e.pos(&u.pubkey(), 0), (0, 0, 35 * USD));
    assert_eq!(e.totals(), (35 * USD, 0));
    let b = e.bal(&uta);
    e.collateral_ix(false, &u, uta, 0, 35 * USD).unwrap();
    assert_eq!(e.bal(&uta) - b, 35 * USD);
    assert_eq!(e.totals(), (0, 0));
}

#[test]
fn old_take_profit_does_not_fire_on_a_new_position() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.place(&u, uta, 7, 1, 0, 510 * USD, 0, 0).unwrap();
    e.warp(5);
    e.price(500 * USD, 0);
    e.close(&u, uta, 0, 0).unwrap();
    e.warp(5);
    e.price(500 * USD, 0);
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.warp(5);
    e.price(520 * USD, 0);
    // the trigger is met, but the order belonged to the closed position: it is dropped, not filled
    e.execute(&u.pubkey(), uta, 7, 0).unwrap();
    assert_eq!(e.pos(&u.pubkey(), 0).0, 1_000 * USD);
    assert!(e.svm.get_account(&e.order_key(&u.pubkey(), 7)).map(|a| a.lamports).unwrap_or(0) == 0);
}

#[test]
fn stock_perps_are_reduce_only_outside_the_us_session() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    e.open(&u, uta, 0, 1_000 * USD, 200 * USD).unwrap();
    // Saturday
    e.set_clock(T0 + 5 * 86_400);
    e.price(500 * USD, 0);
    err_code(&e.open(&u, uta, 0, 100 * USD, 50 * USD), 111);
    err_code(&e.collateral_ix(false, &u, uta, 0, 10 * USD), 111);
    e.collateral_ix(true, &u, uta, 0, 10 * USD).unwrap();
    e.close(&u, uta, 0, 0).unwrap();
}

#[test]
fn lp_supply_cannot_be_walked_down_to_dust() {
    let mut e = Env::new();
    e.init(0);
    let (lp, lta) = e.user(10_000);
    let llp = e.lp_account(&lp);
    // a first deposit below 1 LP is refused
    let ix = e.lp_ix(3, &lp, lta, llp, 999_999, 0);
    err_code(&e.send(ix, &[&lp]), 107);
    let ix = e.lp_ix(3, &lp, lta, llp, 10_000 * USD, 0);
    e.send(ix, &[&lp]).unwrap();
    // leaving 1 LP unit behind (the inflation setup) is refused; a full exit is fine
    let ix = e.lp_ix(4, &lp, lta, llp, 10_000 * USD - 1, 0);
    err_code(&e.send(ix, &[&lp]), 107);
    let ix = e.lp_ix(4, &lp, lta, llp, 10_000 * USD, 0);
    e.send(ix, &[&lp]).unwrap();
}

#[test]
fn risk_params_are_bounded() {
    let mut e = Env::new();
    e.init(0);
    let admin = e.admin.insecure_clone();
    // funding of 10%/h overflows nothing but is far outside any sane band
    let ix = set_params_ix(&e, 1_000, 250, None);
    err_code(&e.send(ix, &[&admin]), 112);
    // maintenance 6% with 20x leverage (5% initial margin) would liquidate at open
    let ix = set_params_ix(&e, 10, 600, Some((20, 1_000_000 * USD)));
    err_code(&e.send(ix, &[&admin]), 112);
    let ix = set_params_ix(&e, 10, 250, Some((20, 1_000_000 * USD)));
    e.send(ix, &[&admin]).unwrap();
}

/// a Token-2022 mint account carrying only the ScaledUiAmount extension, as the program reads it
fn scaled_mint(e: &mut Env, mult: f64) -> Address {
    let k = Keypair::new().pubkey();
    let mut d = vec![0u8; 165];
    d[44] = 8;
    d[45] = 1;
    d.push(1);
    d.extend_from_slice(&25u16.to_le_bytes());
    d.extend_from_slice(&56u16.to_le_bytes());
    d.extend_from_slice(&[9u8; 32]);
    d.extend_from_slice(&mult.to_le_bytes());
    d.extend_from_slice(&0i64.to_le_bytes());
    d.extend_from_slice(&mult.to_le_bytes());
    e.svm.set_account(k, Account { lamports: 10_000_000, data: d, owner: tok(), executable: false, rent_epoch: 0 }).unwrap();
    k
}

#[test]
fn bound_market_books_no_more_than_the_mint_multiplier() {
    let mut e = Env::new();
    e.init(0);
    let x = scaled_mint(&mut e, 1.003);
    let admin = e.admin.insecure_clone();
    let ix = Instruction { program_id: e.pid, accounts: vec![s(admin.pubkey()), r(e.pda(&[b"config"])), w(e.market), r(x), r(sys())], data: vec![15u8] };
    e.send(ix, &[&admin]).unwrap();
    let k = e.keeper.insecure_clone();
    let book = |e: &mut Env, mult: u64, with_mint: bool| {
        let mut d = vec![14u8];
        d.extend_from_slice(&mult.to_le_bytes());
        let mut accounts = vec![s(k.pubkey()), r(e.pda(&[b"config"])), w(e.market)];
        if with_mint {
            accounts.push(r(x));
        }
        let ix = Instruction { program_id: e.pid, accounts, data: d };
        e.send(ix, &[&k])
    };
    // a leaked keeper key can no longer book a step the mint never made
    err_code(&book(&mut e, MULT0 * 1_050 / 1_000, true), 10);
    assert!(book(&mut e, MULT0 * 1_003 / 1_000, false).is_err());
    book(&mut e, MULT0 * 1_003 / 1_000, true).unwrap();
}

// ---------- order management: one cancels the other, epochs, trailing stops, limit close, edits ----------
const TP: u8 = 1;
const SL: u8 = 2;
const TRAIL: u8 = 3;
const LCLOSE: u8 = 4;

impl Env {
    fn lamports(&self, k: &Address) -> u64 {
        self.svm.get_account(k).map(|a| a.lamports).unwrap_or(0)
    }
    fn gone(&self, k: &Address) -> bool {
        self.svm.get_account(k).map(|a| a.lamports == 0).unwrap_or(true)
    }
    #[allow(clippy::too_many_arguments)]
    fn place_x(&mut self, u: &Keypair, uta: Address, nonce: u64, kind: u8, side: u8, trigger: u64, size: u64, dist: u64, bps: u16) -> Result<Vec<String>, String> {
        let mut d = vec![10u8];
        d.extend_from_slice(&nonce.to_le_bytes());
        d.push(kind);
        d.push(side);
        d.extend_from_slice(&trigger.to_le_bytes());
        d.extend_from_slice(&size.to_le_bytes());
        d.extend_from_slice(&0u64.to_le_bytes());
        d.extend_from_slice(&dist.to_le_bytes());
        d.extend_from_slice(&bps.to_le_bytes());
        let ix = Instruction {
            program_id: self.pid,
            accounts: vec![s(u.pubkey()), w(self.pda(&[b"config"])), r(self.market), w(self.order_key(&u.pubkey(), nonce)), w(self.pos_key(&u.pubkey(), side)), w(self.pda(&[b"vault"])), r(self.usdc), w(uta), r(tok()), r(sys()), r(self.pyth)],
            data: d,
        };
        self.send(ix, &[u])
    }
    fn execute_with(&mut self, owner: &Address, owner_ta: Address, nonce: u64, side: u8, siblings: &[u64]) -> Result<Vec<String>, String> {
        let k = self.keeper.insecure_clone();
        let mut accounts = vec![s(k.pubkey()), w(self.pda(&[b"config"])), w(self.market), r(self.pyth), w(self.order_key(owner, nonce)), w(self.pos_key(owner, side)), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(owner_ta), w(*owner), r(tok())];
        accounts.extend(siblings.iter().map(|n| w(self.order_key(owner, *n))));
        self.send(Instruction { program_id: self.pid, accounts, data: vec![12u8] }, &[&k])
    }
    fn close_with(&mut self, u: &Keypair, uta: Address, side: u8, size: u64, orders: &[u64]) -> Result<Vec<String>, String> {
        let acceptable = if side == 0 { 0 } else { u64::MAX };
        let mut d = vec![6u8];
        d.extend_from_slice(&size.to_le_bytes());
        d.extend_from_slice(&acceptable.to_le_bytes());
        let mut accounts = vec![s(u.pubkey()), w(self.pda(&[b"config"])), w(self.market), r(self.pyth), w(self.pos_key(&u.pubkey(), side)), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(uta), r(tok())];
        accounts.extend(orders.iter().map(|n| w(self.order_key(&u.pubkey(), *n))));
        self.send(Instruction { program_id: self.pid, accounts, data: d }, &[u])
    }
    fn liquidate_with(&mut self, liq: &Keypair, liq_ta: Address, owner: &Address, owner_ta: Address, side: u8, orders: &[u64]) -> Result<Vec<String>, String> {
        let mut accounts = vec![s(liq.pubkey()), w(self.pda(&[b"config"])), w(self.market), r(self.pyth), w(self.pos_key(owner, side)), r(self.pda(&[b"auth"])), w(self.pda(&[b"vault"])), r(self.usdc), w(liq_ta), w(owner_ta), r(tok()), w(*owner)];
        accounts.extend(orders.iter().map(|n| w(self.order_key(owner, *n))));
        self.send(Instruction { program_id: self.pid, accounts, data: vec![9u8] }, &[liq])
    }
    fn update_trail(&mut self, owner: &Address, nonce: u64) -> Result<Vec<String>, String> {
        let k = self.keeper.insecure_clone();
        let ix = Instruction { program_id: self.pid, accounts: vec![s(k.pubkey()), r(self.pda(&[b"config"])), w(self.market), r(self.pyth), w(self.order_key(owner, nonce))], data: vec![16u8] };
        self.send(ix, &[&k])
    }
    fn prune(&mut self, owner: &Address, nonce: u64, side: u8) -> Result<Vec<String>, String> {
        let k = self.keeper.insecure_clone();
        let ix = Instruction { program_id: self.pid, accounts: vec![s(k.pubkey()), w(self.order_key(owner, nonce)), r(self.pos_key(owner, side)), w(*owner)], data: vec![17u8] };
        self.send(ix, &[&k])
    }
    fn edit(&mut self, u: &Keypair, owner: &Address, nonce: u64, trigger: u64, size: u64, trail: Option<(u64, u16)>) -> Result<Vec<String>, String> {
        let mut d = vec![18u8];
        d.extend_from_slice(&trigger.to_le_bytes());
        d.extend_from_slice(&size.to_le_bytes());
        let mut accounts = vec![s(u.pubkey()), w(self.order_key(owner, nonce))];
        if let Some((dist, bps)) = trail {
            d.extend_from_slice(&dist.to_le_bytes());
            d.extend_from_slice(&bps.to_le_bytes());
            accounts.extend([r(self.pda(&[b"config"])), r(self.market), r(self.pyth)]);
        }
        self.send(Instruction { program_id: self.pid, accounts, data: d }, &[u])
    }
    /// (trigger, size, epoch, flags, hwm) of an order
    fn order(&self, owner: &Address, nonce: u64) -> (u64, u64, u64, u8, u64) {
        let d = self.svm.get_account(&self.order_key(owner, nonce)).unwrap().data;
        let g = |o: usize| u64::from_le_bytes(d[o..o + 8].try_into().unwrap());
        (g(74), g(82), g(122), d[130], g(141))
    }
    fn pos_epoch(&self, u: &Address, side: u8) -> u64 {
        let d = self.svm.get_account(&self.pos_key(u, side)).unwrap().data;
        u64::from_le_bytes(d[122..130].try_into().unwrap())
    }
    fn at(&mut self, px: u64) {
        self.warp(5);
        self.price(px, 0);
    }
}

#[test]
fn take_profit_fill_cancels_the_stop_loss_and_refunds_its_rent() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.place(&u, uta, 1, TP, 0, 550 * USD, 0, 0).unwrap();
    e.place(&u, uta, 2, SL, 0, 450 * USD, 0, 0).unwrap();
    let rent_sl = e.lamports(&e.order_key(&o, 2));
    let rent_tp = e.lamports(&e.order_key(&o, 1));
    assert!(rent_sl > 0);
    e.at(551 * USD);
    let before = e.lamports(&o);
    e.execute_with(&o, uta, 1, 0, &[2]).unwrap();
    assert!(e.gone(&e.order_key(&o, 1)) && e.gone(&e.order_key(&o, 2)), "both orders closed");
    assert_eq!(e.lamports(&o) - before, rent_sl + rent_tp, "both rents back to the owner");
    assert_eq!(e.pos(&o, 0).0, 0);
}

#[test]
fn stop_loss_fill_cancels_the_take_profit() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 1, 1_000 * USD, 100 * USD).unwrap();
    e.place(&u, uta, 1, TP, 1, 450 * USD, 0, 0).unwrap();
    e.place(&u, uta, 2, SL, 1, 530 * USD, 0, 0).unwrap();
    e.at(531 * USD);
    e.execute_with(&o, uta, 2, 1, &[1]).unwrap();
    assert!(e.gone(&e.order_key(&o, 1)) && e.gone(&e.order_key(&o, 2)));
    assert_eq!(e.pos(&o, 1).0, 0);
}

#[test]
fn partial_take_profits_keep_the_stop_until_the_position_is_flat() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.place(&u, uta, 1, TP, 0, 520 * USD, 500 * USD, 0).unwrap();
    e.place(&u, uta, 2, TP, 0, 540 * USD, 0, 0).unwrap();
    e.place(&u, uta, 3, SL, 0, 480 * USD, 0, 0).unwrap();
    e.at(521 * USD);
    e.execute_with(&o, uta, 1, 0, &[2, 3]).unwrap();
    assert_eq!(e.pos(&o, 0).0, 500 * USD, "half closed");
    assert!(!e.gone(&e.order_key(&o, 2)) && !e.gone(&e.order_key(&o, 3)), "siblings stay while the position is open");
    e.at(541 * USD);
    e.execute_with(&o, uta, 2, 0, &[3]).unwrap();
    assert_eq!(e.pos(&o, 0).0, 0);
    assert!(e.gone(&e.order_key(&o, 3)), "stop cancelled once flat");
}

#[test]
fn manual_close_cancels_protection_orders_but_partial_close_keeps_them() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.place(&u, uta, 1, TP, 0, 550 * USD, 0, 0).unwrap();
    e.place(&u, uta, 2, SL, 0, 450 * USD, 0, 0).unwrap();
    e.close_with(&u, uta, 0, 400 * USD, &[1, 2]).unwrap();
    assert!(!e.gone(&e.order_key(&o, 1)), "partial close keeps orders");
    let before = e.lamports(&o);
    let rents = e.lamports(&e.order_key(&o, 1)) + e.lamports(&e.order_key(&o, 2));
    e.close_with(&u, uta, 0, 0, &[1, 2]).unwrap();
    assert!(e.gone(&e.order_key(&o, 1)) && e.gone(&e.order_key(&o, 2)));
    assert_eq!(e.lamports(&o) + 5_000, before + rents, "rent back, minus the transaction fee");
}

#[test]
fn liquidation_cancels_protection_orders_and_refuses_foreign_ones() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let (liq, liq_ta) = e.user(0);
    let o = u.pubkey();
    e.open(&u, uta, 0, 2_000 * USD, 100 * USD).unwrap();
    e.place(&u, uta, 1, TP, 0, 600 * USD, 0, 0).unwrap();
    e.place(&u, uta, 2, SL, 0, 470 * USD, 0, 0).unwrap();
    e.at(486_250_000);
    let before = e.lamports(&o);
    let rents = e.lamports(&e.order_key(&o, 1)) + e.lamports(&e.order_key(&o, 2));
    e.liquidate_with(&liq, liq_ta, &o, uta, 0, &[1, 2]).unwrap();
    assert!(e.gone(&e.order_key(&o, 1)) && e.gone(&e.order_key(&o, 2)));
    assert_eq!(e.lamports(&o) - before, rents);
    // another trader's order cannot be closed through this position
    e.at(500 * USD);
    let (v, vta) = e.user(1_000);
    e.open(&v, vta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.place(&v, vta, 9, TP, 0, 600 * USD, 0, 0).unwrap();
    e.open(&u, uta, 0, 2_000 * USD, 100 * USD).unwrap();
    e.at(470 * USD);
    let mut accounts = vec![s(liq.pubkey()), w(e.pda(&[b"config"])), w(e.market), r(e.pyth), w(e.pos_key(&o, 0)), r(e.pda(&[b"auth"])), w(e.pda(&[b"vault"])), r(e.usdc), w(liq_ta), w(uta), r(tok()), w(o)];
    accounts.push(w(e.order_key(&v.pubkey(), 9)));
    let pid = e.pid;
    err_code(&e.send(Instruction { program_id: pid, accounts, data: vec![9u8] }, &[&liq]), 1);
}

#[test]
fn stale_orders_never_close_a_new_position() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    let ep = e.pos_epoch(&o, 0);
    e.place(&u, uta, 1, TP, 0, 550 * USD, 0, 0).unwrap();
    e.place(&u, uta, 2, SL, 0, 450 * USD, 0, 0).unwrap();
    assert_eq!(e.order(&o, 1).2, ep);
    // closed without passing the orders (an older client), then a new position opens
    e.close(&u, uta, 0, 0).unwrap();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    assert_eq!(e.pos_epoch(&o, 0), ep + 1);
    // the old take profit triggers but only drops itself; the new position is untouched
    e.at(560 * USD);
    e.execute_with(&o, uta, 1, 0, &[]).unwrap();
    assert!(e.gone(&e.order_key(&o, 1)));
    assert_eq!(e.pos(&o, 0).0, 1_000 * USD, "new position not closed");
    // anyone can prune the old stop loss, rent to the owner
    let before = e.lamports(&o);
    let rent = e.lamports(&e.order_key(&o, 2));
    e.prune(&o, 2, 0).unwrap();
    assert_eq!(e.lamports(&o) - before, rent);
    // a live order cannot be pruned
    e.place(&u, uta, 3, SL, 0, 450 * USD, 0, 0).unwrap();
    err_code(&e.prune(&o, 3, 0), 109);
}

#[test]
fn trailing_stop_follows_the_high_water_mark() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    err_code(&e.place_x(&u, uta, 1, TRAIL, 0, 0, 0, 0, 0), 109);
    err_code(&e.place_x(&u, uta, 1, TRAIL, 0, 0, 0, 0, 6_000), 109);
    e.place_x(&u, uta, 1, TRAIL, 0, 0, 0, 0, 200).unwrap();
    assert_eq!(e.order(&o, 1).4, 500 * USD, "starts at the current price");
    e.at(520 * USD);
    e.update_trail(&o, 1).unwrap();
    assert_eq!(e.order(&o, 1).4, 520 * USD);
    e.at(510 * USD);
    err_code(&e.update_trail(&o, 1), 105);
    err_code(&e.execute_with(&o, uta, 1, 0, &[]), 105);
    e.at(509 * USD);
    e.execute_with(&o, uta, 1, 0, &[]).unwrap();
    assert_eq!(e.pos(&o, 0).0, 0);
}

#[test]
fn trailing_stop_by_distance_with_activation_for_a_short() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 1, 1_000 * USD, 100 * USD).unwrap();
    e.place_x(&u, uta, 1, TRAIL, 1, 490 * USD, 0, 5 * USD, 0).unwrap();
    assert_eq!(e.order(&o, 1).4, 0, "not active yet");
    e.at(510 * USD);
    err_code(&e.execute_with(&o, uta, 1, 1, &[]), 105);
    e.at(488 * USD);
    e.update_trail(&o, 1).unwrap();
    e.at(480 * USD);
    e.update_trail(&o, 1).unwrap();
    assert_eq!(e.order(&o, 1).4, 480 * USD);
    e.at(484 * USD);
    err_code(&e.execute_with(&o, uta, 1, 1, &[]), 105);
    e.at(485 * USD);
    e.execute_with(&o, uta, 1, 1, &[]).unwrap();
    assert_eq!(e.pos(&o, 1).0, 0);
}

#[test]
fn limit_close_fills_only_at_the_price_or_better() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.place(&u, uta, 1, LCLOSE, 0, 510 * USD, 600 * USD, 0).unwrap();
    e.warp(5);
    e.price(511 * USD, 2 * USD);
    err_code(&e.execute_with(&o, uta, 1, 0, &[]), 105);
    e.warp(5);
    e.price(512 * USD, USD);
    e.execute_with(&o, uta, 1, 0, &[]).unwrap();
    assert_eq!(e.pos(&o, 0).0, 400 * USD, "reduce only: closed 600 of 1,000");
}

#[test]
fn edit_moves_trigger_and_size_owner_only() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let (x, _) = e.user(0);
    let o = u.pubkey();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.place(&u, uta, 1, TP, 0, 550 * USD, 0, 0).unwrap();
    e.edit(&u, &o, 1, 530 * USD, 500 * USD, None).unwrap();
    assert_eq!((e.order(&o, 1).0, e.order(&o, 1).1), (530 * USD, 500 * USD));
    err_code(&e.edit(&x, &o, 1, 600 * USD, 0, None), 1);
    err_code(&e.edit(&u, &o, 1, 0, 0, None), 109);
    e.place_x(&u, uta, 2, TRAIL, 0, 0, 0, 0, 300).unwrap();
    e.at(520 * USD);
    e.edit(&u, &o, 2, 0, 0, Some((0, 100))).unwrap();
    assert_eq!(e.order(&o, 2).4, 520 * USD, "new distance restarts the mark at the current price");
    e.place(&u, uta, 3, 0, 0, 480 * USD, 500 * USD, 50 * USD).unwrap();
    let esc = e.totals().1;
    e.edit(&u, &o, 3, 470 * USD, 999 * USD, None).unwrap();
    assert_eq!((e.order(&o, 3).0, e.order(&o, 3).1), (470 * USD, 500 * USD), "limit open: trigger only");
    assert_eq!(e.totals().1, esc);
}

#[test]
fn older_position_accounts_grow_to_hold_the_epoch() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    let k = e.pos_key(&o, 0);
    let mut acc = e.svm.get_account(&k).unwrap();
    acc.data.truncate(122);
    acc.lamports = 1_740_000;
    e.svm.set_account(k, acc).unwrap();
    e.place(&u, uta, 1, SL, 0, 450 * USD, 0, 0).unwrap();
    assert_eq!(e.svm.get_account(&k).unwrap().data.len(), 130);
    assert_eq!(e.pos(&o, 0).0, 1_000 * USD);
    e.at(449 * USD);
    e.execute_with(&o, uta, 1, 0, &[]).unwrap();
    assert_eq!(e.pos(&o, 0).0, 0);
}

#[test]
fn trailing_mark_only_moves_on_the_newest_print() {
    let mut e = Env::new();
    e.init(0);
    e.seed_pool(100_000);
    let (u, uta) = e.user(1_000);
    let o = u.pubkey();
    e.open(&u, uta, 0, 1_000 * USD, 100 * USD).unwrap();
    e.place_x(&u, uta, 1, TRAIL, 0, 0, 0, 0, 200).unwrap();
    e.warp(30);
    e.at(505 * USD);
    e.update_trail(&o, 1).unwrap();
    assert_eq!(e.order(&o, 1).4, 505 * USD);
    // a cherry picked print still inside max_age but older than the last mark cannot lift the high water mark
    let (k, n) = (e.pyth, e.now);
    e.price_full(k, a(PYTH_RECEIVER), 560 * USD, 0, n - 20, true);
    err_code(&e.update_trail(&o, 1), 100);
    assert_eq!(e.order(&o, 1).4, 505 * USD, "high water mark unchanged");
    // nor can it fire the stop
    e.price_full(k, a(PYTH_RECEIVER), 400 * USD, 0, n - 20, true);
    err_code(&e.execute_with(&o, uta, 1, 0, &[]), 100);
    e.warp(5);
    e.at(530 * USD);
    e.update_trail(&o, 1).unwrap();
    assert_eq!(e.order(&o, 1).4, 530 * USD);
}
