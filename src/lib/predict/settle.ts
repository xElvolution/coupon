/**
 * Settlement policy for Coupon prediction markets. Pure and isomorphic: the keeper, the API routes,
 * the UI and the tests all share these rules, so "what state is this market in" has one answer.
 *
 * Price markets settle on the first Pyth print at or after the end time. The xStock Pyth push accounts
 * on Solana mainnet stopped updating and Hermes now needs an API key, so a Pyth print can be missing
 * forever. After PYTH_GRACE_S without one, the keeper falls back to the last real onchain trade price
 * of the xStock (mainnet USDC pools, 1 minute candles) at or before the end, no older than DEX_WINDOW_S.
 * If neither exists the market stays unresolved and the watchdog raises an alert. Nothing is ever made up.
 */
export const PYTH_GRACE_S = 15 * 60;
export const DEX_WINDOW_S = 30 * 60;
/** watchdog: an ended market still unresolved after this long is an alert */
export const WATCHDOG_S = 30 * 60;
/** how often the keeper ticks (box loop); the UI uses it for the ETA */
export const TICK_S = 5 * 60;
/** "Closing soon" inside the last hour */
export const CLOSING_SOON_S = 60 * 60;

export interface PricePoint {
  price: number;
  /** unix seconds of the observation */
  observedAt: number;
  source: string;
  ref: string;
}

export interface PriceDeps {
  now: number;
  pyth: (feedId: string, endTs: number) => Promise<PricePoint | null>;
  dex: (mint: string, endTs: number) => Promise<PricePoint | null>;
}

export type SettleAttempt = { ok: true; point: PricePoint } | { ok: false; reason: string; retryAt: number };

/** Find the settlement price for a price market that ended at `endTs`, or say why not yet. */
export async function priceSettlement(feedId: string, mint: string, endTs: number, d: PriceDeps): Promise<SettleAttempt> {
  if (d.now < endTs) return { ok: false, reason: "market has not ended", retryAt: endTs };
  const p = await d.pyth(feedId, endTs).catch(() => null);
  if (p && p.observedAt >= endTs) return { ok: true, point: p };
  if (d.now - endTs < PYTH_GRACE_S) return { ok: false, reason: "waiting for the Pyth print at the end time", retryAt: endTs + PYTH_GRACE_S };
  const x = await d.dex(mint, endTs).catch(() => null);
  if (x && x.observedAt <= endTs && endTs - x.observedAt <= DEX_WINDOW_S && Number.isFinite(x.price) && x.price > 0) return { ok: true, point: x };
  return { ok: false, reason: "no Pyth print and no onchain xStock trade within 30 min of the end", retryAt: d.now + TICK_S };
}

export const sideFor = (price: number, strike: number): "yes" | "no" => (price > strike ? "yes" : "no");

/** Median of the candle closes from each pool (one value per pool). */
export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** From [ts, o, h, l, c, v] minute candles, the close of the last candle that started before `endTs`, within the window. */
export function lastCloseBefore(candles: [number, number, number, number, number, number][], endTs: number): { price: number; ts: number } | null {
  const ok = candles.filter((c) => c[0] < endTs && endTs - c[0] <= DEX_WINDOW_S && c[4] > 0).sort((a, b) => b[0] - a[0]);
  if (!ok.length) return null;
  // the minute candle starting at t closes at t+60; never report a time past the end
  return { price: ok[0][4], ts: Math.min(ok[0][0] + 60, endTs) };
}

export type Phase = "live" | "closing" | "resolving" | "delayed" | "settled" | "claimed";

export interface PhaseInput {
  endTs: number;
  resolved: boolean;
  winner: "yes" | "no" | null;
  kind: "price" | "dividend";
}

export interface PhaseInfo {
  phase: Phase;
  label: string;
  /** one line for "why" and "when" */
  detail: string;
  /** seconds until the next keeper attempt (resolving / delayed) */
  eta?: number;
}

const mins = (s: number) => (s < 90 ? "about a minute" : `about ${Math.round(s / 60)} min`);

/**
 * The market state the UI shows. `claimed` = this wallet already claimed. Resolving is time boxed:
 * past WATCHDOG_S it reads "Delayed" with the reason and the next check, never an open ended "Settling".
 */
export function phaseOf(m: PhaseInput, now: number, opts: { claimed?: boolean } = {}): PhaseInfo {
  if (m.resolved) {
    if (opts.claimed) return { phase: "claimed", label: "Claimed", detail: `Settled ${m.winner?.toUpperCase() ?? ""}, winnings claimed` };
    return { phase: "settled", label: `Settled ${m.winner?.toUpperCase() ?? ""}`, detail: `Outcome ${m.winner?.toUpperCase() ?? ""}` };
  }
  const left = m.endTs - now;
  if (left > CLOSING_SOON_S) return { phase: "live", label: "Live", detail: "Trading open" };
  if (left > 0) return { phase: "closing", label: "Closing soon", detail: `Trading closes in ${mins(left)}` };
  const since = -left;
  const nextTick = TICK_S - (now % TICK_S) || TICK_S;
  if (since < WATCHDOG_S) {
    const why = m.kind === "price" ? (since < PYTH_GRACE_S ? "Reading the Pyth print at the end time" : "Reading the onchain xStock price at the end time") : "Reading the xStock multiplier on mainnet";
    return { phase: "resolving", label: "Resolving", detail: `${why}, result in ${mins(nextTick)}`, eta: nextTick };
  }
  return { phase: "delayed", label: "Result delayed", detail: `No valid price yet, the resolver retries in ${mins(nextTick)}`, eta: nextTick };
}

/** Parse a Coupon market name back into its terms. Names are written by priceQuestion / dividendQuestion. */
export function parseQuestion(name: string): { kind: "price"; symbol: string; strike: number } | { kind: "dividend"; symbol: string } | null {
  const p = /^(\w+x) above \$([\d.]+) at /.exec(name);
  if (p) return { kind: "price", symbol: p[1], strike: Number(p[2]) };
  const d = /^(\w+x) pays a dividend by /.exec(name);
  if (d) return { kind: "dividend", symbol: d[1] };
  return null;
}

/** Rollover: one weekly price market per name, ending Friday 21:00 UTC (the US close), plus a daily on SPYx. */
export const ROLLOVER = {
  weekly: ["SPYx", "NVDAx", "AAPLx", "TSLAx", "MSFTx"],
  daily: ["SPYx"],
  /** a new market must run at least this long */
  minRunS: 6 * 60 * 60,
  seedUsdc: 40,
  closeUtcHour: 21,
} as const;

/** Next Friday 21:00 UTC at least minRunS away. */
export function nextWeeklyEnd(now: number, minRun: number = ROLLOVER.minRunS): number {
  const d = new Date(now * 1000);
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), ROLLOVER.closeUtcHour) / 1000;
  for (let i = 0; i < 15; i++) {
    const t = base + i * 86400;
    if (new Date(t * 1000).getUTCDay() === 5 && t - now >= minRun) return t;
  }
  throw new Error("no weekly end found");
}

/** Next weekday 21:00 UTC at least minRunS away. */
export function nextDailyEnd(now: number, minRun: number = ROLLOVER.minRunS): number {
  const d = new Date(now * 1000);
  const base = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), ROLLOVER.closeUtcHour) / 1000;
  for (let i = 0; i < 10; i++) {
    const t = base + i * 86400;
    const wd = new Date(t * 1000).getUTCDay();
    if (wd >= 1 && wd <= 5 && t - now >= minRun) return t;
  }
  throw new Error("no daily end found");
}

/** Strike near the current price so the market opens close to a coin flip: $5 steps above $100, $1 below. */
export function strikeFor(price: number): number {
  const step = price >= 100 ? 5 : 1;
  return Math.round(price / step) * step;
}

export interface OpenMarket { kind: "price" | "dividend"; symbol: string; endTs: number; resolved: boolean }
export interface RolloverPlan { symbol: string; endTs: number; cadence: "weekly" | "daily" }

/**
 * What to create so every rollover name always has an open market. Idempotent: a name that already has
 * an unresolved price market ending at (or within an hour of) the target end is skipped.
 */
export function planRollover(open: OpenMarket[], now: number): RolloverPlan[] {
  const out: RolloverPlan[] = [];
  const has = (symbol: string, endTs: number) => open.some((m) => m.kind === "price" && m.symbol === symbol && Math.abs(m.endTs - endTs) < 3600);
  const w = nextWeeklyEnd(now);
  for (const s of ROLLOVER.weekly) if (!has(s, w)) out.push({ symbol: s, endTs: w, cadence: "weekly" });
  const d = nextDailyEnd(now);
  for (const s of ROLLOVER.daily) if (d !== w && !has(s, d)) out.push({ symbol: s, endTs: d, cadence: "daily" });
  return out;
}

export interface Overdue { market: string; question: string; endTs: number; overdueS: number }

/** Watchdog: ended, unresolved markets past WATCHDOG_S. */
export function overdue(ms: { market: string; question: string; endTs: number; resolved: boolean }[], now: number): Overdue[] {
  return ms.filter((m) => !m.resolved && now - m.endTs > WATCHDOG_S).map((m) => ({ market: m.market, question: m.question, endTs: m.endTs, overdueS: now - m.endTs }));
}

/** Memo written into every resolve transaction so the settlement source is public onchain. */
export const MEMO_PREFIX = "coupon-resolve:";
export interface ResolveMemo { side: "yes" | "no"; source: string; value: number; observedAt: number; ref: string }
export const encodeMemo = (m: ResolveMemo) => MEMO_PREFIX + JSON.stringify(m);
export function decodeMemo(logs: string[]): ResolveMemo | null {
  for (const l of logs) {
    const i = l.indexOf(MEMO_PREFIX);
    if (i < 0) continue;
    let s = l.slice(i + MEMO_PREFIX.length);
    // the memo program logs the string inside quotes with escapes
    s = s.replace(/\\"/g, '"').replace(/"\s*$/, "");
    try {
      return JSON.parse(s) as ResolveMemo;
    } catch {
      /* not ours */
    }
  }
  return null;
}
