import type { RoundTrip } from "./types";
import { PROFIT_SHARE_DEFAULT_BPS, PROFIT_SHARE_MAX_BPS } from "./types";

/**
 * Mock copy: replays a leader's real round trips with the follower's settings. No order is sent.
 * Each trip is scaled by margin, capped at the follower's leverage, charged the full slippage the
 * follower allows on the way in and out, and clipped by per-trade TP/SL on the trip's final result
 * (fills are only known at entry and exit, so a TP or SL that would have hit mid-trade is not modelled).
 */
export interface MockSettings {
  mode: "ratio" | "fixed";
  /** ratio mode: follower margin = leader margin x ratio */
  ratio: number;
  /** fixed mode: USDC margin per copied trade */
  fixed: number;
  /** highest leverage the follower accepts; bigger leader leverage is scaled down to this */
  maxLev: number;
  /** take profit and stop loss per trade, as a share of that trade's margin; 0 = off */
  tp: number; sl: number;
  /** stop copying when the running result falls this many USDC below zero; 0 = off */
  stopLoss: number;
  /** worst price move accepted on each fill, as a fraction */
  slippage: number;
  /** what happens to copied trades still open when the copy stops */
  stopMode: "close-all" | "follow-out";
  /** leader's share of net profit, basis points */
  shareBps: number;
}

export const DEFAULT_MOCK: MockSettings = {
  mode: "fixed", ratio: 1, fixed: 100, maxLev: 5, tp: 0, sl: 0, stopLoss: 0, slippage: 0.005, stopMode: "follow-out", shareBps: PROFIT_SHARE_DEFAULT_BPS,
};

export interface MockTrip { trip: RoundTrip; margin: number; lev: number; notional: number; pnl: number; clipped: "tp" | "sl" | null; cut: boolean }
export interface MockResult {
  trips: MockTrip[];
  /** sum of trade results before the leader's share */
  gross: number;
  share: number;
  net: number;
  /** largest margin in use at once */
  peakMargin: number;
  stoppedAt: number | null;
  skipped: number;
}

export function clampShare(bps: number) { return Math.max(0, Math.min(PROFIT_SHARE_MAX_BPS, Math.round(bps))); }

export function simulate(all: RoundTrip[], s: MockSettings, since = 0): MockResult {
  const list = all.filter((t) => t.openedAt >= since).sort((a, b) => a.closedAt - b.closedAt);
  const out: MockTrip[] = [];
  let cum = 0;
  let stoppedAt: number | null = null;
  let skipped = 0;
  for (const t of list) {
    if (stoppedAt != null) {
      if (t.openedAt >= stoppedAt) { skipped++; continue; }
      // opened before the stop and still open at it
      if (s.stopMode === "close-all") {
        const margin = marginFor(t, s);
        const lev = Math.min(t.margin > 0 ? t.peakSize / t.margin : 1, s.maxLev);
        const notional = margin * lev;
        // closed at the stop: price there is not in the fills, so only the slippage cost is counted
        const pnl = -2 * s.slippage * notional;
        cum += pnl;
        out.push({ trip: t, margin, lev, notional, pnl, clipped: null, cut: true });
        continue;
      }
    }
    const margin = marginFor(t, s);
    if (!(margin > 0) || !(t.margin > 0) || !(t.peakSize > 0)) { skipped++; continue; }
    const leaderLev = t.peakSize / t.margin;
    const lev = Math.min(leaderLev, s.maxLev);
    const notional = margin * lev;
    const r = t.pnl / t.peakSize; // leader's result per dollar of size, after fees and funding
    let pnl = r * notional - 2 * s.slippage * notional;
    let clipped: MockTrip["clipped"] = null;
    if (s.tp > 0 && pnl > s.tp * margin) { pnl = s.tp * margin; clipped = "tp"; }
    if (s.sl > 0 && pnl < -s.sl * margin) { pnl = -s.sl * margin; clipped = "sl"; }
    pnl = Math.max(pnl, -margin);
    cum += pnl;
    out.push({ trip: t, margin, lev, notional, pnl, clipped, cut: false });
    if (stoppedAt == null && s.stopLoss > 0 && cum <= -s.stopLoss) stoppedAt = t.closedAt;
  }
  const gross = out.reduce((a, x) => a + x.pnl, 0);
  const share = gross > 0 ? (gross * clampShare(s.shareBps)) / 10_000 : 0;
  return { trips: out, gross, share, net: gross - share, peakMargin: peakConcurrent(out), stoppedAt, skipped };
}

function marginFor(t: RoundTrip, s: MockSettings) { return s.mode === "ratio" ? t.margin * s.ratio : s.fixed; }

function peakConcurrent(list: MockTrip[]) {
  const ev = list.flatMap((x) => [[x.trip.openedAt, x.margin], [x.trip.closedAt, -x.margin]] as [number, number][]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0, peak = 0;
  for (const [, d] of ev) { cur += d; peak = Math.max(peak, cur); }
  return peak;
}
