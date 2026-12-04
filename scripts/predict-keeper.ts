// Coupon Resolver: creates Coupon prediction markets on the pm-AMM (devnet) and settles them
// from Pyth (price markets) or the xStock Token-2022 multiplier on mainnet (dividend markets).
// Usage:
//   bun scripts/predict-keeper.ts seed          create the market set in scripts/predict-markets.json
//   bun scripts/predict-keeper.ts add <json>    create one market from a JSON spec
//   bun scripts/predict-keeper.ts tick          one keeper pass: resolve ended markets, reclaim seed liquidity,
//                                               roll over the next price markets, watchdog alerts
//   bun scripts/predict-keeper.ts resolve       same pass without the rollover
//   bun scripts/predict-keeper.ts watch         tick in a loop (every TICK_S, 5 min)
//   bun scripts/predict-keeper.ts dry           plan a tick without sending anything
// Key: COUPON_RESOLVER_KEY env (JSON byte array), else COUPON_RESOLVER_KEY_FILE, else .keys/resolver.json. Never printed.
// Logs: every line goes to stdout and, when KEEPER_LOG is set, is appended to that file. Alerts also go to KEEPER_ALERTS.
import fs from "fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { PM_AMM } from "../src/lib/predict/config";
import { readMultiplier } from "../src/lib/predict/oracle";
import { tick } from "../src/lib/predict/keeper";
import { TICK_S } from "../src/lib/predict/settle";
import { dividendQuestion, priceQuestion, rulesFor, type MarketSpec } from "../src/lib/predict/spec";
import { MARKETS } from "../src/lib/markets";
import { keypairSigner, sendPolling } from "../src/lib/predict/send";

const REG = "src/lib/predict/registry.devnet.json";
const raw = process.env.COUPON_RESOLVER_KEY ?? fs.readFileSync(process.env.COUPON_RESOLVER_KEY_FILE || ".keys/resolver.json", "utf8");
const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
if (!kp.publicKey.equals(PM_AMM.resolver)) throw new Error("resolver key does not match PM_AMM.resolver");
const conn = new Connection(process.env.PREDICT_RPC || PM_AMM.rpc, "confirmed");
const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
const client = PmAmmClient.fromProvider(provider, PM_AMM.programId, PM_AMM.usdcMint);
// confirm by polling: the default websocket confirmation hangs under Bun
client.sendIxs = (ixs, signers = []) => sendPolling(conn, ixs, kp.publicKey, keypairSigner(kp), signers);

const load = (): MarketSpec[] => JSON.parse(fs.readFileSync(REG, "utf8"));
const save = (r: MarketSpec[]) => fs.writeFileSync(REG, JSON.stringify(r, null, 2) + "\n");

interface Input { kind: "price" | "dividend"; symbol: string; strike?: number; endTs: number; seedBps?: number; seedUsdc?: number; hidden?: boolean }

async function create(i: Input): Promise<MarketSpec> {
  const def = MARKETS.find((m) => m.x === i.symbol);
  if (!def) throw new Error(`unknown symbol ${i.symbol}`);
  const now = Math.floor(Date.now() / 1000);
  if (i.endTs - now < 300) throw new Error("markets must run at least 300 s");
  const base = i.kind === "dividend" ? await readMultiplier(def.mint, now) : null;
  const question = i.kind === "price" ? priceQuestion(i.symbol, i.strike!, i.endTs) : dividendQuestion(i.symbol, i.endTs);
  if (Buffer.byteLength(question) > 64) throw new Error(`name too long: ${question}`);
  const seedUsdc = i.seedUsdc ?? 90;
  // durationSecs counts from the creation transaction; aim it at endTs
  const r = await client.send.createMarket({ name: question, durationSecs: i.endTs - Math.floor(Date.now() / 1000), initialPriceBps: i.seedBps ?? 5000, depositUsdc: seedUsdc });
  const m = await client.fetchMarket(new PublicKey(r.marketPda));
  const spec: MarketSpec = {
    market: r.marketPda, marketId: r.marketId, kind: i.kind, symbol: i.symbol, question,
    rules: "", endTs: m ? m.endTs.toNumber() : i.endTs, createdAt: new Date().toISOString(), createSig: r.signature, seedUsdc, seedBps: i.seedBps ?? 5000,
    ...(i.kind === "price" ? { feedId: def.xFeed, strike: i.strike } : { mint: def.mint, baseMultiplier: base!.effective }),
    ...(i.hidden ? { hidden: true } : {}),
  };
  spec.rules = rulesFor(spec);
  const reg = load();
  reg.push(spec);
  save(reg);
  console.log("created", spec.marketId, question, r.signature);
  return spec;
}

function logLine(line: string) {
  const l = `${new Date().toISOString()} ${line}`;
  console.log(l);
  if (process.env.KEEPER_LOG) fs.appendFileSync(process.env.KEEPER_LOG, l + "\n");
  if (process.env.KEEPER_ALERTS && line.startsWith("ALERT")) fs.appendFileSync(process.env.KEEPER_ALERTS, l + "\n");
}

async function pass(opts: { dry?: boolean; noRollover?: boolean } = {}) {
  const reg = load();
  const rep = await tick({ conn, signer: opts.dry ? null : kp, registry: reg, log: logLine, noRollover: opts.noRollover });
  // keep the registry file in step when it is writable (box checkout); the chain stays the source of truth
  if (!opts.dry && rep.resolved.length && process.env.KEEPER_WRITE_REGISTRY !== "0") save(reg);
  logLine(`tick resolved=${rep.resolved.length} waiting=${rep.waiting.length} reclaimed=${rep.reclaimed.length} created=${rep.created.length} overdue=${rep.overdue.length} sol=${rep.balances.sol.toFixed(4)} musdc=${rep.balances.usdc.toFixed(2)}`);
  if (process.env.KEEPER_REPORT) fs.writeFileSync(process.env.KEEPER_REPORT, JSON.stringify(rep, null, 2) + "\n");
  return rep;
}

const cmd = process.argv[2];
if (cmd === "seed") {
  const list: Input[] = JSON.parse(fs.readFileSync("scripts/predict-markets.json", "utf8"));
  const have = new Set(load().map((s) => `${s.kind}:${s.symbol}:${s.endTs}:${s.strike ?? ""}`));
  for (const i of list) {
    if ([...have].some((h) => h.startsWith(`${i.kind}:${i.symbol}:`) && h.endsWith(`:${i.strike ?? ""}`) && Math.abs(Number(h.split(":")[2]) - i.endTs) < 120)) continue;
    await create(i);
  }
} else if (cmd === "add") {
  await create(JSON.parse(process.argv[3]));
} else if (cmd === "tick") {
  console.log(JSON.stringify(await pass(), null, 2));
} else if (cmd === "resolve") {
  console.log(JSON.stringify(await pass({ noRollover: true }), null, 2));
} else if (cmd === "dry") {
  console.log(JSON.stringify(await pass({ dry: true }), null, 2));
} else if (cmd === "watch") {
  for (;;) {
    await pass().catch((e) => logLine(`ALERT tick error ${String(e).slice(0, 200)}`));
    // wake on the next TICK_S boundary so the UI ETA matches
    const now = Date.now() / 1000;
    await new Promise((r) => setTimeout(r, (TICK_S - (now % TICK_S) + 5) * 1000));
  }
} else {
  console.log("usage: seed | add <json> | tick | resolve | dry | watch");
}
