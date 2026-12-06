//! LiteSVM tests for coupon_farm: the built .so, real Token-2022 LP and USDC mints, and a
//! coupon_market pool account (owned by the market program id) so init_farm's genuineness check runs.
use litesvm::LiteSVM;
use litesvm_token::{CreateAccount, CreateAssociatedTokenAccount, CreateMint, MintTo};
use solana_clock::Clock;
use solana_account::Account;
use solana_address::Address;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;
use std::str::FromStr;

const TOKEN_2022: &str = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const MARKET_ID: &str = "EPCXp2gEtwa6c28x19XgM2oV9k3T5pLsUiAzEaJUc3WN";
const FARM_ID: &str = "GF92Y5n8YmRNboqhZpr5cLx9gq2516rdZETHP9QAefFP";
const USD: u64 = 1_000_000;
const LP: u64 = 100_000_000; // 1 LP, 8 decimals
const WEEK: i64 = 7 * 86_400;

fn a(s: &str) -> Address { Address::from_str(s).unwrap() }
fn tok() -> Address { a(TOKEN_2022) }
fn sys() -> Address { Address::default() }
fn w(k: Address) -> AccountMeta { AccountMeta::new(k, false) }
fn r(k: Address) -> AccountMeta { AccountMeta::new_readonly(k, false) }
fn s(k: Address) -> AccountMeta { AccountMeta::new(k, true) }

struct Env { svm: LiteSVM, pid: Address, admin: Keypair, usdc: Address, lp: Address, pool: Address, farm: Address, stake_vault: Address, reward_vault: Address }
struct User { kp: Keypair, lp: Address, usdc: Address }

impl Env {
    fn new() -> Self {
        let mut svm = LiteSVM::new();
        let pid = a(FARM_ID);
        svm.add_program_from_file(pid, concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/coupon_farm.so")).unwrap();
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();
        let t = tok();
        let usdc = CreateMint::new(&mut svm, &admin).decimals(6).token_program_id(&t).send().unwrap();
        let lp = CreateMint::new(&mut svm, &admin).decimals(8).token_program_id(&t).send().unwrap();
        let pool = Keypair::new().pubkey();
        let mut c: Clock = svm.get_sysvar();
        c.unix_timestamp = 1_796_400_000;
        svm.set_sysvar(&c);
        let mut e = Env { svm, pid, admin, usdc, lp, pool, farm: Address::default(), stake_vault: Address::default(), reward_vault: Address::default() };
        e.put_pool(pool, a(MARKET_ID), lp);
        e
    }
    /// coupon_market pool layout: tag, vault market, x, mint, lp mint (offset 104), bump
    fn put_pool(&mut self, key: Address, owner: Address, lp: Address) {
        let mut d = vec![0u8; 137];
        d[..8].copy_from_slice(b"CPNPOOL1");
        d[104..136].copy_from_slice(lp.as_ref());
        self.svm.set_account(key, Account { lamports: 2_000_000, data: d, owner, executable: false, rent_epoch: 0 }).unwrap();
    }
    fn pda(&self, seeds: &[&[u8]]) -> Address { Address::find_program_address(seeds, &self.pid).0 }
    fn send(&mut self, ix: Instruction, signers: &[&Keypair]) -> Result<Vec<String>, String> {
        let payer = signers[0].pubkey();
        let tx = Transaction::new_signed_with_payer(&[ix], Some(&payer), signers, self.svm.latest_blockhash());
        let res = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        match res { Ok(m) => Ok(m.logs), Err(e) => Err(format!("{:?} {:?}", e.err, e.meta.logs)) }
    }
    fn bal(&self, ta: &Address) -> u64 { u64::from_le_bytes(self.svm.get_account(ta).unwrap().data[64..72].try_into().unwrap()) }
    fn init(&mut self) {
        let admin = self.admin.insecure_clone();
        let ix = Instruction { program_id: self.pid, accounts: vec![s(admin.pubkey()), w(self.pda(&[b"config"])), r(self.usdc), r(sys())], data: vec![0] };
        self.send(ix, &[&admin]).unwrap();
        self.farm = self.pda(&[b"farm", self.lp.as_ref()]);
        let t = tok();
        let (lp, usdc, farm) = (self.lp, self.usdc, self.farm);
        self.stake_vault = CreateAssociatedTokenAccount::new(&mut self.svm, &admin, &lp).owner(&farm).token_program_id(&t).send().unwrap();
        self.reward_vault = CreateAssociatedTokenAccount::new(&mut self.svm, &admin, &usdc).owner(&farm).token_program_id(&t).send().unwrap();
        let ix = self.init_farm_ix(&admin.pubkey(), self.pool);
        self.send(ix, &[&admin]).unwrap();
    }
    fn init_farm_ix(&self, admin: &Address, pool: Address) -> Instruction {
        Instruction { program_id: self.pid, accounts: vec![s(*admin), r(self.pda(&[b"config"])), w(self.farm), r(pool), r(self.lp), r(self.usdc), r(self.stake_vault), r(self.reward_vault), r(sys())], data: vec![1] }
    }
    fn user(&mut self, lp_amt: u64, usd: u64) -> User {
        let kp = Keypair::new();
        self.svm.airdrop(&kp.pubkey(), 10_000_000_000).unwrap();
        let t = tok();
        let (lpm, usdc) = (self.lp, self.usdc);
        let lp = CreateAccount::new(&mut self.svm, &kp, &lpm).owner(&kp.pubkey()).token_program_id(&t).send().unwrap();
        let ua = CreateAccount::new(&mut self.svm, &kp, &usdc).owner(&kp.pubkey()).token_program_id(&t).send().unwrap();
        if lp_amt > 0 { MintTo::new(&mut self.svm, &self.admin, &lpm, &lp, lp_amt).token_program_id(&t).send().unwrap(); }
        if usd > 0 { MintTo::new(&mut self.svm, &self.admin, &usdc, &ua, usd).token_program_id(&t).send().unwrap(); }
        User { kp, lp, usdc: ua }
    }
    fn stake_key(&self, owner: &Address) -> Address { self.pda(&[b"stake", self.farm.as_ref(), owner.as_ref()]) }
    fn mv(&mut self, tag: u8, u: &User, amount: u64) -> Result<Vec<String>, String> {
        let mut d = vec![tag];
        d.extend_from_slice(&amount.to_le_bytes());
        let ix = Instruction { program_id: self.pid, accounts: vec![s(u.kp.pubkey()), w(self.farm), w(self.stake_key(&u.kp.pubkey())), r(self.lp), w(u.lp), w(self.stake_vault), r(tok()), r(sys())], data: d };
        let k = u.kp.insecure_clone();
        self.send(ix, &[&k])
    }
    fn claim(&mut self, u: &User) -> Result<Vec<String>, String> {
        let ix = Instruction { program_id: self.pid, accounts: vec![s(u.kp.pubkey()), w(self.farm), w(self.stake_key(&u.kp.pubkey())), r(self.usdc), w(self.reward_vault), w(u.usdc), r(tok())], data: vec![4] };
        let k = u.kp.insecure_clone();
        self.send(ix, &[&k])
    }
    fn sweep(&mut self, u: &User, amount: u64, src: u8) -> Result<Vec<String>, String> {
        let mut d = vec![5u8];
        d.extend_from_slice(&amount.to_le_bytes());
        d.push(src);
        let ix = Instruction { program_id: self.pid, accounts: vec![s(u.kp.pubkey()), w(self.farm), r(self.usdc), w(u.usdc), w(self.reward_vault), r(tok())], data: d };
        let k = u.kp.insecure_clone();
        self.send(ix, &[&k])
    }
    fn warp(&mut self, dt: i64) { let mut c: Clock = self.svm.get_sysvar(); c.unix_timestamp += dt; self.svm.set_sysvar(&c); }
    fn farm_u64(&self, o: usize) -> u64 { u64::from_le_bytes(self.svm.get_account(&self.farm).unwrap().data[o..o + 8].try_into().unwrap()) }
}

#[test]
fn pro_rata_rewards_stream_from_swept_usdc() {
    let mut e = Env::new();
    e.init();
    let treasury = e.user(0, 10_000 * USD);
    let alice = e.user(300 * LP, 0);
    let bob = e.user(100 * LP, 0);

    // revenue swept before anyone stakes streams to whoever is staked over the next 7 days
    e.sweep(&treasury, 100 * USD, 1).unwrap();
    e.mv(2, &alice, 300 * LP).unwrap();
    assert_eq!(e.bal(&e.stake_vault), 300 * LP);
    e.warp(WEEK);
    e.claim(&alice).unwrap();
    assert!(100 * USD - e.bal(&alice.usdc) <= 3, "alice alone {}", e.bal(&alice.usdc));
    let a1 = e.bal(&alice.usdc);
    e.mv(2, &bob, 100 * LP).unwrap();

    // 400 USDC of liquidation fees over a week: alice 3/4, bob 1/4
    e.sweep(&treasury, 400 * USD, 2).unwrap();
    e.warp(WEEK);
    e.claim(&alice).unwrap();
    e.claim(&bob).unwrap();
    let (ga, gb) = (e.bal(&alice.usdc) - a1, e.bal(&bob.usdc));
    assert!((300 * USD).abs_diff(ga) <= 6, "alice {ga}");
    assert!((100 * USD).abs_diff(gb) <= 6, "bob {gb}");
    assert!(e.bal(&alice.usdc) + gb <= 500 * USD, "never pays more than was swept");
    // claim twice with nothing new pays nothing
    assert!(e.claim(&alice).is_err());

    // alice leaves half; the next sweep streams 150 : 100
    e.mv(3, &alice, 150 * LP).unwrap();
    assert_eq!(e.bal(&alice.lp), 150 * LP);
    let (a0, b0) = (e.bal(&alice.usdc), e.bal(&bob.usdc));
    e.sweep(&treasury, 250 * USD, 3).unwrap();
    e.warp(WEEK + 100);
    e.claim(&alice).unwrap();
    e.claim(&bob).unwrap();
    assert!((150 * USD).abs_diff(e.bal(&alice.usdc) - a0) <= 6);
    assert!((100 * USD).abs_diff(e.bal(&bob.usdc) - b0) <= 6);

    // full exit returns every LP token; the vault keeps only rounding dust
    e.mv(3, &alice, 150 * LP).unwrap();
    e.mv(3, &bob, 100 * LP).unwrap();
    assert_eq!(e.bal(&e.stake_vault), 0);
    assert_eq!(e.bal(&alice.lp), 300 * LP);
    assert!(e.bal(&e.reward_vault) <= 20, "dust {}", e.bal(&e.reward_vault));
    assert_eq!(e.farm_u64(176), 750 * USD, "total swept");
    assert_eq!(e.farm_u64(216), 100 * USD, "by source perps");
    assert_eq!(e.farm_u64(224), 400 * USD, "by source liquidation");
    assert_eq!(e.farm_u64(232), 250 * USD, "by source predict");
}

#[test]
fn pending_survives_unstake_and_restake() {
    let mut e = Env::new();
    e.init();
    let treasury = e.user(0, 1_000 * USD);
    let u = e.user(10 * LP, 0);
    e.mv(2, &u, 10 * LP).unwrap();
    e.sweep(&treasury, 50 * USD, 4).unwrap();
    e.warp(WEEK);
    e.mv(3, &u, 10 * LP).unwrap(); // rewards earned before leaving stay claimable
    e.claim(&u).unwrap();
    assert!(50 * USD - e.bal(&u.usdc) <= 2);
}

#[test]
fn staking_right_before_a_sweep_cannot_take_it() {
    // audit: permissionless sweep + instant credit let a staker sandwich every sweep
    let mut e = Env::new();
    e.init();
    let treasury = e.user(0, 1_000 * USD);
    let honest = e.user(10 * LP, 0);
    let whale = e.user(1_000 * LP, 0);
    e.mv(2, &honest, 10 * LP).unwrap();
    e.warp(86_400);
    e.mv(2, &whale, 1_000 * LP).unwrap(); // 99% of the farm, one block before the sweep
    e.sweep(&treasury, 100 * USD, 1).unwrap();
    e.warp(60);
    e.mv(3, &whale, 1_000 * LP).unwrap();
    e.claim(&whale).unwrap();
    let took = e.bal(&whale.usdc);
    assert!(took <= 100 * USD * 60 / WEEK as u64 + 1, "whale took {took} for one minute");
    // the honest staker gets the rest as it streams
    e.warp(WEEK);
    e.claim(&honest).unwrap();
    assert!(100 * USD - took - e.bal(&honest.usdc) <= 3);
}

#[test]
fn farm_vaults_must_be_its_token_accounts() {
    let mut e = Env::new();
    let admin = e.admin.insecure_clone();
    let ix = Instruction { program_id: e.pid, accounts: vec![s(admin.pubkey()), w(e.pda(&[b"config"])), r(e.usdc), r(sys())], data: vec![0] };
    e.send(ix, &[&admin]).unwrap();
    e.farm = e.pda(&[b"farm", e.lp.as_ref()]);
    let t = tok();
    let (lp, usdc, farm) = (e.lp, e.usdc, e.farm);
    // owned by the farm and of the right mint, but not its associated accounts
    e.stake_vault = CreateAccount::new(&mut e.svm, &admin, &lp).owner(&farm).token_program_id(&t).send().unwrap();
    e.reward_vault = CreateAccount::new(&mut e.svm, &admin, &usdc).owner(&farm).token_program_id(&t).send().unwrap();
    let ix = e.init_farm_ix(&admin.pubkey(), e.pool);
    assert!(e.send(ix, &[&admin]).unwrap_err().contains("expected"));
}

#[test]
fn prefunded_stake_address_cannot_block_staking() {
    let mut e = Env::new();
    e.init();
    let u = e.user(10 * LP, 0);
    let sk = e.stake_key(&u.kp.pubkey());
    e.svm.set_account(sk, Account { lamports: 1, data: vec![], owner: sys(), executable: false, rent_epoch: 0 }).unwrap();
    e.mv(2, &u, 10 * LP).unwrap();
    assert_eq!(e.bal(&e.stake_vault), 10 * LP);
}

#[test]
fn rejects_bad_inputs() {
    let mut e = Env::new();
    e.init();
    let treasury = e.user(0, 1_000 * USD);
    let u = e.user(10 * LP, 0);
    let mallory = e.user(10 * LP, 0);

    assert!(e.mv(3, &u, 1).is_err(), "unstake without a stake");
    e.mv(2, &u, 10 * LP).unwrap();
    assert!(e.mv(2, &mallory, 11 * LP).is_err(), "stake more than held");
    assert!(e.mv(3, &u, 10 * LP + 1).is_err(), "unstake more than staked");
    assert!(e.mv(2, &u, 0).is_err(), "zero");
    assert!(e.sweep(&treasury, 1 * USD, 0).is_err(), "unknown source");
    assert!(e.sweep(&treasury, 1 * USD, 9).is_err(), "unknown source");
    assert!(e.sweep(&treasury, 2_000 * USD, 1).is_err(), "sweep more than funder holds");
    assert!(e.claim(&u).is_err(), "nothing to claim");

    // mallory cannot unstake or claim through u's stake account
    let ix = Instruction { program_id: e.pid, accounts: vec![s(mallory.kp.pubkey()), w(e.farm), w(e.stake_key(&u.kp.pubkey())), r(e.lp), w(mallory.lp), w(e.stake_vault), r(tok()), r(sys())], data: { let mut d = vec![3u8]; d.extend_from_slice(&(10 * LP).to_le_bytes()); d } };
    let m = mallory.kp.insecure_clone();
    assert!(e.send(ix, &[&m]).is_err());
    e.sweep(&treasury, 10 * USD, 1).unwrap();
    let ix = Instruction { program_id: e.pid, accounts: vec![s(mallory.kp.pubkey()), w(e.farm), w(e.stake_key(&u.kp.pubkey())), r(e.usdc), w(e.reward_vault), w(mallory.usdc), r(tok())], data: vec![4] };
    assert!(e.send(ix, &[&m]).is_err());
    assert_eq!(e.bal(&mallory.usdc), 0);
}

#[test]
fn farm_only_for_genuine_pool_and_admin() {
    let mut e = Env::new();
    let admin = e.admin.insecure_clone();
    let ix = Instruction { program_id: e.pid, accounts: vec![s(admin.pubkey()), w(e.pda(&[b"config"])), r(e.usdc), r(sys())], data: vec![0] };
    e.send(ix, &[&admin]).unwrap();
    e.farm = e.pda(&[b"farm", e.lp.as_ref()]);
    let t = tok();
    let (lp, usdc, farm) = (e.lp, e.usdc, e.farm);
    e.stake_vault = CreateAssociatedTokenAccount::new(&mut e.svm, &admin, &lp).owner(&farm).token_program_id(&t).send().unwrap();
    e.reward_vault = CreateAssociatedTokenAccount::new(&mut e.svm, &admin, &usdc).owner(&farm).token_program_id(&t).send().unwrap();
    // a look-alike pool owned by someone else
    let fake = Keypair::new().pubkey();
    e.put_pool(fake, Keypair::new().pubkey(), lp);
    let ix = e.init_farm_ix(&admin.pubkey(), fake);
    assert!(e.send(ix, &[&admin]).is_err());
    // a real pool but a stranger as admin
    let stranger = Keypair::new();
    e.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    let ix = e.init_farm_ix(&stranger.pubkey(), e.pool);
    assert!(e.send(ix, &[&stranger]).is_err());
    let ix = e.init_farm_ix(&admin.pubkey(), e.pool);
    e.send(ix, &[&admin]).unwrap();
    let ix = e.init_farm_ix(&admin.pubkey(), e.pool);
    assert!(e.send(ix, &[&admin]).is_err(), "twice");
}
