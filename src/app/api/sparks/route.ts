import { NextResponse } from "next/server";
import { PERP_SPECS } from "@/lib/perps/markets";

export const dynamic = "force-dynamic";

/** 7 day sparklines (4h closes) for every listed stock and crypto, from each token's deepest Solana pool on GeckoTerminal. Cached 10 minutes. */
/** crypto shown on watchlists before a perp is listed for it: wrapped on Solana, priced from their deepest pools */
const WATCH_ONLY = [
  { symbol: "BTC", mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij" },
  { symbol: "ETH", mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs" },
];
const pools = new Map<string, string>();
let cache: { at: number; v: Record<string, { closes: number[]; change7d: number | null; last: number | null; change24h: number | null }> } | null = null;
let inflight: Promise<void> | null = null;

async function one(mint: string) {
  let pool = pools.get(mint);
  if (!pool) {
    const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/pools?page=1&sort=h24_volume_usd_desc`, { headers: { accept: "application/json" } });
    const j = (await r.json()) as { data?: { attributes: { address: string } }[] };
    pool = j.data?.[0]?.attributes.address;
    if (!pool) throw new Error("no pool");
    pools.set(mint, pool);
  }
  const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/hour?aggregate=4&limit=42&token=${mint}&currency=usd`, { headers: { accept: "application/json" } });
  const j = (await r.json()) as { data?: { attributes: { ohlcv_list: number[][] } } };
  const closes = [...(j.data?.attributes.ohlcv_list ?? [])].reverse().map((x) => x[4]);
  const n = closes.length;
  return { closes, change7d: n > 1 ? closes[n - 1] / closes[0] - 1 : null, last: n ? closes[n - 1] : null, change24h: n > 6 ? closes[n - 1] / closes[n - 7] - 1 : null };
}

/** one call for every token's spot price and 24h change, so rows show prices before the sparklines finish */
async function quick() {
  const all = [...PERP_SPECS, ...WATCH_ONLY];
  const r = await fetch(`https://api.geckoterminal.com/api/v2/simple/networks/solana/token_price/${all.map((s) => s.mint).join(",")}?include_24hr_price_change=true`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(4000) });
  const j = (await r.json()) as { data?: { attributes?: { token_prices?: Record<string, string>; h24_price_change_percentage?: Record<string, string> } } };
  const px = j.data?.attributes?.token_prices ?? {}, ch = j.data?.attributes?.h24_price_change_percentage ?? {};
  cache ??= { at: 0, v: {} };
  for (const s of all) {
    const last = px[s.mint] != null ? Number(px[s.mint]) : null;
    if (last == null || !isFinite(last)) continue;
    const prev = cache.v[s.symbol];
    const c = ch[s.mint] != null ? Number(ch[s.mint]) / 100 : null;
    cache.v[s.symbol] = { closes: prev?.closes ?? [], change7d: prev?.change7d ?? null, last, change24h: prev?.change24h ?? (c != null && isFinite(c) ? c : null) };
  }
}

async function refresh() {
  cache ??= { at: 0, v: {} };
  for (const s of [...PERP_SPECS, ...WATCH_ONLY]) {
    try { cache.v[s.symbol] = await one(s.mint); } catch { /* keep last, retried next round */ }
    // GeckoTerminal's public API allows about 30 calls a minute; leave room for chart requests
    await new Promise((r) => setTimeout(r, 4000));
  }
  const all = [...PERP_SPECS, ...WATCH_ONLY].every((s) => cache!.v[s.symbol]?.closes.length);
  cache.at = all ? Date.now() : Date.now() - 540_000; // retry gaps after a minute
}

export async function GET() {
  if (!cache || !Object.keys(cache.v).length) await quick().catch(() => {});
  if (!cache || Date.now() - cache.at > 600_000) inflight ??= refresh().finally(() => { inflight = null; });
  return NextResponse.json({ at: cache?.at ?? 0, source: "GeckoTerminal (Solana spot pools)", sparks: cache?.v ?? {} });
}
