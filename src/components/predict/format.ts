import type { MarketLive } from "@/lib/predict/activity";

export const cents = (p: number) => `${(p * 100).toFixed(p > 0.995 || p < 0.005 ? 0 : 1)}¢`;
export const pctStr = (p: number) => `${(p * 100).toFixed(1)}%`;

export function endsIn(endTs: number, now = Date.now() / 1000) {
  const s = Math.max(0, endTs - now);
  if (s <= 0) return "Ended";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m ${Math.floor(s % 60)}s`;
}

export const endLabel = (endTs: number) =>
  new Date(endTs * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false }) + " UTC";

import { phaseOf, type PhaseInfo } from "@/lib/predict/settle";

export type MarketStatus = "live" | "awaiting" | "resolved";
export const statusOf = (m: MarketLive, now = Date.now() / 1000): MarketStatus => (m.resolved ? "resolved" : m.endTs <= now ? "awaiting" : "live");

/** The wallet's claim on this market, from the market's own transactions. */
export const claimOf = (m: MarketLive, wallet?: string | null) => (wallet ? m.trades.find((t) => t.kind === "claim" && t.wallet === wallet) ?? null : null);

/** Live, Closing soon, Resolving (time boxed with reason and ETA), Result delayed, Settled, Claimed. */
export const phaseFor = (m: MarketLive, wallet?: string | null, now = Date.now() / 1000): PhaseInfo =>
  phaseOf({ endTs: m.endTs, resolved: m.resolved, winner: m.winner, kind: m.spec.kind }, Math.floor(now), { claimed: !!claimOf(m, wallet) });

/** Probability path from real fills: the seed price, then each fill's average price for its side, then the current price. */
export function probPath(m: MarketLive): { t: number; p: number }[] {
  const seed = m.spec.seedBps;
  const pts: { t: number; p: number }[] = [];
  const created = m.trades.find((t) => t.kind === "create");
  const start = created?.ts ?? m.startTs;
  pts.push({ t: start, p: seed ? seed / 10_000 : m.trades.length ? 0.5 : m.price });
  const fills = m.trades.filter((t) => t.price != null).sort((a, b) => a.ts - b.ts);
  for (const f of fills) pts.push({ t: f.ts, p: f.side === "YES" ? Math.min(0.99, f.price!) : Math.max(0.01, 1 - f.price!) });
  pts.push({ t: Math.min(Date.now() / 1000, m.endTs), p: m.price });
  return pts;
}
