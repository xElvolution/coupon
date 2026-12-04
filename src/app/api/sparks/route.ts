import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { PERP_SPECS } from "@/lib/perps/markets";
import { CRYPTO } from "@/lib/crypto-list";

export const dynamic = "force-dynamic";

/** 7 day sparklines for every listed stock and crypto.
 *  Crypto: one CoinGecko markets call (sparkline=true), cached.
 *  xStocks (and any coin CoinGecko missed): GeckoTerminal Solana pool OHLC.
 *  Cache lives in memory and on disk for 10 minutes. */

const WATCH_ONLY = [
  { symbol: "BTC", mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", gecko: "bitcoin" },
  { symbol: "ETH", mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", gecko: "ethereum" },
];
const XSTOCK_GECKO: Record<string, string> = {
  NVDAx: "nvidia-xstock",
  SPYx: "sp500-xstock",
  TSLAx: "tesla-xstock",
  AAPLx: "apple-xstock",
  QQQx: "nasdaq-xstock",
  MSFTx: "microsoft-xstock",
  GOOGLx: "alphabet-xstock",
  METAx: "meta-xstock",
  AMZNx: "amazon-xstock",
};
const GECKO_EXTRA = [
  { symbol: "SOL", gecko: "solana" },
  ...WATCH_ONLY.map((w) => ({ symbol: w.symbol, gecko: w.gecko })),
  ...CRYPTO.map((c) => ({ symbol: c.symbol, gecko: c.gecko })),
  ...Object.entries(XSTOCK_GECKO).map(([symbol, gecko]) => ({ symbol, gecko })),
];

type Spark = { closes: number[]; change7d: number | null; last: number | null; change24h: number | null; volume24h: number | null; marketCap: number | null };
const FILE = path.join("/tmp", "coupon-sparks-v3.json");
const pools = new Map<string, string>();
let cache: { at: number; v: Record<string, Spark>; source: string } | null = null;
let inflight: Promise<void> | null = null;
let fileLoaded = false;

function pack(closes: number[], last?: number | null, change24h?: number | null, volume24h?: number | null, marketCap?: number | null): Spark {
  const n = closes.length;
  const num = (x: number | null | undefined) => (x != null && isFinite(x) ? x : null);
  return {
    closes,
    change7d: n > 1 ? closes[n - 1] / closes[0] - 1 : null,
    last: last != null && isFinite(last) ? last : n ? closes[n - 1] : null,
    change24h: change24h != null && isFinite(change24h) ? change24h : n > 6 ? closes[n - 1] / closes[n - 7] - 1 : null,
    volume24h: num(volume24h),
    marketCap: num(marketCap),
  };
}

function put(symbol: string, s: Spark) {
  cache ??= { at: 0, v: {}, source: "" };
  const prev = cache.v[symbol];
  cache.v[symbol] = {
    closes: s.closes.length ? s.closes : prev?.closes ?? [],
    change7d: s.change7d ?? prev?.change7d ?? null,
    last: s.last ?? prev?.last ?? null,
    change24h: s.change24h ?? prev?.change24h ?? null,
    volume24h: s.volume24h ?? prev?.volume24h ?? null,
    marketCap: s.marketCap ?? prev?.marketCap ?? null,
  };
}

async function loadFile() {
  if (fileLoaded) return;
  fileLoaded = true;
  try {
    const j = JSON.parse(await fs.readFile(FILE, "utf8")) as { at: number; v: Record<string, Spark>; source?: string };
    if (j?.v && typeof j.at === "number") cache = { at: j.at, v: j.v, source: j.source ?? "" };
  } catch { /* first run */ }
}

async function saveFile() {
  if (!cache) return;
  try { await fs.writeFile(FILE, JSON.stringify({ at: cache.at, v: cache.v, source: cache.source })); } catch { /* tmp may be missing */ }
}

async function fromGecko() {
  const ids = [...new Set(GECKO_EXTRA.map((g) => g.gecko))].join(",");
  const byId = new Map(GECKO_EXTRA.map((g) => [g.gecko, g.symbol]));
  const r = await fetch(
    `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&sparkline=true&price_change_percentage=24h`,
    { headers: { accept: "application/json" }, signal: AbortSignal.timeout(7000) },
  );
  if (!r.ok) throw new Error("coingecko " + r.status);
  const rows = (await r.json()) as { id: string; current_price?: number; price_change_percentage_24h?: number; total_volume?: number; market_cap?: number; sparkline_in_7d?: { price?: number[] } }[];
  if (!Array.isArray(rows)) throw new Error("coingecko shape");
  cache ??= { at: 0, v: {}, source: "" };
  let n = 0;
  for (const row of rows) {
    const symbol = byId.get(row.id);
    if (!symbol) continue;
    const closes = (row.sparkline_in_7d?.price ?? []).filter((x) => typeof x === "number" && isFinite(x));
    if (closes.length < 2) continue;
    const ch = row.price_change_percentage_24h;
    put(symbol, pack(closes, row.current_price, ch != null && isFinite(ch) ? ch / 100 : null, row.total_volume, row.market_cap));
    n++;
  }
  if (n) cache.source = cache.source && cache.source !== "CoinGecko" ? `${cache.source}, CoinGecko` : "CoinGecko";
}

async function gtOne(mint: string): Promise<Spark> {
  let pool = pools.get(mint);
  if (!pool) {
    const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/pools?page=1&sort=h24_volume_usd_desc`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000) });
    const j = (await r.json()) as { data?: { attributes: { address: string } }[] };
    pool = j.data?.[0]?.attributes.address;
    if (!pool) throw new Error("no pool");
    pools.set(mint, pool);
  }
  const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/hour?aggregate=4&limit=42&token=${mint}&currency=usd`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000) });
  const j = (await r.json()) as { data?: { attributes: { ohlcv_list: number[][] } } };
  const closes = [...(j.data?.attributes.ohlcv_list ?? [])].reverse().map((x) => x[4]).filter((x) => typeof x === "number" && isFinite(x));
  if (closes.length < 2) throw new Error("short ohlc");
  return pack(closes);
}

/** xStocks, plus any listed mint CoinGecko did not fill. */
async function fromGeckoTerminal() {
  const filled = new Set(Object.entries(cache?.v ?? {}).filter(([, s]) => (s.closes?.length ?? 0) >= 2).map(([k]) => k));
  // only re-fetch filled xStocks when a previous completed cache has gone stale, not during the first CoinGecko fill
  const refreshFilled = !!(cache?.at) && Date.now() - cache.at > 600_000;
  const need = [
    ...PERP_SPECS.filter((s) => s.kind === "xstock" && (refreshFilled || !filled.has(s.symbol))).map((s) => ({ symbol: s.symbol, mint: s.mint })),
    ...WATCH_ONLY.filter((s) => !filled.has(s.symbol)),
    ...CRYPTO.filter((s) => !filled.has(s.symbol)).map((s) => ({ symbol: s.symbol, mint: s.mint })),
  ];
  cache ??= { at: 0, v: {}, source: "" };
  let got = 0;
  for (const s of need) {
    try {
      put(s.symbol, await gtOne(s.mint));
      got++;
    } catch { /* retried next round */ }
    // public GeckoTerminal allows about 30 calls a minute
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (got) cache.source = cache.source.includes("GeckoTerminal") ? cache.source : (cache.source ? `${cache.source}, GeckoTerminal` : "GeckoTerminal (Solana spot pools)");
}

async function refresh() {
  if (!cache) cache = { at: 0, v: {}, source: "" };
  await fromGecko().catch(() => {});
  await saveFile();
  await fromGeckoTerminal();
  const listed = [...PERP_SPECS.map((s) => s.symbol), ...WATCH_ONLY.map((s) => s.symbol), ...CRYPTO.map((s) => s.symbol)];
  const all = listed.every((s) => (cache!.v[s]?.closes.length ?? 0) >= 2);
  const next = cache ?? { at: 0, v: {}, source: "" };
  next.at = all ? Date.now() : Date.now() - 540_000;
  if (!next.source) next.source = "GeckoTerminal (Solana spot pools)";
  cache = next;
  await saveFile();
}

export async function GET() {
  await loadFile();
  const stale = !cache || Date.now() - cache.at > 600_000;
  const listed = [...PERP_SPECS.map((s) => s.symbol), ...WATCH_ONLY.map((s) => s.symbol), ...CRYPTO.map((s) => s.symbol)];
  const missing = stale || !listed.every((s) => (cache?.v[s]?.closes.length ?? 0) >= 2);
  if (stale || missing) inflight ??= refresh().finally(() => { inflight = null; });
  // first paint should already have CoinGecko's batch if the cache is cold
  if (missing && inflight) await Promise.race([inflight, new Promise((r) => setTimeout(r, 4500))]);
  return NextResponse.json(
    { at: cache?.at ?? 0, source: cache?.source ?? "", sparks: cache?.v ?? {} },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
