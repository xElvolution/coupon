import { NextResponse } from "next/server";
import { fetchPyth } from "@/lib/server-data";
import { CRYPTO } from "@/lib/crypto-list";

export const dynamic = "force-dynamic";

/**
 * One batched request for every crypto row: Pyth BTC/USD and ETH/USD, plus Jupiter's price API for the listed
 * Solana tokens (price and 24h change for all mints in a single call). Cached in memory for 15 seconds, and the
 * last good answer is served if an upstream is down. Tokens with under $10k of liquidity are left out.
 */
const FEEDS: Record<string, string> = {
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  ETH: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
};
const TTL = 15_000;
const MIN_LIQUIDITY = 10_000;
type Coin = { price: number; change24h: number };
let cache: { at: number; prices: Record<string, { price: number; publish: number }>; coins: Record<string, Coin> } | null = null;
let inflight: Promise<void> | null = null;

async function refresh() {
  const prices = { ...(cache?.prices ?? {}) };
  const coins = { ...(cache?.coins ?? {}) };
  const [pyth, jup] = await Promise.allSettled([
    fetchPyth(Object.values(FEEDS)),
    fetch(`https://lite-api.jup.ag/price/v3?ids=${CRYPTO.map((c) => c.mint).join(",")}`, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : Promise.reject(r.status))),
  ]);
  if (pyth.status === "fulfilled") for (const [sym, id] of Object.entries(FEEDS)) if (pyth.value.prices[id]) prices[sym] = pyth.value.prices[id];
  if (jup.status === "fulfilled") {
    for (const c of CRYPTO) {
      const e = jup.value?.[c.mint];
      if (e && typeof e.usdPrice === "number" && e.usdPrice > 0 && (e.liquidity ?? 0) >= MIN_LIQUIDITY) coins[c.symbol] = { price: e.usdPrice, change24h: (e.priceChange24h ?? 0) / 100 };
      else delete coins[c.symbol];
    }
  }
  if (Object.keys(prices).length || Object.keys(coins).length) cache = { at: Date.now(), prices, coins };
}

export async function GET() {
  if (!cache || Date.now() - cache.at > TTL) {
    inflight ??= refresh().catch(() => {}).finally(() => { inflight = null; });
    await inflight;
  }
  return NextResponse.json(
    { at: cache?.at ?? 0, source: "Pyth, Jupiter", prices: cache?.prices ?? {}, coins: cache?.coins ?? {} },
    { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20" } },
  );
}
