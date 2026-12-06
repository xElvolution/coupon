// Devnet proofs for time aware coupon pools (coupon_term), using the app's SDK builders.
// Trades are signed by the test wallet (.keys/pools-tester.json, Privy does not run on localhost);
// set_terms is signed by the keeper/admin; claim_income is permissionless.
//   ADMIN_KEY=/path/deployer.json bun --conditions=react-server scripts/term-proofs.ts
import { Connection, Keypair, Transaction, sendAndConfirmTransaction, type TransactionInstruction, PublicKey } from "@solana/web3.js";
import fs from "fs";
import { CouponVault, type Deployment } from "../src/lib/vault/sdk";
import vdep from "../src/lib/vault/deployment.devnet.json";
import tdep from "../src/lib/term/deployment.devnet.json";
import { TermClient, type TermDeployment } from "../src/lib/term/sdk";
import { curve, daysUntil, couponTerms } from "../src/lib/term/core";
import { getSnapshot } from "../src/lib/cache";
import { withRetry } from "../src/lib/farm/revenue";

const conn = new Connection(process.env.RPC ?? "https://api.devnet.solana.com", "confirmed");
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
const admin = load(process.env.ADMIN_KEY ?? ".keys/deployer.json");
const user = load(".keys/pools-tester.json");
const vault = new CouponVault(vdep as unknown as Deployment);
const tc = new TermClient(vault, tdep as TermDeployment);
const m = vault.dep.markets.find((x) => x.symbol === "AAPLx" && !x.testOnly)!;
const k = tc.keys(m);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const steps: unknown[] = [];

async function state() {
  const infos = await withRetry(() => conn.getMultipleAccountsInfo(tc.readKeys([m])));
  const s = tc.parse([m], infos.map((i) => i?.data as Buffer))[m.symbol];
  const c = curve(s)!;
  return { s, c, view: { coupons: s.rd, usdc: +s.ru.toFixed(6), face: +s.face.toFixed(6), paysInDays: daysUntil(s.payoutTs), price: +c.price.toFixed(6), impliedApyPct: +(c.impliedApy * 100).toFixed(4), lpSupply: s.supply, incomeX: s.incomeX } };
}
async function send(label: string, ixs: TransactionInstruction[], signer: Keypair, quote?: unknown) {
  const before = (await state()).view;
  const sig = await withRetry(() => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [signer], { commitment: "confirmed" }));
  await sleep(1500);
  const tx = await withRetry(() => conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
  const events = (tx?.meta?.logMessages ?? []).filter((l) => l.includes("event:")).map((l) => l.replace(/^Program log: /, ""));
  const after = (await state()).view;
  console.log(label, sig, events.join(" | "), before.impliedApyPct, "->", after.impliedApyPct);
  steps.push({ step: label, sig, solscan: `https://solscan.io/tx/${sig}?cluster=devnet`, signer: signer.publicKey.toBase58(), quote, before, after, events, at: new Date((tx?.blockTime ?? 0) * 1000).toISOString() });
}
const bal = async (mint: PublicKey, owner: PublicKey) => BigInt((await conn.getTokenAccountBalance(vault.ata(mint, owner)).catch(() => ({ value: { amount: "0" } }))).value.amount);

// coupons for the tester
if ((await bal(k.d, user.publicKey)) < 400_000_000n) {
  if ((await bal(k.x, user.publicKey)) < 400_000_000n) await send("faucet AAPLx", vault.faucet(user.publicKey, k.x), user);
  await send("split 4 AAPLx", vault.split(user.publicKey, m, 400_000_000n), user);
}
// 1. sell 2 coupons early (cash out at a discount)
{
  const { c } = await state();
  const q = c.sell(2)!;
  await send("sell 2 coupons", tc.sell(user.publicKey, m, 200_000_000n, BigInt(Math.floor(q.usdc * 0.99 * 1e6))), user, { usdcOut: q.usdc, avgPrice: q.avg });
}
// 2. buy 1 coupon (lock the implied yield)
{
  const { c } = await state();
  const q = c.buy(1)!;
  await send("buy 1 coupon", tc.buy(user.publicKey, m, 100_000_000n, BigInt(Math.ceil(q.usdc * 1.01 * 1e6))), user, { usdcIn: q.usdc, avgPrice: q.avg });
}
// 3. add liquidity 1 coupon + matching USDC
{
  const { s } = await state();
  const usdc = (s.ru / s.rd) * 1;
  await send("add liquidity", tc.add(user.publicKey, m, 100_000_000n, BigInt(Math.ceil(usdc * 1.01 * 1e6)), 0n), user, { usdcMax: usdc * 1.01 });
}
// 4. claim the pool's dividend income (permissionless)
await send("claim income", [tc.claimIncome(user.publicKey, m)], user);
// 5. remove half of the LP
{
  const lp = await bal(k.tlp!, user.publicKey);
  await send("remove liquidity 50%", tc.remove(user.publicKey, m, lp / 2n, 0n, 0n), user, { lp: Number(lp / 2n) / 1e8 });
}
// 6. keeper refreshes the terms from the dividend calendar
{
  const snap = await getSnapshot();
  const sm = snap.markets.find((x) => x.x === "AAPLx")!;
  const mk = await conn.getAccountInfo(k.market);
  const t = couponTerms(sm, Number(mk!.data.readBigInt64LE(128)))!;
  await send("set terms (keeper)", [tc.setTerms(admin.publicKey, m, BigInt(Math.round(t.face * 1e6)), t.payoutTs, t.nextTs)], admin, { face: t.face, payoutTs: t.payoutTs, nextTs: t.nextTs });
}
const out = {
  program: tc.id.toBase58(), cluster: "devnet", pool: k.tpool.toBase58(), market: "AAPLx coupon (d)",
  pools: Object.fromEntries(Object.entries((tdep as TermDeployment).pools).map(([s, p]) => [s, { ...p, solscan: p.initSig ? `https://solscan.io/tx/${p.initSig}?cluster=devnet` : undefined }])),
  note: "Seeded at the price the projected dividends imply at an 8% discount rate. Prices move with trades along a rate anchored logit curve and converge to face as the payout date nears.",
  steps,
};
fs.writeFileSync("docs/term-proofs.devnet.json", JSON.stringify(out, null, 2) + "\n");
