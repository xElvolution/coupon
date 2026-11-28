import { NextResponse } from "next/server";
import { fetchPyth } from "@/lib/server-data";

export const dynamic = "force-dynamic";

/** Pyth BTC/USD and ETH/USD for watch only crypto rows. Cached 30 seconds. */
const FEEDS: Record<string, string> = {
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  ETH: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
};
let cache: { at: number; v: Record<string, { price: number; publish: number }> } | null = null;

export async function GET() {
  if (!cache || Date.now() - cache.at > 30_000) {
    try {
      const r = await fetchPyth(Object.values(FEEDS));
      const v: Record<string, { price: number; publish: number }> = {};
      for (const [sym, id] of Object.entries(FEEDS)) if (r.prices[id]) v[sym] = r.prices[id];
      if (Object.keys(v).length) cache = { at: Date.now(), v };
    } catch { /* keep last */ }
  }
  return NextResponse.json({ at: cache?.at ?? 0, source: "Pyth", prices: cache?.v ?? {} });
}
