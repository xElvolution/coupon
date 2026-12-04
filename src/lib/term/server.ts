// Server reads for time aware coupon pools: pool state from chain, the dividend schedule each pool
// is priced against (from the stock's own payout history), and recent trades parsed from the
// program's event logs.
import "server-only";
import { Connection, PublicKey } from "@solana/web3.js";
import { CouponVault } from "../vault/sdk";
import { DEPLOYMENT, RPC_URL } from "../vault/deployment";
import { getSnapshot } from "../cache";
import { withRetry } from "../farm/revenue";
import { TermClient } from "./sdk";
import { TERM_DEPLOYMENT } from "./deployment";
import { couponTerms, type CouponTerms, type TermPoolState } from "./core";

export type TermMarket = { symbol: string; under: string; name: string; maturity: number | null; terms: CouponTerms; pool: (TermPoolState & { address: string; lp: string; initSig?: string }) | null };
export type TermData = { at: number; program: string | null; markets: TermMarket[] };
export type TermTrade = { kind: "sell" | "buy" | "add" | "remove" | "income" | "terms"; user?: string; coupons: number; usdc: number; apyAfter?: number; x?: number; sig: string; ts: number };

const conn = () => new Connection(process.env.KEEPER_RPC || RPC_URL, "confirmed");

async function load(): Promise<TermData> {
  if (!DEPLOYMENT) return { at: Date.now(), program: null, markets: [] };
  const vault = new CouponVault(DEPLOYMENT);
  const tc = TERM_DEPLOYMENT ? new TermClient(vault, TERM_DEPLOYMENT) : null;
  const ms = DEPLOYMENT.markets;
  const c = conn();
  const [snap, infos] = await Promise.all([
    getSnapshot(),
    withRetry(() => c.getMultipleAccountsInfo([...ms.map((m) => vault.keys(m).market), ...(tc ? tc.readKeys(ms) : [])], "confirmed")),
  ]);
  const pools = tc ? tc.parse(ms, infos.slice(ms.length).map((i) => (i ? Buffer.from(i.data) : null))) : {};
  return {
    at: Date.now(),
    program: tc?.id.toBase58() ?? null,
    markets: ms.map((m, i) => {
      const s = snap.markets.find((x) => x.x === m.symbol);
      const mk = infos[i];
      const maturity = mk ? Number(Buffer.from(mk.data).readBigInt64LE(128)) : null;
      const p = pools[m.symbol];
      const dp = TERM_DEPLOYMENT?.pools[m.symbol];
      return {
        symbol: m.symbol, under: s?.under ?? m.symbol.replace(/x$/, ""), name: s?.name ?? m.symbol, maturity,
        terms: s && maturity ? couponTerms(s, maturity) : null,
        pool: p && tc && dp ? { ...p, address: tc.pool(vault.keys(m).d).toBase58(), lp: dp.lp, initSig: dp.initSig } : null,
      };
    }),
  };
}

let cache: { at: number; data: TermData } | null = null;
let inflight: Promise<TermData> | null = null;
export async function getTermData(fresh = false): Promise<TermData> {
  if (!fresh && cache && Date.now() - cache.at < 20_000) return cache.data;
  inflight ??= load().then((d) => { cache = { at: Date.now(), data: d }; return d; }).finally(() => { inflight = null; });
  return inflight;
}

const num = (l: string, k: string) => { const m = l.match(new RegExp(`\\b${k}=(-?\\d+)`)); return m ? Number(m[1]) : 0; };
const str = (l: string, k: string) => l.match(new RegExp(`\\b${k}=([1-9A-HJ-NP-Za-km-z]+)`))?.[1];
const txs = new Map<string, { logs: string[]; ts: number }>();

/** recent trades, liquidity and income events of one term pool */
export async function termActivity(symbol: string): Promise<TermTrade[]> {
  if (!DEPLOYMENT || !TERM_DEPLOYMENT) return [];
  const m = DEPLOYMENT.markets.find((x) => x.symbol === symbol);
  if (!m || !TERM_DEPLOYMENT.pools[symbol]) return [];
  const tc = new TermClient(new CouponVault(DEPLOYMENT), TERM_DEPLOYMENT);
  const c = conn();
  const sigs = (await withRetry(() => c.getSignaturesForAddress(tc.pool(new PublicKey(m.dMint)), { limit: 25 }, "confirmed"))).filter((s) => !s.err);
  const need = sigs.map((s) => s.signature).filter((s) => !txs.has(s));
  for (let i = 0; i < need.length; i += 5) {
    const got = await withRetry(() => c.getTransactions(need.slice(i, i + 5), { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
    got.forEach((t, j) => txs.set(need[i + j], { logs: t?.meta?.logMessages ?? [], ts: t?.blockTime ?? 0 }));
  }
  const out: TermTrade[] = [];
  for (const s of sigs) {
    const t = txs.get(s.signature);
    if (!t) continue;
    for (const l of t.logs) {
      const base = { sig: s.signature, ts: t.ts, user: str(l, "user") };
      if (l.includes("event:term_swap")) {
        const lnAfter = num(l, "ln_rate_after") / 1e18;
        out.push({ ...base, kind: l.includes("side=sell") ? "sell" : "buy", coupons: num(l, "d_amt") / 1e8, usdc: num(l, "usdc") / 1e6, apyAfter: Math.exp(lnAfter) - 1 });
      } else if (l.includes("event:term_add")) out.push({ ...base, kind: "add", coupons: num(l, "d_in") / 1e8, usdc: num(l, "usdc_in") / 1e6 });
      else if (l.includes("event:term_remove")) out.push({ ...base, kind: "remove", coupons: num(l, "d_out") / 1e8, usdc: num(l, "usdc_out") / 1e6, x: num(l, "x_out") / 1e8 });
      else if (l.includes("event:term_income")) out.push({ ...base, kind: "income", coupons: 0, usdc: 0, x: num(l, "x") / 1e8 });
      else if (l.includes("event:term_terms")) out.push({ ...base, kind: "terms", coupons: 0, usdc: num(l, "face") / 1e6 });
    }
  }
  return out;
}
