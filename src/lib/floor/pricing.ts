import { dividendInfo } from "@/lib/dividends";
import type { MarketSnapshot } from "@/lib/types";

/**
 * How the admin prices a cover series from public dividend history. The result is written on
 * chain with `set_series`, and the program enforces it; the app only reads it back.
 *  - max floor: 80% of the smallest of the last four payouts, valued at today's price
 *  - fee rate: the historical shortfall at that floor plus 10%, never below 5% of the max payout
 *  - ex-date: the scheduled multiplier change, or the next date projected from the stock's cadence
 * A stock with fewer than two past payouts or no next date sells no covers.
 */
export type SeriesTerms = { nextExTs: number; maxFloorUsd: number; feeBps: number; samples: number; kind: "scheduled" | "estimated" | null };

export const MAX_FLOOR_SHARE = 0.8;
export const FEE_LOADING = 1.1;
export const MIN_FEE_BPS = 500;

export function seriesTerms(m: MarketSnapshot, now = Date.now()): SeriesTerms {
  const info = dividendInfo(m, now);
  const paid = info.events.map((e) => e.perShare).filter((x): x is number => x != null && x > 0).slice(-4);
  if (paid.length < 2 || !info.next) return { nextExTs: 0, maxFloorUsd: 0, feeBps: MIN_FEE_BPS, samples: paid.length, kind: info.next?.kind ?? null };
  const maxFloorUsd = Math.floor(Math.min(...paid) * MAX_FLOOR_SHARE * 100) / 100;
  if (!(maxFloorUsd >= 0.01)) return { nextExTs: 0, maxFloorUsd: 0, feeBps: MIN_FEE_BPS, samples: paid.length, kind: info.next.kind };
  const shortfall = paid.reduce((s, x) => s + Math.max(0, maxFloorUsd - x), 0) / paid.length;
  const feeBps = Math.min(10_000, Math.max(MIN_FEE_BPS, Math.ceil((shortfall * FEE_LOADING / maxFloorUsd) * 10_000)));
  return { nextExTs: Math.floor(info.next.at / 1000), maxFloorUsd, feeBps, samples: paid.length, kind: info.next.kind };
}
