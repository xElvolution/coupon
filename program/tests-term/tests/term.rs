//! LiteSVM fork tests for coupon_term: the built program, the deployed coupon_vault dumped from
//! devnet and the live AAPLx coupon (d) market accounts, so every d transfer runs the real
//! Token-2022 transfer hook.
use base64::Engine;
use litesvm::LiteSVM;
use litesvm_token::{CreateAccount, CreateMint};
use solana_account::Account;
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;
use std::str::FromStr;

const TOKEN_2022: &str = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const VAULT_ID: &str = "9Q2QA1TmocSh7rDZWn8kxWGpoJHrxjDRV8NLxw2tVoVe";
const TERM_ID: &str = "9ySvwUnaS63yth22GucnB4fLYzr9KsAqugxP7SioeNG7";
const USD: u64 = 1_000_000;
const TOK: u64 = 100_000_000;
const DAY: i64 = 86_400;
const NOW: i64 = 1_796_400_000; // 2026-12-04
const FX: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures");

fn a(s: &str) -> Address { Address::from_str(s).unwrap() }
fn tok() -> Address { a(TOKEN_2022) }
fn sys() -> Address { Address::default() }
fn w(k: Address) -> AccountMeta { AccountMeta::new(k, false) }
fn r(k: Address) -> AccountMeta { AccountMeta::new_readonly(k, false) }
fn s(k: Address) -> AccountMeta { AccountMeta::new(k, true) }
fn cu() -> Instruction {
    let mut d = vec![2u8];
    d.extend_from_slice(&1_400_000u32.to_le_bytes());
    Instruction { program_id: a("ComputeBudget111111111111111111111111111111"), accounts: vec![], data: d }
}
fn tpda(seeds: &[&[u8]]) -> Address { Address::find_program_address(seeds, &a(TERM_ID)).0 }
fn vpda(seeds: &[&[u8]]) -> Address { Address::find_program_address(seeds, &a(VAULT_ID)).0 }
fn ata(owner: &Address, mint: &Address) -> Address {
    Address::find_program_address(&[owner.as_ref(), tok().as_ref(), mint.as_ref()], &a("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")).0
}
fn le(v: &[u64]) -> Vec<u8> { v.iter().flat_map(|x| x.to_le_bytes()).collect() }

fn fixture(name: &str) -> (Address, Account) {
    let j: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(format!("{FX}/{name}.json")).unwrap()).unwrap();
    let acc = &j["account"];
    let data = base64::engine::general_purpose::STANDARD.decode(acc["data"][0].as_str().unwrap()).unwrap();
    (a(j["pubkey"].as_str().unwrap()), Account { lamports: acc["lamports"].as_u64().unwrap(), data, owner: a(acc["owner"].as_str().unwrap()), executable: false, rent_epoch: 0 })
}

struct Env { svm: LiteSVM, admin: Keypair, vm: Address, x: Address, p: Address, d: Address, usdc: Address, metas: Address, payer: Address, vault_x: Address, auth: Address, vcfg: Address,
             pool: Address, pool_d: Address, pool_u: Address, pool_x: Address, lp: Address }
struct User { kp: Keypair, d: Address, u: Address, lp: Address, x: Address }

impl Env {
    fn at(now: i64) -> Self {
        let mut svm = LiteSVM::new();
        svm.add_program_from_file(a(VAULT_ID), format!("{FX}/coupon_vault.so")).unwrap();
        svm.add_program_from_file(a(TERM_ID), concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/coupon_term.so")).unwrap();
        let mut c: Clock = svm.get_sysvar();
        c.unix_timestamp = now;
        svm.set_sysvar(&c);
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();
        let mut put = |n: &str| { let (k, acc) = fixture(n); svm.set_account(k, acc).unwrap(); k };
        let (vcfg, vm, x, p, d, usdc, metas, payer, vault_x) = (put("vault_config"), put("vault_market"), put("x_mint"), put("p_mint"), put("d_mint"), put("usdc_mint"), put("metas"), put("rent_payer"), put("vault_x"));
        // the test admin replays dividends: make it coupon_vault's admin (config: tag, admin, bump)
        let mut cfg = svm.get_account(&vcfg).unwrap();
        cfg.data[8..40].copy_from_slice(admin.pubkey().as_ref());
        svm.set_account(vcfg, cfg).unwrap();
        let pool = tpda(&[b"tpool", d.as_ref()]);
        let lp = CreateMint::new(&mut svm, &admin).authority(&pool).decimals(8).token_program_id(&tok()).send().unwrap();
        let mut e = Env { svm, admin, vm, x, p, d, usdc, metas, payer, vault_x, auth: vpda(&[b"auth"]), vcfg, pool, pool_d: Address::default(), pool_u: Address::default(), pool_x: Address::default(), lp };
        // the pool's reserves are its associated token accounts (the program requires it)
        e.pool_d = e.clone_ta_at("d_template", pool, 0, ata(&pool, &d));
        e.pool_u = e.clone_ta_at("usdc_template", pool, 0, ata(&pool, &usdc));
        e.pool_x = e.clone_ta_at("x_template", pool, 0, ata(&pool, &x));
        let ad = e.admin.insecure_clone();
        e.send(vec![Instruction { program_id: a(TERM_ID), accounts: vec![s(ad.pubkey()), w(tpda(&[b"config"])), r(e.usdc), r(sys())], data: vec![0] }], &[&ad]).unwrap();
        e
    }
    /// a token account cloned from a devnet template (keeps Token-2022 extensions, e.g. the hook flag)
    fn clone_ta(&mut self, template: &str, owner: Address, amount: u64) -> Address {
        self.clone_ta_at(template, owner, amount, Keypair::new().pubkey())
    }
    fn clone_ta_at(&mut self, template: &str, owner: Address, amount: u64, k: Address) -> Address {
        let (_, mut acc) = fixture(template);
        acc.data[32..64].copy_from_slice(owner.as_ref());
        acc.data[64..72].copy_from_slice(&amount.to_le_bytes());
        self.svm.set_account(k, acc).unwrap();
        k
    }
    fn user(&mut self, d: u64, usdc: u64) -> User {
        let kp = Keypair::new();
        self.svm.airdrop(&kp.pubkey(), 10_000_000_000).unwrap();
        let o = kp.pubkey();
        let ad = self.admin.insecure_clone();
        let lp = CreateAccount::new(&mut self.svm, &ad, &self.lp).owner(&o).token_program_id(&tok()).send().unwrap();
        User { d: self.clone_ta("d_template", o, d), u: self.clone_ta("usdc_template", o, usdc), x: self.clone_ta("x_template", o, 0), lp, kp }
    }
    fn send(&mut self, ixs: Vec<Instruction>, signers: &[&Keypair]) -> Result<Vec<String>, String> {
        let mut all = vec![cu()];
        all.extend(ixs);
        self.svm.expire_blockhash();
        let tx = Transaction::new_signed_with_payer(&all, Some(&signers[0].pubkey()), signers, self.svm.latest_blockhash());
        self.svm.send_transaction(tx).map(|m| m.logs).map_err(|e| format!("{:?}\n{}", e.err, e.meta.logs.join("\n")))
    }
    fn hook(&self, accts: &[Address]) -> Vec<AccountMeta> {
        let mut v = vec![r(self.metas), w(self.vm), r(self.x)];
        v.extend(accts.iter().map(|k| w(vpda(&[b"pos", self.vm.as_ref(), k.as_ref()]))));
        v.extend([w(self.payer), r(sys()), r(a(VAULT_ID))]);
        v
    }
    fn bal(&self, k: &Address) -> u64 { u64::from_le_bytes(self.svm.get_account(k).unwrap().data[64..72].try_into().unwrap()) }
    fn pool_u64(&self, o: usize) -> u64 { u64::from_le_bytes(self.svm.get_account(&self.pool).unwrap().data[o..o + 8].try_into().unwrap()) }
    fn ln_rate(&self) -> f64 { i128::from_le_bytes(self.svm.get_account(&self.pool).unwrap().data[160..176].try_into().unwrap()) as f64 / 1e18 }
    fn warp(&mut self, dt: i64) { let mut c: Clock = self.svm.get_sysvar(); c.unix_timestamp += dt; self.svm.set_sysvar(&c); }
    fn now(&self) -> i64 { let c: Clock = self.svm.get_sysvar(); c.unix_timestamp }

    /// seeds the pool from a funded admin user: face per coupon, payout in `days`, apy
    fn init_pool(&mut self, d_amt: u64, u_amt: u64, face: u64, payout_days: i64, next_days: i64, root_e6: u64, apy_bps: u64) -> Result<Vec<String>, String> {
        let ad = self.admin.insecure_clone();
        let o = ad.pubkey();
        let (ad_d, ad_u) = (self.clone_ta("d_template", o, d_amt), self.clone_ta("usdc_template", o, u_amt));
        let ad_lp = CreateAccount::new(&mut self.svm, &ad, &self.lp).owner(&o).token_program_id(&tok()).send().unwrap();
        let now = self.now();
        let mut accts = vec![s(o), r(tpda(&[b"config"])), r(self.vm), r(self.d), r(self.usdc), w(self.pool), w(self.pool_d), w(self.pool_u), w(self.lp), w(ad_d), w(ad_u), w(ad_lp), r(tok()), r(sys()), r(self.x), r(self.pool_x)];
        accts.extend(self.hook(&[ad_d, self.pool_d]));
        let data = [vec![1u8], le(&[d_amt, u_amt, face, (now + payout_days * DAY) as u64, (now + next_days * DAY) as u64, root_e6, apy_bps])].concat();
        self.send(vec![Instruction { program_id: a(TERM_ID), accounts: accts, data }], &[&ad])
    }
    fn trade(&mut self, u: &User, tag: u8, args: [u64; 3]) -> Result<Vec<String>, String> {
        let mut accts = vec![s(u.kp.pubkey()), r(tpda(&[b"config"])), w(self.pool), r(self.d), r(self.usdc), w(self.pool_d), w(self.pool_u), w(self.lp), w(u.d), w(u.u), w(u.lp), r(tok()), r(self.vm), r(self.x), w(self.pool_x), w(u.x)];
        accts.extend(self.hook(&[u.d, self.pool_d]));
        let kp = u.kp.insecure_clone();
        self.send(vec![Instruction { program_id: a(TERM_ID), accounts: accts, data: [vec![tag], le(&args)].concat() }], &[&kp])
    }
    fn set_terms(&mut self, signer: &Keypair, face: u64, payout_days: i64, next_days: i64) -> Result<Vec<String>, String> {
        let now = self.now();
        let ix = Instruction { program_id: a(TERM_ID), accounts: vec![s(signer.pubkey()), r(tpda(&[b"config"])), w(self.pool), r(self.vm)], data: [vec![6u8], le(&[face, (now + payout_days * DAY) as u64, (now + next_days * DAY) as u64])].concat() };
        self.send(vec![ix], &[signer])
    }
}
fn usdc_of(logs: &[String]) -> u64 {
    let l = logs.iter().find(|l| l.contains("event:term_swap")).unwrap();
    l.split_whitespace().find_map(|t| t.strip_prefix("usdc=")).unwrap().parse().unwrap()
}

const FACE: u64 = 780_000; // 0.78 USDC per coupon: three ~0.26 AAPL dividends left
fn seeded(now: i64, payout_days: i64) -> Env {
    let mut e = Env::at(now);
    // 1,000 coupons (780 USDC at face) vs 700 USDC, 8% implied, scalar root 20
    e.init_pool(1_000 * TOK, 700 * USD, FACE, payout_days, payout_days.min(70), 20_000_000, 800).unwrap();
    e
}

#[test]
fn worked_example_price_rises_to_face_as_payout_nears() {
    // the same 1 coupon sold into identical pools at different times to payout
    let mut outs = vec![];
    for days in [270i64, 150, 90, 30, 7, 1] {
        let mut e = seeded(NOW, days);
        let u = e.user(TOK, 0);
        let logs = e.trade(&u, 2, [TOK, 0, 0]).unwrap();
        let out = usdc_of(&logs);
        let fair = FACE as f64 / 1.08f64.powf(days as f64 / 365.0) * 0.997;
        println!("t = {days:>3} days: sell 1 coupon -> {:.6} USDC  (face {:.2}, 8% discount less 0.30% fee = {:.6})", out as f64 / 1e6, FACE as f64 / 1e6, fair / 1e6);
        assert!(((out as f64) - fair).abs() / fair < 0.002, "{days}d: {out} vs {fair}");
        outs.push(out);
    }
    assert!(outs.windows(2).all(|w| w[0] < w[1]), "price must rise toward face: {outs:?}");
    assert!(*outs.last().unwrap() as f64 > FACE as f64 * 0.996);
}

#[test]
fn implied_rate_holds_over_time_and_moves_with_flow() {
    let mut e = seeded(NOW, 150);
    let r0 = e.ln_rate();
    assert!((r0 - 1.08f64.ln()).abs() < 1e-12);
    let seller = e.user(50 * TOK, 0);
    let logs = e.trade(&seller, 2, [50 * TOK, 0, 0]).unwrap();
    let r1 = e.ln_rate();
    assert!(r1 > r0, "selling coupons raises the implied yield");
    println!("sold 50 coupons for {:.4} USDC, implied {:.3}% -> {:.3}%", usdc_of(&logs) as f64 / 1e6, (r0.exp() - 1.0) * 100.0, (r1.exp() - 1.0) * 100.0);
    // a month later, with no trades, the implied rate is unchanged and the price is closer to face
    e.warp(30 * DAY);
    let buyer = e.user(0, 1_000 * USD);
    let logs = e.trade(&buyer, 3, [10 * TOK, 1_000 * USD, 0]).unwrap();
    let r2 = e.ln_rate();
    assert!(r2 < r1, "buying lowers it");
    println!("bought 10 coupons for {:.4} USDC 30 days later, implied -> {:.3}%", usdc_of(&logs) as f64 / 1e6, (r2.exp() - 1.0) * 100.0);
    assert_eq!(e.bal(&buyer.d), 10 * TOK);
    assert_eq!(e.pool_u64(224), 2); // trades
}

#[test]
fn lps_get_reserves_fees_and_dividend_income() {
    let mut e = seeded(NOW, 120);
    let lp = e.user(100 * TOK, 1_000 * USD);
    let rd = e.bal(&e.pool_d);
    let ru = e.bal(&e.pool_u);
    let need = (100 * TOK as u128 * ru as u128).div_ceil(rd as u128) as u64;
    e.trade(&lp, 4, [100 * TOK, need, 1]).unwrap();
    let minted = e.bal(&lp.lp);
    assert!(minted > 0);
    // trading fees stay in the pool
    let t = e.user(20 * TOK, 0);
    e.trade(&t, 2, [20 * TOK, 0, 0]).unwrap();
    // a dividend: the multiplier steps up; the pool claims the income of the coupons it holds
    let ad = e.admin.insecure_clone();
    let mut bump = vec![9u8];
    bump.extend_from_slice(&1.0133f64.to_le_bytes());
    e.send(vec![Instruction { program_id: a(VAULT_ID), accounts: vec![s(ad.pubkey()), r(e.vcfg), w(e.vm), w(e.x), r(e.auth), r(tok())], data: bump }], &[&ad]).unwrap();
    let pos = vpda(&[b"pos", e.vm.as_ref(), e.pool_d.as_ref()]);
    let ix = Instruction { program_id: a(TERM_ID), accounts: vec![s(ad.pubkey()), w(e.pool), r(a(VAULT_ID)), r(e.vcfg), w(e.vm), w(pos), r(e.x), r(e.p), r(e.d), w(e.pool_x), r(e.pool_d), w(e.vault_x), r(e.auth), r(tok()), r(sys())], data: vec![7] };
    let logs = e.send(vec![ix], &[&ad]).unwrap();
    let income = e.bal(&e.pool_x);
    println!("pool claimed {} raw xStock of dividend income: {}", income, logs.iter().find(|l| l.contains("term_income")).unwrap());
    assert!(income > 0);
    let before_u = e.bal(&lp.u);
    e.trade(&lp, 5, [minted, 0, 0]).unwrap();
    assert!(e.bal(&lp.d) > 0 && e.bal(&lp.u) > before_u);
    assert!(e.bal(&lp.x) > 0, "LP gets its share of the dividend income");
    assert_eq!(e.bal(&lp.lp), 0);
}

#[test]
fn guards() {
    let mut e = seeded(NOW, 30);
    let stranger = Keypair::new();
    e.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    assert!(e.set_terms(&stranger, FACE, 60, 60).unwrap_err().contains("0x2"), "only keeper/admin sets terms");
    let ad = e.admin.insecure_clone();
    assert!(e.set_terms(&ad, 0, 60, 60).unwrap_err().contains("0x66"), "face must be positive");
    assert!(e.set_terms(&ad, FACE, 60, 90).unwrap_err().contains("0x66"), "next payout after the weighted payout");
    assert!(e.set_terms(&ad, FACE, 400, 90).unwrap_err().contains("0x66"), "terms cannot run past the coupon maturity");
    // payout passes: trading stops until the keeper rolls the terms
    e.warp(31 * DAY);
    let u = e.user(TOK, 100 * USD);
    assert!(e.trade(&u, 2, [TOK, 0, 0]).unwrap_err().contains("0x64"), "terms expired");
    // after the payout the remaining face is two dividends
    e.set_terms(&ad, 520_000, 120, 60).unwrap();
    e.trade(&u, 2, [TOK, 0, 0]).unwrap();
    // slippage on both sides
    assert!(e.trade(&u, 3, [TOK, 1, 0]).unwrap_err().contains("0xb"));
    let u2 = e.user(TOK, 0);
    assert!(e.trade(&u2, 2, [TOK, 10 * USD, 0]).unwrap_err().contains("0xb"));
    // the curve refuses to drain the coupon side
    let whale = e.user(0, 100_000 * USD);
    let rd = e.bal(&e.pool_d);
    assert!(e.trade(&whale, 3, [rd, 100_000 * USD, 0]).is_err());
    // no buys after the coupon matures
    e.warp(400 * DAY);
    assert!(e.trade(&whale, 3, [TOK, 100 * USD, 0]).unwrap_err().contains("0x5"));
}

// ---------- security regressions ----------

#[test]
fn fake_reserve_accounts_are_rejected() {
    let mut e = seeded(NOW, 90);
    let u = e.user(10 * TOK, 0);
    // a second USDC account owned by the pool PDA, holding almost nothing: passing it as the USDC
    // reserve would make the curve read a tiny reserve (and pay out of the wrong account)
    let pool = e.pool;
    let fake_u = e.clone_ta("usdc_template", pool, 1);
    let real_u = e.pool_u;
    e.pool_u = fake_u;
    let err = e.trade(&u, 2, [TOK, 0, 0]).unwrap_err();
    assert!(err.contains("expected"), "fake USDC reserve must be refused: {err}");
    e.pool_u = real_u;
    let fake_d = e.clone_ta("d_template", pool, 1);
    let real_d = e.pool_d;
    e.pool_d = fake_d;
    assert!(e.trade(&u, 2, [TOK, 0, 0]).unwrap_err().contains("expected"), "fake coupon reserve must be refused");
    e.pool_d = real_d;
    let fake_x = e.clone_ta("x_template", pool, 0);
    let real_x = e.pool_x;
    e.pool_x = fake_x;
    assert!(e.trade(&u, 5, [1, 0, 0]).unwrap_err().contains("expected"), "fake income account must be refused");
    e.pool_x = real_x;
    e.trade(&u, 2, [TOK, 0, 0]).unwrap();
}

#[test]
fn fake_reserves_are_rejected_at_init() {
    let mut e = Env::at(NOW);
    let pool = e.pool;
    e.pool_u = e.clone_ta("usdc_template", pool, 0);
    let err = e.init_pool(1_000 * TOK, 700 * USD, FACE, 150, 70, 20_000_000, 800).unwrap_err();
    assert!(err.contains("expected"), "{err}");
}

#[test]
fn keeper_terms_updates_are_bounded_and_spaced() {
    let mut e = seeded(NOW, 150); // next payout in 70 days
    let ad = e.admin.insecure_clone();
    assert!(e.set_terms(&ad, FACE * 104 / 100, 150, 70).unwrap_err().contains("0x67"), "at most one update per 6 hours");
    e.warp(7 * 3_600);
    assert!(e.set_terms(&ad, FACE * 106 / 100, 150, 70).unwrap_err().contains("0x68"), "face up more than 5%");
    assert!(e.set_terms(&ad, FACE * 94 / 100, 150, 70).unwrap_err().contains("0x68"), "face down more than 5% before a payout");
    assert!(e.set_terms(&ad, FACE, 190, 70).unwrap_err().contains("0x68"), "payout date moved more than 30 days");
    assert!(e.set_terms(&ad, FACE, 150, 60).unwrap_err().contains("0x68"), "next payout cannot move earlier");
    let before = e.ln_rate();
    e.set_terms(&ad, FACE * 104 / 100, 150, 70).unwrap();
    assert_eq!(e.ln_rate(), before, "terms keep the implied rate");
    assert!(e.set_terms(&ad, FACE, 150, 70).unwrap_err().contains("0x67"));
    // the next payout passes: one dividend leaves the coupon, a larger (bounded) drop is allowed
    e.warp(71 * DAY);
    let f = FACE * 104 / 100;
    assert!(e.set_terms(&ad, f * 30 / 100, 80, 20).unwrap_err().contains("0x68"), "never more than a 60% drop");
    e.set_terms(&ad, f * 66 / 100, 80, 20).unwrap();
    assert_eq!(e.pool_u64(176), f * 66 / 100);
}

#[test]
fn prefunded_pool_address_cannot_block_init() {
    let mut e = Env::at(NOW);
    let pool = e.pool;
    e.svm.set_account(pool, Account { lamports: 1, data: vec![], owner: sys(), executable: false, rent_epoch: 0 }).unwrap();
    e.init_pool(1_000 * TOK, 700 * USD, FACE, 150, 70, 20_000_000, 800).unwrap();
    assert_eq!(e.pool_u64(176), FACE);
}
