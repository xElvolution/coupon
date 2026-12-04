import type { PerpMarketLive, PerpsState } from "./server";

/** A perp is live only if it is in the on-chain registry snapshot from /api/perps. */
export function perpMarket(perps: PerpsState | null | undefined, symbol: string): PerpMarketLive | undefined {
  return perps?.markets.find((m) => m.symbol === symbol);
}

export type PerpStatus = "loading" | "live" | "soon";

export function perpStatus(perps: PerpsState | null | undefined, symbol: string): PerpStatus {
  if (!perps) return "loading";
  return perpMarket(perps, symbol) ? "live" : "soon";
}
