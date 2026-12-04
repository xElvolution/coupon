//! LiteSVM fork tests for coupon_earn: the built coupon_farm and coupon_earn programs, the deployed
//! coupon_market program dumped from devnet, and the live AAPLx share pool accounts (pool, reserves,
//! LP mint, USDC mint, vault market) copied from devnet into the test bank.
use base64::Engine;
use litesvm::LiteSVM;
use litesvm_token::{CreateAccount, CreateAssociatedTokenAccount};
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
const VAULT_ID: &str = "9Q2QA1TmocSh7rDZWn8kxWGpoJHrxjDRV8NLxw2tVoVe";
const FARM_ID: &str = "GF92Y5n8YmRNboqhZpr5cLx9gq2516rdZETHP9QAefFP";
const EARN_ID: &str = "EoPPTari2qAxrg2EZGDRWMie2UCBzKEKJvJwLM4ZqWpR";
const USD: u64 = 1_000_000;
const TOK: u64 = 100_000_000;
const WEEK: i64 = 7 * 86_400;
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

struct Fx { config: Address, pool: Address, pool_mint: Address, pool_usdc: Address, mint: Address, usdc: Address, lp: Address, vmarket: Address }
struct User { kp: Keypair, usdc: Address, tok: Address, lp: Address }
struct Env { svm: LiteSVM, fx: Fx, admin: Keypair, farm: Address, stake_vault: Address, reward_vault: Address, vault: Address, v_usdc: Address, v_tok: Address, v_lp: Address, fee_to: Keypair, fee_usdc: Address }

fn load(svm: &mut LiteSVM, name: &str) -> Address {
    let j: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(format!("{FX}/{name}.json")).unwrap()).unwrap();
    let acc = &j["account"];
    let data = base64::engine::general_purpose::STANDARD.decode(acc["data"][0].as_str().unwrap()).unwrap();
    let key = a(j["pubkey"].as_str().unwrap());
    svm.set_account(key, Account { lamports: acc["lamports"].as_u64().unwrap(), data, owner: a(acc["owner"].as_str().unwrap()), executable: false, rent_epoch: 0 }).unwrap();
    key
}
fn fpda(seeds: &[&[u8]]) -> Address { Address::find_program_address(seeds, &a(FARM_ID)).0 }
fn epda(seeds: &[&[u8]]) -> Address { Address::find_program_address(seeds, &a(EARN_ID)).0 }

impl Env {
    fn new(fee_bps: u16) -> Self {
        let mut svm = LiteSVM::new();
        svm.add_program_from_file(a(MARKET_ID), format!("{FX}/coupon_market.so")).unwrap();
        svm.add_program_from_file(a(VAULT_ID), format!("{FX}/coupon_vault.so")).unwrap();
        svm.add_program_from_file(a(FARM_ID), concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/coupon_farm.so")).unwrap();
        svm.add_program_from_file(a(EARN_ID), concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/coupon_earn.so")).unwrap();
        let fx = Fx {
            config: load(&mut svm, "market_config"), pool: load(&mut svm, "pool"), pool_mint: load(&mut svm, "pool_mint_acct"), pool_usdc: load(&mut svm, "pool_usdc"),
            mint: load(&mut svm, "p_mint"), usdc: load(&mut svm, "usdc_mint"), lp: load(&mut svm, "lp_mint"), vmarket: load(&mut svm, "vault_market"),
        };
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();
        let mut c: Clock = svm.get_sysvar();
        c.unix_timestamp = 1_796_400_000;
        svm.set_sysvar(&c);
        let t = tok();
        let farm = fpda(&[b"farm", fx.lp.as_ref()]);
        let stake_vault = CreateAssociatedTokenAccount::new(&mut svm, &admin, &fx.lp).owner(&farm).token_program_id(&t).send().unwrap();
        let reward_vault = CreateAssociatedTokenAccount::new(&mut svm, &admin, &fx.usdc).owner(&farm).token_program_id(&t).send().unwrap();
        let vault = epda(&[b"vault", fx.lp.as_ref()]);
        let v_usdc = CreateAssociatedTokenAccount::new(&mut svm, &admin, &fx.usdc).owner(&vault).token_program_id(&t).send().unwrap();
        let v_tok = CreateAssociatedTokenAccount::new(&mut svm, &admin, &fx.mint).owner(&vault).token_program_id(&t).send().unwrap();
        let v_lp = CreateAssociatedTokenAccount::new(&mut svm, &admin, &fx.lp).owner(&vault).token_program_id(&t).send().unwrap();
        let fee_to = Keypair::new();
        let fee_usdc = CreateAssociatedTokenAccount::new(&mut svm, &admin, &fx.usdc).owner(&fee_to.pubkey()).token_program_id(&t).send().unwrap();
        let mut e = Env { svm, fx, admin, farm, stake_vault, reward_vault, vault, v_usdc, v_tok, v_lp, fee_to, fee_usdc };
        let ad = e.admin.insecure_clone();
        let ix = Instruction { program_id: a(FARM_ID), accounts: vec![s(ad.pubkey()), w(fpda(&[b"config"])), r(e.fx.usdc), r(sys())], data: vec![0] };
        e.send(vec![ix], &[&ad]).unwrap();
        let ix = Instruction { program_id: a(FARM_ID), accounts: vec![s(ad.pubkey()), r(fpda(&[b"config"])), w(e.farm), r(e.fx.pool), r(e.fx.lp), r(e.fx.usdc), r(e.stake_vault), r(e.reward_vault), r(sys())], data: vec![1] };
        e.send(vec![ix], &[&ad]).unwrap();
        let ix = Instruction { program_id: a(EARN_ID), accounts: vec![s(ad.pubkey()), w(epda(&[b"config"])), r(e.fx.usdc), r(sys())], data: vec![0] };
        e.send(vec![ix], &[&ad]).unwrap();
        let ix = e.init_vault_ix(&ad.pubkey(), fee_bps);
        e.send(vec![ix], &[&ad]).unwrap();
        e
    }
    fn init_vault_ix(&self, admin: &Address, fee_bps: u16) -> Instruction {
        let mut d = vec![1u8];
        d.extend_from_slice(&fee_bps.to_le_bytes());
        Instruction { program_id: a(EARN_ID), accounts: vec![s(*admin), r(epda(&[b"config"])), w(self.vault), r(self.fx.pool), r(self.fx.lp), r(self.fx.mint), r(self.fx.usdc), r(self.farm), r(self.v_usdc), r(self.v_tok), r(self.v_lp), r(self.fee_to.pubkey()), r(sys())], data: d }
    }
    fn send(&mut self, ixs: Vec<Instruction>, signers: &[&Keypair]) -> Result<Vec<String>, String> {
        let payer = signers[0].pubkey();
        let mut all = vec![cu()];
        all.extend(ixs);
        let tx = Transaction::new_signed_with_payer(&all, Some(&payer), signers, self.svm.latest_blockhash());
        let res = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        match res { Ok(m) => Ok(m.logs), Err(e) => Err(format!("{:?} {:?}", e.err, e.meta.logs)) }
    }
    fn bal(&self, ta: &Address) -> u64 { u64::from_le_bytes(self.svm.get_account(ta).unwrap().data[64..72].try_into().unwrap()) }
    fn set_bal(&mut self, ta: &Address, amount: u64) {
        let mut acc = self.svm.get_account(ta).unwrap();
        acc.data[64..72].copy_from_slice(&amount.to_le_bytes());
        self.svm.set_account(*ta, acc).unwrap();
    }
    fn user(&mut self, usd: u64, toks: u64) -> User {
        let kp = Keypair::new();
        self.svm.airdrop(&kp.pubkey(), 10_000_000_000).unwrap();
        let t = tok();
        let (usdc, mint, lp) = (self.fx.usdc, self.fx.mint, self.fx.lp);
        let ua = CreateAccount::new(&mut self.svm, &kp, &usdc).owner(&kp.pubkey()).token_program_id(&t).send().unwrap();
        let ta = CreateAccount::new(&mut self.svm, &kp, &mint).owner(&kp.pubkey()).token_program_id(&t).send().unwrap();
        let la = CreateAccount::new(&mut self.svm, &kp, &lp).owner(&kp.pubkey()).token_program_id(&t).send().unwrap();
        self.set_bal(&ua, usd);
        self.set_bal(&ta, toks);
        User { kp, usdc: ua, tok: ta, lp: la }
    }
    fn core(&self) -> Vec<AccountMeta> {
        let f = &self.fx;
        vec![
            w(self.vault), w(self.v_usdc), w(self.v_tok), w(self.v_lp), r(f.usdc), r(f.mint), w(f.lp), r(a(MARKET_ID)), r(f.config), w(f.pool), w(f.pool_mint), w(f.pool_usdc),
            r(a(VAULT_ID)), w(f.vmarket), r(a(FARM_ID)), w(self.farm), w(fpda(&[b"stake", self.farm.as_ref(), self.vault.as_ref()])), w(self.stake_vault), w(self.reward_vault), r(tok()), r(sys()),
        ]
    }
    fn pos(&self, owner: &Address) -> Address { epda(&[b"pos", self.vault.as_ref(), owner.as_ref()]) }
    fn deposit(&mut self, u: &User, side: u8, amount: u64, min_lp: u64) -> Result<Vec<String>, String> {
        let mut d = vec![2u8, side];
        d.extend_from_slice(&amount.to_le_bytes());
        d.extend_from_slice(&min_lp.to_le_bytes());
        let mut acc = vec![s(u.kp.pubkey()), w(self.pos(&u.kp.pubkey())), w(if side == 0 { u.usdc } else { u.tok })];
        acc.extend(self.core());
        let k = u.kp.insecure_clone();
        self.send(vec![Instruction { program_id: a(EARN_ID), accounts: acc, data: d }], &[&k])
    }
    fn withdraw(&mut self, u: &User, pos_owner: &Address, shares: u64) -> Result<Vec<String>, String> {
        let mut d = vec![3u8];
        for n in [shares, 1, 1] { d.extend_from_slice(&n.to_le_bytes()); }
        let mut acc = vec![s(u.kp.pubkey()), w(self.pos(pos_owner)), w(u.usdc), w(u.tok)];
        acc.extend(self.core());
        let k = u.kp.insecure_clone();
        self.send(vec![Instruction { program_id: a(EARN_ID), accounts: acc, data: d }], &[&k])
    }
    fn harvest(&mut self, caller: &Keypair) -> Result<Vec<String>, String> { self.harvest_min(caller, 1) }
    fn harvest_min(&mut self, caller: &Keypair, min_lp: u64) -> Result<Vec<String>, String> {
        let mut acc = vec![s(caller.pubkey()), r(epda(&[b"config"])), w(self.fee_usdc)];
        acc.extend(self.core());
        let k = caller.insecure_clone();
        let mut d = vec![4u8];
        d.extend_from_slice(&min_lp.to_le_bytes());
        self.send(vec![Instruction { program_id: a(EARN_ID), accounts: acc, data: d }], &[&k])
    }
    /// a keeper the admin allows to harvest this vault
    fn keeper(&mut self) -> Keypair {
        let k = Keypair::new();
        self.svm.airdrop(&k.pubkey(), 1_000_000_000).unwrap();
        let ad = self.admin.insecure_clone();
        let ix = Instruction { program_id: a(EARN_ID), accounts: vec![s(ad.pubkey()), r(epda(&[b"config"])), w(self.vault), r(k.pubkey())], data: vec![6] };
        self.send(vec![ix], &[&ad]).unwrap();
        k
    }
    fn warp(&mut self, dt: i64) { let mut c: Clock = self.svm.get_sysvar(); c.unix_timestamp += dt; self.svm.set_sysvar(&c); }
    fn sweep(&mut self, u: &User, amount: u64) {
        let mut d = vec![5u8];
        d.extend_from_slice(&amount.to_le_bytes());
        d.push(1);
        let ix = Instruction { program_id: a(FARM_ID), accounts: vec![s(u.kp.pubkey()), w(self.farm), r(self.fx.usdc), w(u.usdc), w(self.reward_vault), r(tok())], data: d };
        let k = u.kp.insecure_clone();
        self.send(vec![ix], &[&k]).unwrap();
    }
    fn vault_u64(&self, o: usize) -> u64 { u64::from_le_bytes(self.svm.get_account(&self.vault).unwrap().data[o..o + 8].try_into().unwrap()) }
    fn shares(&self, owner: &Address) -> u64 { u64::from_le_bytes(self.svm.get_account(&self.pos(owner)).unwrap().data[72..80].try_into().unwrap()) }
    fn staked(&self) -> u64 { u64::from_le_bytes(self.svm.get_account(&fpda(&[b"stake", self.farm.as_ref(), self.vault.as_ref()])).unwrap().data[72..80].try_into().unwrap()) }
    fn price(&self) -> f64 { (self.bal(&self.fx.pool_usdc) as f64 / 1e6) / (self.bal(&self.fx.pool_mint) as f64 / 1e8) }
    fn value(&self, u: &User) -> f64 { self.bal(&u.usdc) as f64 / 1e6 + self.bal(&u.tok) as f64 / 1e8 * self.price() }
}

#[test]
fn zap_stake_harvest_withdraw() {
    let mut e = Env::new(0);
    let alice = e.user(1_000 * USD, 0);
    let bob = e.user(0, 2 * TOK);
    let keeper = e.keeper();
    let treasury = e.user(10_000 * USD, 0);

    // one USDC deposit: half swapped to the share, both sides added, LP staked in the farm
    let logs = e.deposit(&alice, 0, 1_000 * USD, 1).unwrap();
    assert!(logs.iter().any(|l| l.contains("event:vault_deposit")));
    assert_eq!(e.bal(&alice.usdc), 0);
    let lp1 = e.vault_u64(184);
    assert!(lp1 > 0);
    assert_eq!(e.staked(), lp1, "every LP the vault holds is staked");
    assert_eq!(e.shares(&alice.kp.pubkey()), lp1);
    assert!(e.bal(&e.v_usdc) < 2 * USD, "idle dust after the zap {}", e.bal(&e.v_usdc));

    // a share token deposit zaps the other way
    e.deposit(&bob, 1, 2 * TOK, 1).unwrap();
    assert_eq!(e.bal(&bob.tok), 0);
    assert_eq!(e.staked(), e.vault_u64(184));

    // nothing earned yet: harvest refuses
    assert!(e.harvest(&keeper).is_err());

    // 100 USDC of real revenue swept into the farm streams over a week, then the keeper compounds it
    let price_before = e.vault_u64(184) as f64 / e.vault_u64(176) as f64;
    e.sweep(&treasury, 100 * USD);
    e.warp(WEEK);
    let logs = e.harvest(&keeper).unwrap();
    assert!(logs.iter().any(|l| l.contains("event:vault_harvest")));
    let price_after = e.vault_u64(184) as f64 / e.vault_u64(176) as f64;
    assert!(price_after > price_before, "share price in LP rose {price_before} -> {price_after}");
    assert_eq!(e.vault_u64(192), 1, "harvest count");
    assert_eq!(e.vault_u64(208), 100 * USD - (e.bal(&e.reward_vault)), "harvested what the farm paid");
    assert_eq!(e.staked(), e.vault_u64(184));

    // alice leaves with more than she put in (her share of the 100 USDC, minus swap fees)
    let sh = e.shares(&alice.kp.pubkey());
    assert!(e.withdraw(&alice, &alice.kp.pubkey(), sh + 1).is_err(), "more shares than owned");
    let logs = e.withdraw(&alice, &alice.kp.pubkey(), sh).unwrap();
    assert!(logs.iter().any(|l| l.contains("event:vault_withdraw")));
    let v = e.value(&alice);
    assert!(v > 1_000.0 && v < 1_100.0, "alice value {v}");
    assert_eq!(e.shares(&alice.kp.pubkey()), 0);
    assert_eq!(e.staked(), e.vault_u64(184));

    // bob cannot withdraw through alice's position, and can withdraw his own
    let bsh = e.shares(&bob.kp.pubkey());
    assert!(e.withdraw(&bob, &alice.kp.pubkey(), 1).is_err());
    e.withdraw(&bob, &bob.kp.pubkey(), bsh).unwrap();
    assert_eq!(e.vault_u64(176), 0);
    assert_eq!(e.vault_u64(184), 0);
    assert_eq!(e.staked(), 0);
}

#[test]
fn performance_fee_goes_to_recipient() {
    let mut e = Env::new(1_000); // 10%
    let alice = e.user(500 * USD, 0);
    let treasury = e.user(1_000 * USD, 0);
    let keeper = e.keeper();
    e.deposit(&alice, 0, 500 * USD, 1).unwrap();
    e.sweep(&treasury, 50 * USD);
    e.warp(WEEK);
    e.harvest(&keeper).unwrap();
    let fee = e.bal(&e.fee_usdc);
    assert!(5 * USD - fee <= 1, "fee {fee}");
    assert_eq!(e.vault_u64(216), fee);
}

#[test]
fn guards() {
    let mut e = Env::new(0);
    let ad = e.admin.insecure_clone();
    let ix = e.init_vault_ix(&ad.pubkey(), 0);
    assert!(e.send(vec![ix], &[&ad]).is_err(), "vault twice");
    // fee above the 20% cap
    let mut d = vec![5u8];
    d.extend_from_slice(&2_001u16.to_le_bytes());
    let ix = Instruction { program_id: a(EARN_ID), accounts: vec![s(ad.pubkey()), r(epda(&[b"config"])), w(e.vault), r(e.fee_to.pubkey())], data: d };
    assert!(e.send(vec![ix], &[&ad]).is_err());
    // a stranger cannot change the fee
    let stranger = Keypair::new();
    e.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    let mut d = vec![5u8];
    d.extend_from_slice(&100u16.to_le_bytes());
    let ix = Instruction { program_id: a(EARN_ID), accounts: vec![s(stranger.pubkey()), r(epda(&[b"config"])), w(e.vault), r(stranger.pubkey())], data: d };
    assert!(e.send(vec![ix], &[&stranger]).is_err());
    // slippage: an impossible min_lp is refused and the deposit rolls back
    let u = e.user(100 * USD, 0);
    assert!(e.deposit(&u, 0, 100 * USD, u64::MAX).is_err());
    assert_eq!(e.bal(&u.usdc), 100 * USD);
    assert!(e.deposit(&u, 0, 0, 1).is_err(), "zero");
    assert!(e.deposit(&u, 0, 101 * USD, 1).is_err(), "more than held");
}

// ---------- security regressions ----------

#[test]
fn harvest_is_keeper_only_and_bounded_by_min_lp() {
    let mut e = Env::new(0);
    let alice = e.user(500 * USD, 0);
    let treasury = e.user(1_000 * USD, 0);
    e.deposit(&alice, 0, 500 * USD, 1).unwrap();
    e.sweep(&treasury, 50 * USD);
    e.warp(WEEK);
    // anyone could harvest with min_out = 1 and sandwich the zap; now only the admin or keeper
    let stranger = Keypair::new();
    e.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    assert!(e.harvest(&stranger).is_err(), "stranger harvest");
    let keeper = e.keeper();
    // a quote the pool cannot meet (a sandwiched pool) is refused and nothing moves
    let lp = e.vault_u64(184);
    assert!(e.harvest_min(&keeper, u64::MAX).unwrap_err().contains("0xb"), "slippage");
    assert_eq!(e.vault_u64(184), lp);
    e.harvest(&keeper).unwrap();
    assert!(e.vault_u64(184) > lp);
    let ad = e.admin.insecure_clone();
    e.sweep(&treasury, 50 * USD);
    e.warp(WEEK);
    e.harvest(&ad).unwrap();
}

#[test]
fn deposit_before_harvest_does_not_take_pending_rewards() {
    let mut e = Env::new(0);
    let alice = e.user(500 * USD, 0);
    let bob = e.user(500 * USD, 0);
    let treasury = e.user(1_000 * USD, 0);
    let keeper = e.keeper();
    e.deposit(&alice, 0, 500 * USD, 1).unwrap();
    e.sweep(&treasury, 50 * USD);
    e.warp(WEEK); // 50 USDC earned by alice's shares, not compounded yet
    e.deposit(&bob, 0, 500 * USD, 1).unwrap(); // right before the harvest
    e.harvest(&keeper).unwrap();
    let (sa, sb) = (e.shares(&alice.kp.pubkey()), e.shares(&bob.kp.pubkey()));
    assert!(sb < sa, "bob bought in at NAV including the pending 50 USDC: {sb} vs {sa}");
    e.withdraw(&bob, &bob.kp.pubkey(), sb).unwrap();
    let vb = e.value(&bob);
    assert!(vb < 500.0, "bob got {vb}, none of alice's rewards (minus swap fees)");
    assert!(vb > 495.0, "and his deposit back {vb}");
    e.withdraw(&alice, &alice.kp.pubkey(), sa).unwrap();
    assert!(e.value(&alice) > 545.0, "alice keeps her 50 USDC: {}", e.value(&alice));
}

#[test]
fn withdraw_pays_rewards_not_yet_compounded() {
    let mut e = Env::new(0);
    let alice = e.user(500 * USD, 0);
    let treasury = e.user(1_000 * USD, 0);
    e.deposit(&alice, 0, 500 * USD, 1).unwrap();
    e.sweep(&treasury, 50 * USD);
    e.warp(WEEK);
    let sh = e.shares(&alice.kp.pubkey());
    let logs = e.withdraw(&alice, &alice.kp.pubkey(), sh).unwrap();
    assert!(logs.iter().any(|l| l.contains("reward=")));
    assert!(e.value(&alice) > 545.0, "{}", e.value(&alice));
}

#[test]
fn a_fee_account_that_cannot_receive_does_not_block_harvest() {
    let mut e = Env::new(1_000);
    let alice = e.user(500 * USD, 0);
    let treasury = e.user(1_000 * USD, 0);
    let keeper = e.keeper();
    e.deposit(&alice, 0, 500 * USD, 1).unwrap();
    e.sweep(&treasury, 50 * USD);
    e.warp(WEEK);
    // the recipient's USDC account is frozen (state byte 2)
    let fu = e.fee_usdc;
    let mut acc = e.svm.get_account(&fu).unwrap();
    acc.data[108] = 2;
    e.svm.set_account(fu, acc).unwrap();
    let logs = e.harvest(&keeper).unwrap();
    assert!(logs.iter().any(|l| l.contains("fee skipped")));
    assert_eq!(e.bal(&e.fee_usdc), 0);
    assert_eq!(e.vault_u64(216), 0);
}

#[test]
fn vault_accounts_must_be_canonical_and_donations_are_not_zapped() {
    let mut e = Env::new(0);
    let u = e.user(100 * USD, 0);
    // a vault owned USDC account that is not its associated account
    let t = tok();
    let (usdc, vault, ad) = (e.fx.usdc, e.vault, e.admin.insecure_clone());
    let other = CreateAccount::new(&mut e.svm, &ad, &usdc).owner(&vault).token_program_id(&t).send().unwrap();
    let real = e.v_usdc;
    e.v_usdc = other;
    assert!(e.deposit(&u, 0, 100 * USD, 1).unwrap_err().contains("expected"));
    e.v_usdc = real;
    // 10 USDC donated to the vault stays idle: a deposit zaps only what the depositor brought
    let vu = e.v_usdc;
    e.set_bal(&vu, 10 * USD);
    e.deposit(&u, 0, 100 * USD, 1).unwrap();
    assert!(e.bal(&e.v_usdc) >= 10 * USD, "donation untouched {}", e.bal(&e.v_usdc));
}

#[test]
fn prefunded_position_address_cannot_block_deposit() {
    let mut e = Env::new(0);
    let u = e.user(100 * USD, 0);
    let pk = e.pos(&u.kp.pubkey());
    e.svm.set_account(pk, Account { lamports: 1, data: vec![], owner: sys(), executable: false, rent_epoch: 0 }).unwrap();
    e.deposit(&u, 0, 100 * USD, 1).unwrap();
    assert!(e.shares(&u.kp.pubkey()) > 0);
}
