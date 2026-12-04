// Devnet proof of perps order management against the real Pyth SOL/USD account. Needs the keeper
// running (PERPS_CLUSTER=devnet bun scripts/perps-keeper.ts watch): every order below is filled,
// moved or pruned by the keeper key, never by the test wallet.
//   bun scripts/perps-orders-e2e.ts
// Covers: partial take profits (TP1 half, TP2 rest) with the stop loss cancelled when the position
// goes flat; stop loss cancelling its take profit; trailing stop (bps) moved and filled by the keeper;
// reduce only limit close; edits; manual close cancelling protection orders; stale order pruned after
// a close from an older client; reverse; close all; market slippage guard.
// Writes docs/perps-orders-proofs.devnet.json as it goes. Keys are never printed.
import fs from "fs";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PerpsClient, TOKEN_2022, decodePrice, ORDER_KIND, decodeOrder, type Side } from "../src/lib/perps/sdk";
import { trailStop } from "../src/lib/perps/orders";
import { keypairSigner, sendPolling } from "../src/lib/predict/send";
import { CouponVault } from "../src/lib/vault/sdk";
import { DEPLOYMENT } from "../src/lib/vault/deployment";
import reg from "../src/lib/perps/registry.devnet.json";

const conn = new Connection(process.env.PERPS_RPC || reg.rpc, "confirmed");
const client = new PerpsClient(new PublicKey(reg.programId));
const load = (f: string, env?: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env && process.env[env] ? process.env[env]! : fs.readFileSync(f, "utf8"))));
const WALLET = ".keys/pro-perps.json";
if (!fs.existsSync(WALLET)) fs.writeFileSync(WALLET, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
const user = load(WALLET);
const funder = load(".keys/deployer.json", "COUPON_ADMIN_KEY");
const usdc = new PublicKey(reg.usdcMint);
const ata = getAssociatedTokenAddressSync(usdc, user.publicKey, false, TOKEN_2022);
const m = reg.markets.find((x) => x.symbol === "SOL")!;
const market = new PublicKey(m.market);
const priceAcc = new PublicKey(m.priceAccount);
const U = (usd: number) => BigInt(Math.round(usd * 1e6));
const OUT = "docs/perps-orders-proofs.devnet.json";
type Row = { step: string; sig?: string; by: string; detail?: string };
const rows: Row[] = [];
let status = "running";
const flush = () => fs.writeFileSync(OUT, JSON.stringify({
  cluster: "devnet", program: reg.programId, market: m.market, pythPriceAccount: m.priceAccount, pythFeed: `Crypto.SOL/USD ${m.feedId}`,
  wallet: user.publicKey.toBase58(), keeper: reg.keeper, at: new Date().toISOString(), status,
  note: "Devnet transactions against coupon_perps and the real Pyth SOL/USD receiver account. Rows by keeper were sent by the keeper process (scripts/perps-keeper.ts watch); rows without a signature are checks or expected rejections (simulated, never landed).",
  flows: rows,
}, null, 2) + "\n");
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const add = (r: Row) => { rows.push(r); log(r.step, r.sig ?? "", r.detail ?? ""); flush(); };
const assert = (c: unknown, msg: string) => { if (!c) throw new Error(`assertion failed: ${msg}`); };

async function send(step: string, ixs: Parameters<typeof sendPolling>[1], detail?: string, signer = user, extra: Keypair[] = []) {
  const sig = await sendPolling(conn, ixs, signer.publicKey, keypairSigner(signer), extra);
  add({ step, sig, by: signer === funder ? "faucet admin" : "test wallet", detail });
  return sig;
}
async function price() {
  for (let i = 0; ; i++) {
    const p = decodePrice(await conn.getAccountInfo(priceAcc));
    if (p && Date.now() / 1000 - p.publishTime < 45) return p;
    if (i > 60) throw new Error("Pyth SOL/USD is stale on devnet");
    await sleep(3000);
  }
}
async function pos(side: Side) {
  const all = await client.fetchPositions(conn, user.publicKey);
  return all.find((p) => p.market.equals(market) && p.side === side) ?? null;
}
const gone = async (k: PublicKey) => !(await conn.getAccountInfo(k));
/** waits for `done`, then records the keeper's transaction on `account` */
async function keeper(step: string, account: PublicKey, done: () => Promise<boolean>, timeoutS = 600, detail?: () => Promise<string>) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutS * 1000) {
    if (await done()) {
      for (let i = 0; i < 5; i++) {
        const sigs = await conn.getSignaturesForAddress(account, { limit: 8 });
        for (const s of sigs) {
          if (s.err) continue;
          const tx = await conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
          if (tx?.transaction.message.getAccountKeys().get(0)?.toBase58() === reg.keeper) {
            add({ step, sig: s.signature, by: "keeper", detail: detail ? await detail() : undefined });
            return s.signature;
          }
        }
        await sleep(2000);
      }
      throw new Error(`${step}: done, but no keeper transaction found`);
    }
    await sleep(3000);
  }
  throw new Error(`${step}: keeper did not act in ${timeoutS}s`);
}
let nonce = BigInt(Date.now());
const place = (kind: number, side: Side, trigger: bigint, size: bigint, collateral = 0n, trail?: { dist: bigint; bps: number }) => {
  const n = nonce++;
  return { n, key: client.order(user.publicKey, n), ix: client.placeOrder(user.publicKey, market, usdc, ata, n, kind, side, trigger, size, collateral, trail ? { ...trail, price: priceAcc } : undefined) };
};
const openIx = async (side: Side, size: number, coll: number, slipBps = 50) => {
  const p = await price();
  return client.open(user.publicKey, market, priceAcc, usdc, ata, side, U(size), U(coll), U(side === 0 ? (p.price + p.conf) * (1 + slipBps / 10_000) : (p.price - p.conf) * (1 - slipBps / 10_000)));
};
const closeIx = async (side: Side, size = 0, orders: PublicKey[] = []) => {
  const p = await price();
  return client.close(user.publicKey, market, priceAcc, usdc, ata, side, U(size), U(side === 0 ? (p.price - p.conf) * 0.99 : (p.price + p.conf) * 1.01), orders);
};

/** E2E_ONLY=trail: a wide trailing stop whose mark the keeper moves up (update_trail), then cancelled; appends to the proof file */
async function trailMove() {
  if (fs.existsSync(OUT)) rows.push(...(JSON.parse(fs.readFileSync(OUT, "utf8")).flows as Row[]).filter((r) => !r.step.startsWith("trail move:")));
  await send("trail move: market open long $300 at 10x", [await openIx(0, 300, 30)]);
  const tr = place(ORDER_KIND.TRAILING_STOP, 0, 0n, 0n, 0n, { dist: 0n, bps: 300 });
  await send("trail move: trailing stop 3% behind the best price", [tr.ix]);
  const o0 = decodeOrder(tr.key, (await conn.getAccountInfo(tr.key))!.data);
  await keeper("trail move: keeper raises the high water mark from the Pyth print (update_trail)", tr.key, async () => {
    const a = await conn.getAccountInfo(tr.key);
    return !!a && decodeOrder(tr.key, a.data).hwm > o0.hwm;
  }, 2400, async () => {
    const o1 = decodeOrder(tr.key, (await conn.getAccountInfo(tr.key))!.data);
    return `mark ${(Number(o0.hwm) / 1e6).toFixed(4)} -> ${(Number(o1.hwm) / 1e6).toFixed(4)}, stop ${(Number(trailStop(o1)) / 1e6).toFixed(4)}`;
  });
  await send("trail move: close the long; the trailing stop is cancelled in the same transaction", [await closeIx(0, 0, [tr.key])]);
  assert(await gone(tr.key), "trailing stop closed with the position");
  status = "all checks passed";
  flush();
}

async function main() {
  if (process.env.E2E_ONLY === "trail") return trailMove();
  if (!DEPLOYMENT) throw new Error("no Coupon deployment");
  const vault = new CouponVault(DEPLOYMENT);
  if ((await conn.getBalance(user.publicKey)) < 0.08e9) await send("fund the test wallet with 0.12 SOL for rent and fees", [SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: user.publicKey, lamports: 0.12e9 })], undefined, funder);
  if ((await conn.getBalance(new PublicKey(reg.keeper))) < 0.1e9) await send("top up the keeper with 0.15 SOL", [SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: new PublicKey(reg.keeper), lamports: 0.15e9 })], undefined, funder);
  await send("faucet: 5,000 test USDC", [
    createAssociatedTokenAccountIdempotentInstruction(user.publicKey, ata, user.publicKey, usdc, TOKEN_2022),
    vault.adminMint(funder.publicKey, usdc, ata, U(5_000)),
  ], undefined, user, [funder]);
  for (const s of [0, 1] as Side[]) if (await pos(s)) await send(`flatten leftover ${s ? "short" : "long"}`, [await closeIx(s)]);

  // ---- 1. market open with a slippage guard: a guard tighter than the band is refused
  let p = await price();
  const tight = client.open(user.publicKey, market, priceAcc, usdc, ata, 0, U(400), U(40), U(p.price - p.conf));
  const sim = await conn.simulateTransaction(new (await import("@solana/web3.js")).Transaction({ feePayer: user.publicKey, ...(await conn.getLatestBlockhash()) }).add(tight));
  assert(JSON.stringify(sim.value.err).includes('"Custom":11'), "tight slippage guard refused");
  add({ step: "market long with acceptable price under the ask is refused (max slippage guard)", by: "check", detail: "rejected with custom error 11" });
  await send("market open long $400 at 10x, max slippage 0.5%", [await openIx(0, 400, 40, 50)], `Pyth SOL/USD ${p.price.toFixed(4)} conf ${p.conf.toFixed(4)}`);

  // ---- 2. partial TP: TP1 half at the mark (fills now), TP2 far, SL far; then TP2 edited to fill; SL cancelled with it
  p = await price();
  const sl = place(ORDER_KIND.STOP_LOSS, 0, U(p.price * 0.6), 0n);
  const tp2 = place(ORDER_KIND.TAKE_PROFIT, 0, U(p.price * 1.6), 0n);
  await send("stop loss on the whole long at -40% and TP2 on the rest at +60%", [sl.ix, tp2.ix]);
  p = await price();
  const tp1 = place(ORDER_KIND.TAKE_PROFIT, 0, U(p.price * 0.997), U(200));
  await send("TP1: take profit on half ($200) just under the mark", [tp1.ix], `trigger ${(p.price * 0.997).toFixed(4)}, mark ${p.price.toFixed(4)}`);
  await keeper("keeper fills TP1 (half the long)", tp1.key, () => gone(tp1.key));
  let lp = await pos(0);
  assert(lp && lp.size === U(200), "half the long left");
  assert(!(await gone(sl.key)) && !(await gone(tp2.key)), "stop loss and TP2 stay while the position is open");
  add({ step: "result: TP1 filled, $200 left, stop loss and TP2 still open", by: "check" });
  p = await price();
  await send("edit TP2 down to just under the mark", [client.editOrder(user.publicKey, tp2.key, U(p.price * 0.997), 0n)], `new trigger ${(p.price * 0.997).toFixed(4)}`);
  await keeper("keeper fills TP2 and cancels the stop loss in the same transaction", tp2.key, async () => (await gone(tp2.key)) && (await gone(sl.key)));
  assert(!(await pos(0)), "long flat");
  add({ step: "result: long flat, stop loss account closed and its rent refunded", by: "check" });

  // ---- 3. stop loss fills on a short and cancels its take profit
  await send("market open short $300 at 10x", [await openIx(1, 300, 30)]);
  p = await price();
  const stp = place(ORDER_KIND.TAKE_PROFIT, 1, U(p.price * 0.5), 0n);
  const ssl = place(ORDER_KIND.STOP_LOSS, 1, U(p.price * 0.997), 0n);
  await send("take profit at -50% and a stop loss just under the mark on the short", [stp.ix, ssl.ix], `stop ${(p.price * 0.997).toFixed(4)}, mark ${p.price.toFixed(4)}`);
  await keeper("keeper fills the stop loss and cancels the take profit", ssl.key, async () => (await gone(ssl.key)) && (await gone(stp.key)));
  assert(!(await pos(1)), "short flat");

  // ---- 4. trailing stop: 0.05% behind the best price; the keeper moves the mark and fills on the pullback
  await send("market open long $300 at 10x", [await openIx(0, 300, 30)]);
  const tr = place(ORDER_KIND.TRAILING_STOP, 0, 0n, 0n, 0n, { dist: 0n, bps: 5 });
  await send("trailing stop 0.05% behind the best price (starts at the current price)", [tr.ix]);
  const start = decodeOrder(tr.key, (await conn.getAccountInfo(tr.key))!.data);
  add({ step: "trailing stop placed", by: "check", detail: `high water mark ${(Number(start.hwm) / 1e6).toFixed(4)}, stop ${(Number(trailStop(start)) / 1e6).toFixed(4)}` });
  await keeper("keeper fills the trailing stop on a pullback", tr.key, () => gone(tr.key), 1500);
  assert(!(await pos(0)), "long closed by the trailing stop");

  // ---- 5. reduce only limit close: half at the bid, keeper fills; the rest closed by hand cancels its stop loss
  await send("market open long $300 at 10x", [await openIx(0, 300, 30)]);
  p = await price();
  const lc = place(ORDER_KIND.LIMIT_CLOSE, 0, U((p.price - p.conf) * 0.997), U(150));
  const lsl = place(ORDER_KIND.STOP_LOSS, 0, U(p.price * 0.6), 0n);
  await send("reduce only limit close of $150 at the bid and a stop loss", [lc.ix, lsl.ix], `limit ${((p.price - p.conf) * 0.997).toFixed(4)}`);
  await keeper("keeper fills the reduce only limit close", lc.key, () => gone(lc.key));
  lp = await pos(0);
  assert(lp && lp.size === U(150), "$150 left");
  await send("close the rest by hand; the stop loss is cancelled in the same transaction", [await closeIx(0, 0, [lsl.key])]);
  assert(await gone(lsl.key), "stop loss closed with the position");

  // ---- 6. stale order: closed by an older client that does not pass orders, reopened; the keeper prunes it
  await send("market open long $300 at 10x", [await openIx(0, 300, 30)]);
  p = await price();
  const old = place(ORDER_KIND.TAKE_PROFIT, 0, U(p.price * 1.5), 0n);
  await send("take profit at +50%", [old.ix]);
  await send("close without passing the order (older client), then open a new long", [await closeIx(0), await openIx(0, 300, 30)]);
  await keeper("keeper prunes the stale take profit, rent back to the owner", old.key, () => gone(old.key));
  assert(!!(await pos(0)), "new position untouched");

  // ---- 7. reverse: close the long and open a short of the same size in one transaction
  lp = await pos(0);
  await send("reverse: close the $300 long and open a $300 short in one transaction", [await closeIx(0), await openIx(1, 300, 30)]);
  assert(!(await pos(0)) && (await pos(1))?.size === U(300), "reversed");

  // ---- 8. close all: long and short closed in one transaction
  await send("market open long $200 at 10x", [await openIx(0, 200, 20)]);
  await send("close all positions in one transaction", [await closeIx(0), await closeIx(1)]);
  assert(!(await pos(0)) && !(await pos(1)), "all flat");

  status = "all checks passed";
  flush();
  log("done", rows.length, "rows", OUT);
}
main().catch((e) => { status = `stopped: ${String(e).slice(0, 200)}`; flush(); console.error(String(e).slice(0, 600)); process.exit(1); });
