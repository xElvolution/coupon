// Coupon Resolver: creates Coupon prediction markets on the pm-AMM (devnet) and settles them
// from Pyth (price markets) or the xStock Token-2022 multiplier on mainnet (dividend markets).
// Usage:
//   bun scripts/predict-keeper.ts seed          create the market set in scripts/predict-markets.json
//   bun scripts/predict-keeper.ts add <json>    create one market from a JSON spec
//   bun scripts/predict-keeper.ts resolve       settle every ended market once
//   bun scripts/predict-keeper.ts watch         settle in a loop (every 60 s)
// Key: COUPON_RESOLVER_KEY env (JSON byte array), else .keys/resolver.json. Never printed.
import fs from "fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { PM_AMM } from "../src/lib/predict/config";
import { pythSettlement, readMultiplier } from "../src/lib/predict/oracle";
import { dividendQuestion, priceQuestion, rulesFor, type MarketSpec } from "../src/lib/predict/spec";
import { MARKETS } from "../src/lib/markets";
import { keypairSigner, sendPolling } from "../src/lib/predict/send";

const REG = "src/lib/predict/registry.devnet.json";
const raw = process.env.COUPON_RESOLVER_KEY ?? fs.readFileSync(".keys/resolver.json", "utf8");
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

async function resolveAll() {
  const reg = load();
  const now = Math.floor(Date.now() / 1000);
  for (const s of reg) {
    if (s.resolution || s.endTs > now) continue;
    const m = await client.fetchMarket(new PublicKey(s.market));
    if (!m) continue;
    let side: "yes" | "no" | null = null;
    let value = 0, observedAt = 0, source = "", ref = "";
    if (s.kind === "price") {
      const p = await pythSettlement(s.feedId!, s.endTs).catch(() => null);
      if (!p) { console.log("waiting for a Pyth print", s.marketId, s.question); continue; }
      side = p.price > s.strike! ? "yes" : "no";
      value = p.price; observedAt = p.publishTime; source = p.source; ref = p.ref;
    } else {
      const r = await readMultiplier(s.mint!, s.endTs);
      side = r.effective > s.baseMultiplier! ? "yes" : "no";
      value = r.effective; observedAt = r.slot; source = "xstock-multiplier"; ref = s.mint!;
    }
    let sig = "";
    if (m.resolved) {
      sig = "already-resolved";
    } else {
      sig = await client.send.resolveMarket(new PublicKey(s.market), side);
    }
    s.resolution = { side, sig, at: new Date().toISOString(), source, value, observedAt, ref };
    save(reg);
    console.log("resolved", s.marketId, s.question, side.toUpperCase(), value, sig);
  }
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
} else if (cmd === "resolve") {
  await resolveAll();
} else if (cmd === "watch") {
  for (;;) {
    await resolveAll().catch((e) => console.error("resolve error", String(e).slice(0, 200)));
    await new Promise((r) => setTimeout(r, 60_000));
  }
} else {
  console.log("usage: seed | add <json> | resolve | watch");
}
