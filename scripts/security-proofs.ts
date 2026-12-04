// Devnet proofs for the pools security fixes, after upgrading coupon_farm, coupon_earn and coupon_term.
// Real transactions show the fixed behaviour working (streamed farm rewards, keeper-only harvest with a
// quoted min_lp from a separate keeper key, withdraw paying rewards not yet compounded, a term trade on
// the upgraded program). Attacks are run as simulations against the live programs so nothing is spent:
// each must fail with the expected error.
//   ADMIN_KEY=/path/deployer.json bun --conditions=react-server scripts/security-proofs.ts
import { Connection, Keypair, PublicKey, Transaction, TransactionMessage, VersionedTransaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import fs from "fs";
import { CouponVault, type Deployment } from "../src/lib/vault/sdk";
import vdep from "../src/lib/vault/deployment.devnet.json";
import perps from "../src/lib/perps/registry.devnet.json";
import { poolDefs, type Reserves } from "../src/lib/pools/core";
import { FarmClient, readFarm, readStake, readVault, readVaultPos, pendingOf, harvestMinLp, streamingOf, REWARD_PERIOD, type FarmDeployment } from "../src/lib/farm/sdk";
import fdep from "../src/lib/farm/deployment.devnet.json";
import tdep from "../src/lib/term/deployment.devnet.json";
import { TermClient, type TermDeployment } from "../src/lib/term/sdk";
import { measurePerpsRevenue, withRetry } from "../src/lib/farm/revenue";

const conn = new Connection(process.env.RPC ?? "https://api.devnet.solana.com", "confirmed");
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
const admin = load(process.env.ADMIN_KEY ?? ".keys/deployer.json");
const user = load(".keys/pools-tester.json");
const KEEPER = ".keys/pools-keeper.json";
if (!fs.existsSync(KEEPER)) fs.writeFileSync(KEEPER, JSON.stringify(Array.from(Keypair.generate().secretKey)));
const keeper = load(KEEPER);
const vault = new CouponVault(vdep as unknown as Deployment);
const fc = new FarmClient(vault, fdep as FarmDeployment);
const tc = new TermClient(vault, tdep as TermDeployment);
const pools = poolDefs(vault);
const P = pools.find((p) => p.id === "AAPLx-p")!;
const k = fc.keys(P);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// PHASE=2 resumes after the deposit (the vault stake needs ~30 min of stream to have 0.001 USDC to compound)
const PHASE = process.env.PHASE ?? "1";
const PART = "docs/security-proofs.partial.json";
const prev = PHASE === "2" && fs.existsSync(PART) ? JSON.parse(fs.readFileSync(PART, "utf8")) : { steps: [], attacks: [] };
const steps: object[] = prev.steps;
const attacks: object[] = prev.attacks;
const big = (o: unknown) => JSON.parse(JSON.stringify(o, (_, x) => (typeof x === "bigint" ? x.toString() : x)));

async function send(label: string, ixs: TransactionInstruction[], signers: Keypair[] = [user], extra: object = {}) {
  const sig = await withRetry(() => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers, { commitment: "confirmed" }));
  await sleep(1500);
  const tx = await withRetry(() => conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
  const events = (tx?.meta?.logMessages ?? []).filter((l) => l.includes("event:") || l.includes("fee skipped")).map((l) => l.replace(/^Program log: /, ""));
  console.log(label, sig, events.join(" | "));
  steps.push(big({ step: label, sig, solscan: `https://solscan.io/tx/${sig}?cluster=devnet`, signers: signers.map((s) => s.publicKey.toBase58()), events, at: new Date((tx?.blockTime ?? 0) * 1000).toISOString(), ...extra }));
  return sig;
}
/** Simulates an attack against the live program; it must fail with `expect` (a custom error code or log text). */
async function attack(finding: string, label: string, ixs: TransactionInstruction[], payer: PublicKey, expect: string) {
  const { blockhash } = await conn.getLatestBlockhash();
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message());
  const r = await withRetry(() => conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true }));
  const logs = r.value.logs ?? [];
  const err = JSON.stringify(r.value.err);
  const rejected = !!r.value.err && (err.includes(expect) || logs.some((l) => l.includes(expect)));
  console.log(rejected ? "REJECTED" : "NOT REJECTED", finding, label, err);
  attacks.push({ finding, attack: label, rejected, expected: expect, err: r.value.err, slot: r.context.slot, logs: logs.filter((l) => /error|failed|expected|custom/i.test(l)).slice(0, 6) });
  if (!rejected) throw new Error(`attack not rejected: ${label}`);
}
const reserves = async (): Promise<Reserves> => {
  const [t, u, lp] = await withRetry(() => conn.getMultipleAccountsInfo([new PublicKey(P.poolToken), new PublicKey(P.poolUsdc), new PublicKey(P.lp)], "confirmed"));
  return { token: t!.data.readBigUInt64LE(64), usdc: u!.data.readBigUInt64LE(64), supply: lp!.data.readBigUInt64LE(36) };
};
const farmNow = async () => readFarm(Buffer.from((await conn.getAccountInfo(k.farm, "confirmed"))!.data))!;
const stakeOf = async (owner: PublicKey) => { const a = await conn.getAccountInfo(fc.stake(k.farm, owner), "confirmed"); return a ? readStake(Buffer.from(a.data)) : null; };
const vaultNow = async () => readVault(Buffer.from((await conn.getAccountInfo(k.vault, "confirmed"))!.data))!;
const tokBal = async (mint: PublicKey, owner: PublicKey) => BigInt((await conn.getTokenAccountBalance(vault.ata(mint, owner)).catch(() => ({ value: { amount: "0" } }))).value.amount);
const now = () => Math.floor(Date.now() / 1000);

// ---------- farm: rewards stream over 7 days ----------
if (PHASE === "1") {
const farms = await Promise.all((fdep as FarmDeployment).farms.map(async (id) => { const p = pools.find((x) => x.id === id)!; const a = await conn.getAccountInfo(fc.keys(p).farm); return a ? readFarm(Buffer.from(a.data)) : null; }));
const lastSweep = Math.max(0, ...farms.map((f) => f?.lastSweepTs ?? 0));
const rev = await measurePerpsRevenue(conn, perps.markets.map((m) => m.market), lastSweep + 1, now(), 200);
console.log("perps revenue since the last sweep", rev.perpsFees, rev.liquidationFees);
const lp = await tokBal(new PublicKey(P.lp), user.publicKey);
if (lp > 0n) await send(`stake ${Number(lp) / 1e8} ${P.id} LP`, fc.stakeIx(user.publicKey, P, lp));
const amount = BigInt(Math.round((rev.perpsFees + rev.liquidationFees) * 1e6));
if (amount > 0n) {
  if ((await tokBal(vault.usdc, admin.publicKey)) < amount) await send("treasury: faucet test USDC (devnet stand-in for the perps fee vault)", vault.faucet(admin.publicKey, vault.usdc), [admin]);
  await send(`sweep ${Number(amount) / 1e6} USDC perps fees measured since the last sweep (${new Date((lastSweep + 1) * 1000).toISOString()}) into ${P.id}`, [fc.sweepIx(admin.publicKey, P, amount, 1)], [admin], { revenueSigs: rev.sigs });
}
const f1 = await farmNow();
const s1 = (await stakeOf(user.publicKey))!;
const atSweep = { rewardRateUsdcPerDay: Number((f1.rewardRate * 86_400n) / 1_000_000_000n) / 1e6, periodFinish: new Date(f1.periodFinish * 1000).toISOString(), streamingUsdc: Number(streamingOf(f1, now())) / 1e6, testerPendingRightAfterSweep: Number(pendingOf(s1, f1, now())) / 1e6 };
console.log("stream", atSweep);
await sleep(90_000);
const f2 = await farmNow();
const s2 = (await stakeOf(user.publicKey))!;
const pend = pendingOf(s2, f2, now());
await send(`claim ${Number(pend) / 1e6} USDC streamed over ~90 s (the sweep pays out over ${REWARD_PERIOD / 86_400} days, so a stake made just before it cannot take it)`, fc.claimIx(user.publicKey, P), [user], { stream: atSweep });

// ---------- earn: keeper-only harvest with a quoted min_lp, separate keeper key ----------
const v0 = await vaultNow();
if (v0.keeper !== keeper.publicKey.toBase58()) await send(`set_keeper: harvests signed by a dedicated keeper key ${keeper.publicKey.toBase58()}`, [fc.setKeeperIx(admin.publicKey, P, keeper.publicKey)], [admin]);
await send("deposit 20 USDC into the AAPL share vault (deposit priced at NAV incl. pending rewards)", fc.depositIx(user.publicKey, P, 0, 20_000_000n, 1n));
await attack("MEDIUM earn harvest open", "a stranger calls harvest", fc.harvestIx(user.publicKey, P, new PublicKey(fdep.feeRecipient), 1n), user.publicKey, '"Custom":2');
fs.writeFileSync(PART, JSON.stringify(big({ steps, attacks }), null, 2));
}
// the tester's own direct farm stake leaves, so the stream goes to the vault (and other stakers)
const own = await stakeOf(user.publicKey);
if (own && own.amount > 0n) await send(`unstake ${Number(own.amount) / 1e8} ${P.id} LP (tester's direct farm stake; its pending carries)`, fc.stakeIx(user.publicKey, P, own.amount, true));
// wait for the vault stake to earn enough streamed USDC to compound
let quote = 0n;
for (let i = 0; i < 90; i++) {
  const [f, vs, v, r] = [await farmNow(), (await stakeOf(k.vault))!, await vaultNow(), await reserves()];
  const p = pendingOf(vs, f, now() - 5);
  quote = harvestMinLp(p, v.feeBps, v.idleUsdc, r);
  console.log("vault pending", p, "idle", v.idleUsdc, "min_lp", quote);
  if (p + v.idleUsdc >= 1_300n && quote > 0n) break;
  await sleep(60_000);
}
await attack("MEDIUM earn harvest sandwichable", "harvest whose min_lp the pool cannot meet (a pool moved against the zap)", fc.harvestIx(keeper.publicKey, P, new PublicKey(fdep.feeRecipient), quote * 3n + 1_000_000n), admin.publicKey, '"Custom":11');
const before = await vaultNow();
const tx = fc.harvestIx(keeper.publicKey, P, new PublicKey(fdep.feeRecipient), quote);
await send("harvest by the keeper key (admin pays the fee): claim streamed USDC, zap with min_lp, restake", tx, [admin, keeper], { minLp: quote });
const after = await vaultNow();
const pos = readVaultPos(Buffer.from((await conn.getAccountInfo(fc.vpos(k.vault, user.publicKey)))!.data))!;
await send(`withdraw all ${pos.shares} shares (pays the pro rata share of rewards not yet compounded)`, fc.withdrawIx(user.publicKey, P, pos.shares, 0n, 0n));

// ---------- term: canonical reserves, bounded keeper ----------
const m = vault.dep.markets.find((x) => x.symbol === "AAPLx" && !x.testOnly)!;
const tk = tc.keys(m);
const buy = tc.buy(user.publicKey, m, 10_000_000n, 1_000_000n);
const ix = buy[buy.length - 1];
const fake = ix.keys.map((a) => (a.pubkey.equals(tk.poolU) ? { ...a, pubkey: vault.ata(vault.usdc, user.publicKey) } : a));
await attack("CRITICAL term fake reserves", "buy 0.1 coupon passing the buyer's own USDC account as the pool's USDC reserve", [...buy.slice(0, -1), { ...ix, keys: fake } as TransactionInstruction], user.publicKey, "expected ");
const tinfo = await conn.getAccountInfo(tk.tpool);
const ts = tc.parse([m], (await conn.getMultipleAccountsInfo(tc.readKeys([m]))).map((i) => i?.data as Buffer))[m.symbol];
await attack("HIGH term set_terms unbounded", `keeper set_terms under 6 h after the last update (terms_ts ${new Date(ts.termsTs * 1000).toISOString()})`, [tc.setTerms(admin.publicKey, m, BigInt(Math.round(ts.face * 1e6)), ts.payoutTs, ts.nextTs)], admin.publicKey, '"Custom":103');
console.log("term pool", tinfo?.data.length, ts.face, ts.termsTs);
const dBal = await tokBal(tk.d, user.publicKey);
if (dBal >= 10_000_000n) await send("sell 0.1 coupon on the upgraded term program (canonical reserves pass)", tc.sell(user.publicKey, m, 10_000_000n, 1n));

fs.writeFileSync("docs/security-proofs.devnet.json", JSON.stringify(big({
  cluster: "devnet", generatedAt: new Date().toISOString(), tester: user.publicKey.toBase58(), keeper: keeper.publicKey.toBase58(),
  programs: { farm: fc.farmId.toBase58(), earn: fc.earnId.toBase58(), term: tc.id.toBase58() },
  vault: { sharePriceBefore: Number(before.totalLp) / Number(before.totalShares || 1n), sharePriceAfter: Number(after.totalLp) / Number(after.totalShares || 1n), idleAfter: after.idleUsdc },
  note: "Steps are real devnet transactions on the upgraded programs. Attacks are simulateTransaction runs against the same live programs; each was rejected with the listed error.",
  steps, attacks,
}), null, 2) + "\n");
console.log("done");
