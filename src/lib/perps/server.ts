import "server-only";
import fs from "node:fs";
import path from "node:path";
import { Connection, PublicKey } from "@solana/web3.js";
import { PerpsClient, decodePrice, fundingRateHour, type MarketState } from "./sdk";
import { PERP_SPECS } from "./markets";
import type { PerpsRegistry } from "./config";
import localReg from "./registry.local.json";
import devnetReg from "./registry.devnet.json";
import mainnetReg from "./registry.mainnet-beta.json";
import { PERPS_CLUSTER as CLUSTER } from "./config";

/** read fresh: the setup script rewrites the registry while the server runs */
export function registry(): PerpsRegistry {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), `src/lib/perps/registry.${CLUSTER}.json`), "utf8"));
  } catch {
    return (CLUSTER === "mainnet-beta" ? mainnetReg : CLUSTER === "devnet" ? devnetReg : localReg) as PerpsRegistry;
  }
}
export const serverRpc = () => process.env.PERPS_RPC || registry().rpc;
let _conn: Connection | null = null;
let _rpc = "";
export function perpsConn() {
  const rpc = serverRpc();
  if (!_conn || _rpc !== rpc) { _conn = new Connection(rpc, { commitment: "confirmed", disableRetryOnRateLimit: true }); _rpc = rpc; }
  return _conn;
}

/** a fill; `wallet` is the position owner (also for keeper fills and liquidations), `signer` who sent it */
export interface PerpTrade { sig: string; ts: number; symbol: string; kind: "open" | "close" | "liquidation" | "limit" | "take profit" | "stop loss" | "trailing stop" | "limit close"; side: "long" | "short"; size: number; price: number; wallet: string; signer?: string; nonce?: string }
/** order lifecycle events that are not fills: placed, edited, cancelled by the owner, cancelled with the position (one cancels the other), or dropped as stale */
export interface PerpOrderEvent { sig: string; ts: number; symbol: string; owner: string; kind: "placed" | "edited" | "cancelled" | "cancelled with position" | "stale removed"; orderKind?: number; nonce?: string; count?: number; trigger?: number }
/** funding: a position's settlement (skew funding and dividend carry since its last change), a market accrual, or a dividend booking */
export interface PerpFunding { sig: string; ts: number; symbol: string; kind: "settled" | "accrued" | "dividend"; owner?: string; side?: "long" | "short"; amount?: number; longPer1k?: number; shortPer1k?: number }
export interface PerpMarketLive {
  symbol: string; name: string; underlying: string; category: string; kind: "xstock" | "crypto"; pythSymbol: string; mint: string; feedId: string;
  market: string; priceAccount: string;
  price: number; conf: number; publishTime: number; change24h: number | null;
  maxLeverage: number; maxOi: number; longOi: number; shortOi: number; multiplier: number; dividends: number;
  fundingLongHour: number; fundingShortHour: number; idxLong: string; idxShort: string; lastFundingTs: number;
  volume24h: number; trades24h: number;
}
export interface PerpsState {
  at: number; cluster: string; live: boolean; programId: string; usdcMint: string; keeper: string;
  params: { openFeeBps: number; liqFeeBps: number; maintBps: number; maxConfBps: number; maxAge: number; fundBpsHour: number; paused: number } | null;
  pool: { vault: number; collateral: number; escrow: number; traderPnl: number; nav: number; lpSupply: number; sharePrice: number } | null;
  markets: PerpMarketLive[];
  trades: PerpTrade[];
  orderEvents?: PerpOrderEvent[];
  funding?: PerpFunding[];
  error?: string;
}

const tradeCache = new Map<string, { fills: PerpTrade[]; events: PerpOrderEvent[]; funding: PerpFunding[] }>();
const posOwner = new Map<string, string>();

/** who owns the position each top level perps instruction touches, in order (keeper fills name the owner) */
async function instructionOwners(conn: Connection, programId: string, keys: string[], ixs: { programIdIndex: number; accountKeyIndexes: number[]; data: Uint8Array }[]) {
  const out: { tag: number; owner: string }[] = [];
  for (const ix of ixs) {
    if (keys[ix.programIdIndex] !== programId) continue;
    const tag = ix.data[0];
    const acc = (i: number) => keys[ix.accountKeyIndexes[i]];
    let owner = acc(0);
    if (tag === 12) owner = acc(10);
    else if (tag === 16) owner = acc(3);
    else if (tag === 15) owner = "";
    else if (tag === 9) {
      if (ix.accountKeyIndexes.length > 11) owner = acc(11);
      else {
        const pos = acc(4);
        if (!posOwner.has(pos)) {
          const a = await conn.getAccountInfo(new PublicKey(pos)).catch(() => null);
          if (a && a.data.length >= 40) posOwner.set(pos, new PublicKey(a.data.subarray(8, 40)).toBase58());
        }
        owner = posOwner.get(pos) ?? acc(0);
      }
    }
    out.push({ tag, owner });
  }
  return out;
}

function parseLogs(sig: string, ts: number, logs: string[], keys: string[], markets: Map<string, string>, programId: string, owners: { tag: number; owner: string }[]) {
  const symbol = keys.map((k) => markets.get(k)).find(Boolean);
  const fills: PerpTrade[] = [];
  const events: PerpOrderEvent[] = [];
  const funding: PerpFunding[] = [];
  if (!symbol) return { fills, events, funding };
  const num = (l: string, k: string) => Number(l.match(new RegExp(`${k}=(-?\\d+)`))?.[1] ?? 0);
  const str = (l: string, k: string) => l.match(new RegExp(`${k}=(\\d+)`))?.[1];
  let idx = -1;
  for (const raw of logs) {
    if (raw === `Program ${programId} invoke [1]`) { idx++; continue; }
    if (!raw.startsWith("Program log: ")) continue;
    const l = raw.slice(13);
    const who = owners[idx]?.owner || keys[0];
    const kind: PerpTrade["kind"] | null = l.startsWith("open ") ? "open" : l.startsWith("close ") ? "close" : l.startsWith("liquidated ") ? "liquidation"
      : l.startsWith("limit filled") ? "limit" : l.startsWith("take profit filled") ? "take profit" : l.startsWith("stop loss filled") ? "stop loss"
      : l.startsWith("trailing stop filled") ? "trailing stop" : l.startsWith("limit close filled") ? "limit close" : null;
    if (kind) {
      fills.push({ sig, ts, symbol, kind, side: num(l, "side") === 0 ? "long" : "short", size: num(l, "size") / 1e6, price: num(l, "price") / 1e6, wallet: who, signer: keys[0], nonce: str(l, "nonce") });
      continue;
    }
    if (l.startsWith("funding settled")) { funding.push({ sig, ts, symbol, kind: "settled", owner: who, side: num(l, "side") === 0 ? "long" : "short", amount: num(l, "amount") / 1e6 }); continue; }
    // index deltas are per USD of notional at 1e12: per $1,000 that is delta / 1e9
    if (l.startsWith("funding accrued")) { funding.push({ sig, ts, symbol, kind: "accrued", longPer1k: num(l, "long") / 1e9, shortPer1k: num(l, "short") / 1e9 }); continue; }
    if (l.startsWith("dividend booked")) { const d = num(l, "per_notional_1e12") / 1e9; funding.push({ sig, ts, symbol, kind: "dividend", longPer1k: d, shortPer1k: -d }); continue; }
    const base = { sig, ts, symbol, owner: who };
    if (l.startsWith("order placed")) events.push({ ...base, kind: "placed", orderKind: num(l, "kind"), nonce: str(l, "nonce"), trigger: num(l, "trigger") / 1e6 });
    else if (l.startsWith("order edited")) events.push({ ...base, kind: "edited", nonce: str(l, "nonce"), trigger: num(l, "trigger") / 1e6 });
    else if (l.startsWith("orders cancelled with position")) events.push({ ...base, kind: "cancelled with position", count: num(l, "count") });
    else if (l.startsWith("order dropped") || l.startsWith("order pruned")) events.push({ ...base, kind: "stale removed", nonce: str(l, "nonce") });
  }
  // a plain cancel (tag 11) logs nothing: record it from the instruction
  owners.filter((o) => o.tag === 11).forEach((o) => events.push({ sig, ts, symbol, owner: o.owner, kind: "cancelled" }));
  return { fills, events, funding };
}

async function trades(conn: Connection, programId: PublicKey, markets: Map<string, string>) {
  const sigs = await conn.getSignaturesForAddress(programId, { limit: 200 }).catch(() => [] as { signature: string; err: unknown; blockTime?: number | null }[]);
  const todo = sigs.filter((s) => !s.err && !tradeCache.has(s.signature)).slice(0, 40);
  const pid = programId.toBase58();
  for (const s of todo) {
    const tx = await conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
    if (!tx) continue;
    const keys = tx.transaction.message.staticAccountKeys.map((k) => k.toBase58());
    const owners = await instructionOwners(conn, pid, keys, tx.transaction.message.compiledInstructions);
    tradeCache.set(s.signature, parseLogs(s.signature, tx.blockTime ?? s.blockTime ?? 0, tx.meta?.logMessages ?? [], keys, markets, pid, owners));
  }
  return {
    fills: sigs.flatMap((s) => tradeCache.get(s.signature)?.fills ?? []),
    events: sigs.flatMap((s) => tradeCache.get(s.signature)?.events ?? []),
    funding: sigs.flatMap((s) => tradeCache.get(s.signature)?.funding ?? []),
  };
}

let change: { at: number; v: Record<string, number> } = { at: 0, v: {} };
async function change24h(): Promise<Record<string, number>> {
  if (Date.now() - change.at < 60_000) return change.v;
  try {
    const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${PERP_SPECS.map((s) => s.mint).join(",")}`, { cache: "no-store" });
    const j = (await r.json()) as Record<string, { priceChange24h?: number }>;
    change = { at: Date.now(), v: Object.fromEntries(PERP_SPECS.map((s) => [s.symbol, j[s.mint]?.priceChange24h ?? NaN])) };
  } catch { /* keep last */ }
  return change.v;
}

let cache: { at: number; v: PerpsState } | null = null;
let inflight: Promise<PerpsState> | null = null;

export async function perpsState(): Promise<PerpsState> {
  if (cache && Date.now() - cache.at < 2500) return cache.v;
  if (inflight) return cache?.v ?? inflight;
  // An RPC hiccup (429, timeout) must not replace a good read: keep the last live state for up to 2 minutes.
  inflight = build().then((v) => {
    const keep = !v.live && v.error && cache?.v.live && Date.now() - cache.v.at < 120_000;
    if (!keep) cache = { at: Date.now(), v };
    inflight = null;
    return keep ? cache!.v : v;
  }).catch((e) => { inflight = null; throw e; });
  return cache?.v ?? inflight;
}

async function build(): Promise<PerpsState> {
  const reg = registry();
  const base: PerpsState = { at: Date.now(), cluster: reg.cluster, live: false, programId: reg.programId, usdcMint: reg.usdcMint, keeper: reg.keeper, params: null, pool: null, markets: [], trades: [] };
  if (!reg.markets.length) return base;
  const conn = perpsConn();
  const client = new PerpsClient(new PublicKey(reg.programId));
  try {
    const [cfg, chg] = await Promise.all([client.fetchConfig(conn), change24h()]);
    if (!cfg) return { ...base, error: "config not found" };
    const mAddrs = reg.markets.map((m) => new PublicKey(m.market));
    const [markets, prices, vault, lp] = await Promise.all([
      client.fetchMarkets(conn, mAddrs),
      conn.getMultipleAccountsInfo(reg.markets.map((m) => new PublicKey(m.priceAccount))),
      conn.getTokenAccountBalance(client.vault).catch(() => null),
      conn.getTokenSupply(client.lpMint).catch(() => null),
    ]);
    const bySym = new Map<string, MarketState>(markets.map((m) => [m.symbol, m]));
    const mkMap = new Map(reg.markets.map((m) => [m.market, m.symbol]));
    const { fills: tr, events, funding } = await trades(conn, client.programId, mkMap);
    const dayAgo = Date.now() / 1000 - 86400;
    let traderPnl = 0;
    const live: PerpMarketLive[] = reg.markets.flatMap((r, i) => {
      const m = bySym.get(r.symbol);
      const spec = PERP_SPECS.find((s) => s.symbol === r.symbol);
      const p = decodePrice(prices[i]);
      if (!m || !spec) return [];
      const px = p?.price ?? Number(m.lastPrice) / 1e6;
      traderPnl += Number(m.longUnits) / 1e6 * px - Number(m.longSize) / 1e6 + (Number(m.shortSize) / 1e6 - Number(m.shortUnits) / 1e6 * px);
      const f = fundingRateHour(m, cfg.params.fundBpsHour);
      const day = tr.filter((t) => t.symbol === r.symbol && t.ts >= dayAgo);
      return [{
        symbol: r.symbol, name: spec.name, underlying: spec.underlying, category: spec.category, kind: spec.kind, pythSymbol: spec.pythSymbol, mint: spec.mint, feedId: spec.feedId,
        market: r.market, priceAccount: r.priceAccount, price: px, conf: p?.conf ?? 0, publishTime: p?.publishTime ?? m.lastPriceTs,
        change24h: Number.isFinite(chg[r.symbol]) ? chg[r.symbol] : null,
        maxLeverage: m.maxLeverage, maxOi: Number(m.maxOi) / 1e6, longOi: Number(m.longSize) / 1e6, shortOi: Number(m.shortSize) / 1e6,
        multiplier: Number(m.multiplier) / 1e12, dividends: m.dividends, fundingLongHour: f.long, fundingShortHour: f.short,
        idxLong: m.idxLong.toString(), idxShort: m.idxShort.toString(), lastFundingTs: m.lastFundingTs,
        volume24h: day.reduce((a, t) => a + t.size, 0), trades24h: day.length,
      }];
    });
    const v = Number(vault?.value.amount ?? 0) / 1e6;
    const coll = Number(cfg.totalCollateral) / 1e6, esc = Number(cfg.totalEscrow) / 1e6;
    const nav = v - coll - esc - traderPnl;
    const supply = Number(lp?.value.amount ?? 0) / 1e6;
    return {
      ...base, live: true, params: cfg.params,
      pool: { vault: v, collateral: coll, escrow: esc, traderPnl, nav, lpSupply: supply, sharePrice: supply > 0 ? nav / supply : 1 },
      markets: live, trades: tr.slice(0, 120), orderEvents: events.slice(0, 120), funding: funding.slice(0, 200),
    };
  } catch (e) {
    return { ...base, error: String(e).slice(0, 200) };
  }
}
