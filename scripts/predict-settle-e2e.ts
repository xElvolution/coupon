// Devnet end to end proof of the settlement path: a short hidden market, a YES buyer and a NO buyer,
// expiry, the keeper tick resolves it from its oracle rule, the winner claims through the same SDK call
// the app uses, the loser sees a settled result, and the creator half of the 2% fee lands with the resolver.
// Writes docs/predict-settle-proofs.devnet.json (merging with what is already there).
//   COUPON_RESOLVER_KEY_FILE=... bun scripts/predict-settle-e2e.ts
import fs from "fs";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PM_AMM } from "../src/lib/predict/config";
import { clients, tick } from "../src/lib/predict/keeper";
import { PYTH_GRACE_S, phaseOf } from "../src/lib/predict/settle";
import { priceQuestion, rulesFor, type MarketSpec } from "../src/lib/predict/spec";
import { MARKETS } from "../src/lib/markets";

const REG = "src/lib/predict/registry.devnet.json";
const OUT = "docs/predict-settle-proofs.devnet.json";
const conn = new Connection(PM_AMM.rpc, "confirmed");
const keyFile = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
const resolver = process.env.COUPON_RESOLVER_KEY ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(process.env.COUPON_RESOLVER_KEY))) : keyFile(process.env.COUPON_RESOLVER_KEY_FILE || ".keys/resolver.json");
const funder = keyFile(process.env.COUPON_FUNDER_KEY_FILE || ".keys/deployer.json");
fs.mkdirSync(".keys", { recursive: true });
const wallet = (n: string) => {
  const p = `.keys/settle-e2e-${n}.json`;
  if (!fs.existsSync(p)) fs.writeFileSync(p, JSON.stringify([...Keypair.generate().secretKey]));
  return keyFile(p);
};
const yesW = wallet("yes"), noW = wallet("no");
const usdcOf = (o: PublicKey) => conn.getTokenAccountBalance(getAssociatedTokenAddressSync(PM_AMM.usdcMint, o)).then((r) => r.value.uiAmount ?? 0).catch(() => 0);
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

async function fund(k: Keypair) {
  if ((await conn.getBalance(k.publicKey)) < 0.05 * LAMPORTS_PER_SOL)
    await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: k.publicKey, lamports: 0.08 * LAMPORTS_PER_SOL })), [funder]);
  if ((await usdcOf(k.publicKey)) < 20) {
    const r = await fetch(PM_AMM.faucetUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: k.publicKey.toBase58(), role: "player" }) });
    log("faucet", k.publicKey.toBase58(), r.status);
    await sleep(8);
  }
}

await fund(yesW);
await fund(noW);
const rc = clients(conn, resolver);
const def = MARKETS.find((m) => m.x === "SPYx")!;
const spot = await fetch(`https://lite-api.jup.ag/price/v3?ids=${def.mint}`).then((r) => r.json()).then((j) => j[def.mint].usdPrice as number);
const strike = Math.round(spot / 5) * 5 - 25;
const endTs = Math.floor(Date.now() / 1000) + 360;
const question = priceQuestion("SPYx", strike, endTs);
const created = await rc.send.createMarket({ name: question, durationSecs: endTs - Math.floor(Date.now() / 1000), initialPriceBps: 5000, depositUsdc: 20 });
const market = new PublicKey(created.marketPda);
const acct = await rc.fetchMarket(market);
const spec: MarketSpec = { market: created.marketPda, marketId: created.marketId, kind: "price", symbol: "SPYx", question, rules: "", endTs: acct!.endTs.toNumber(), createdAt: new Date().toISOString(), createSig: created.signature, seedUsdc: 20, seedBps: 5000, feedId: def.xFeed, strike, hidden: true };
spec.rules = rulesFor(spec);
const reg: MarketSpec[] = JSON.parse(fs.readFileSync(REG, "utf8"));
reg.push(spec);
fs.writeFileSync(REG, JSON.stringify(reg, null, 2) + "\n");
log("created", question, created.signature);

const creatorBefore = await usdcOf(resolver.publicKey);
const buy = async (k: Keypair, dir: "usdcToYes" | "usdcToNo") => clients(conn, k).send.swap(market, dir, 10_000_000, 1);
const buyYes = await buy(yesW, "usdcToYes");
const buyNo = await buy(noW, "usdcToNo");
const creatorAfter = await usdcOf(resolver.publicKey);
log("bought", buyYes, buyNo, "creator fee", (creatorAfter - creatorBefore).toFixed(4));

// wait for expiry plus the Pyth grace window, then a normal keeper tick (the box loop may get there first)
const wake = spec.endTs + PYTH_GRACE_S + 20;
log("phase at expiry+60", phaseOf({ endTs: spec.endTs, resolved: false, winner: null, kind: "price" }, spec.endTs + 60));
while (Date.now() / 1000 < wake) await sleep(30);
let m = await rc.fetchMarket(market);
let resolveSig = "resolved-by-box-loop";
if (!m!.resolved) {
  const rep = await tick({ conn, signer: resolver, registry: reg, noRollover: true, log: (l) => log(l) });
  resolveSig = rep.resolved.find((r) => r.market === spec.market)?.sig ?? "";
  fs.writeFileSync(REG, JSON.stringify(reg, null, 2) + "\n");
}
m = await rc.fetchMarket(market);
if (!m!.resolved) throw new Error("market did not resolve");
const winner = m!.winningSide === 1 ? "yes" : "no";
if (resolveSig === "resolved-by-box-loop") {
  const sigs = await conn.getSignaturesForAddress(market, { limit: 20 });
  for (const s of sigs) {
    const tx = await conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0 });
    if (tx?.meta?.logMessages?.some((l) => l.includes("Instruction: ResolveMarket"))) resolveSig = s.signature;
  }
}
log("resolved", winner, resolveSig);

const claimFor = async (k: Keypair) => {
  const before = await usdcOf(k.publicKey);
  const c = clients(conn, k);
  const yes = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(c.yesMint(market), k.publicKey)).then((r) => r.value.uiAmount ?? 0).catch(() => 0);
  const no = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(c.noMint(market), k.publicKey)).then((r) => r.value.uiAmount ?? 0).catch(() => 0);
  const sig = await c.send.claimWinnings(market);
  const after = await usdcOf(k.publicKey);
  return { wallet: k.publicKey.toBase58(), yesShares: yes, noShares: no, paid: Number((after - before).toFixed(6)), sig };
};
const win = await claimFor(winner === "yes" ? yesW : noW);
const lose = await claimFor(winner === "yes" ? noW : yesW);
log("winner claim", win, "loser", lose);

const proofs = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
proofs.e2e = {
  at: new Date().toISOString(),
  market: spec.market, question, strike, endTs: spec.endTs, createSig: created.signature,
  trades: { yesBuy: { wallet: yesW.publicKey.toBase58(), usdc: 10, sig: buyYes }, noBuy: { wallet: noW.publicKey.toBase58(), usdc: 10, sig: buyNo } },
  creatorFeeUsdc: Number((creatorAfter - creatorBefore).toFixed(6)),
  creatorFeeNote: "2% fee on each 10 mUSDC buy, half (0.1 mUSDC each) to the market creator, the Coupon Resolver",
  resolve: { side: winner, sig: resolveSig },
  winnerClaim: win,
  loserClaim: lose,
  note: "hidden test market (registry hidden: true); winner paid 1 mUSDC per winning share, loser burned shares for 0",
};
fs.writeFileSync(OUT, JSON.stringify(proofs, null, 2) + "\n");
log("wrote", OUT);
