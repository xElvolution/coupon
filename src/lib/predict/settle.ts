/**
 * Settlement policy for Coupon prediction markets. Pure and isomorphic: the keeper, the API routes,
 * the UI and the tests all share these rules, so "what state is this market in" has one answer.
 *
 * Price markets settle on the first Pyth print at or after the end time. Pyth always wins when it exists.
 * The xStock Pyth push accounts on Solana mainnet stopped updating and Hermes now needs an API key, so a
 * print can be missing. Only then, after PYTH_GRACE_S, the keeper may use a manipulation resistant fallback:
 * a 30 minute time weighted average price ending at the end time, computed per pool from 1 minute candles,
 * over at least MIN_POOLS deep USDC pools (each at least MIN_POOL_USD of reserves), each with at least
 * MIN_TRADED_MIN traded minutes and a last trade no older than MAX_STALE_S, pools agreeing within
 * MAX_POOL_SPREAD, and the result at least MIN_FALLBACK_MARGIN away from the strike. Anything less and the
 * market stays unresolved and the watchdog alerts. Nothing is ever made up.
 */
export const PYTH_GRACE_S = 15 * 60;
/** TWAP window, ending at the market end */
export const TWAP_S = 30 * 60;
export const MIN_POOL_USD = 150_000;
export const MIN_POOLS = 2;
export const MIN_TRADED_MIN = 10;
export const MAX_STALE_S = 10 * 60;
export const MAX_POOL_SPREAD = 0.02;
/** a fallback price this close to the strike is too close to call without Pyth */
export const MIN_FALLBACK_MARGIN = 0.01;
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

export type FallbackResult = { point: PricePoint } | { reason: string };

export interface PriceDeps {
  now: number;
  pyth: (feedId: string, endTs: number) => Promise<PricePoint | null>;
  /** manipulation resistant fallback (pool TWAP); see twapFallback */
  dex: (mint: string, endTs: number) => Promise<FallbackResult | null>;
}

export type SettleAttempt = { ok: true; point: PricePoint } | { ok: false; reason: string; retryAt: number };

/** Find the settlement price for a price market that ended at `endTs`, or say why not yet. */
export async function priceSettlement(feedId: string, mint: string, endTs: number, strike: number, d: PriceDeps): Promise<SettleAttempt> {
  if (d.now < endTs) return { ok: false, reason: "market has not ended", retryAt: endTs };
  const p = await d.pyth(feedId, endTs).catch(() => null);
  if (p && p.observedAt >= endTs) return { ok: true, point: p };
  if (d.now - endTs < PYTH_GRACE_S) return { ok: false, reason: "waiting for the Pyth print at the end time", retryAt: endTs + PYTH_GRACE_S };
  const x = await d.dex(mint, endTs).catch((e) => ({ reason: `fallback unavailable: ${String(e).slice(0, 80)}` }));
  const retryAt = d.now + TICK_S;
  if (!x) return { ok: false, reason: "no Pyth print and no fallback price", retryAt };
  if ("reason" in x) return { ok: false, reason: `no Pyth print; ${x.reason}`, retryAt };
  const v = x.point;
  if (!Number.isFinite(v.price) || v.price <= 0 || v.observedAt > endTs) return { ok: false, reason: "no Pyth print; fallback price invalid", retryAt };
  if (Math.abs(v.price - strike) / strike < MIN_FALLBACK_MARGIN) return { ok: false, reason: "no Pyth print; the TWAP is within 1% of the strike, too close to call without Pyth", retryAt };
  return { ok: true, point: v };
}

type Candle = [number, number, number, number, number, number];

export interface PoolTwap { pool: string; twap: number; traded: number; lastTs: number }

/**
 * Time weighted average over the TWAP_S minutes before `endTs` from 1 minute candles [ts, o, h, l, c, v].
 * Each minute carries the last close at or before it (a candle that opened before the window seeds it).
 * Candles at or after the end are ignored.
 */
export function twapBefore(candles: Candle[], endTs: number): { twap: number; traded: number; lastTs: number } | null {
  const start = endTs - TWAP_S;
  const cs = candles.filter((c) => c[0] < endTs && c[4] > 0).sort((a, b) => a[0] - b[0]);
  const inWin = cs.filter((c) => c[0] >= start);
  if (!inWin.length) return null;
  const seed = [...cs].reverse().find((c) => c[0] < start);
  let px = seed ? seed[4] : inWin[0][1] > 0 ? inWin[0][1] : inWin[0][4];
  let i = 0, sum = 0;
  for (let t = start; t < endTs; t += 60) {
    while (i < inWin.length && inWin[i][0] <= t) px = inWin[i++][4];
    sum += px;
  }
  return { twap: sum / (TWAP_S / 60), traded: inWin.length, lastTs: inWin[inWin.length - 1][0] + 60 };
}

/** Combine pools into one fallback price, or refuse with the reason. */
export function twapFallback(pools: { pool: string; reserveUsd: number; candles: Candle[] }[], endTs: number): FallbackResult {
  const deep = pools.filter((p) => p.reserveUsd >= MIN_POOL_USD);
  const ok: PoolTwap[] = [];
  for (const p of deep) {
    const t = twapBefore(p.candles, endTs);
    if (!t || t.traded < MIN_TRADED_MIN || endTs - t.lastTs > MAX_STALE_S) continue;
    ok.push({ pool: p.pool, ...t });
  }
  if (ok.length < MIN_POOLS) return { reason: `only ${ok.length} deep pool(s) with enough recent trades for a ${TWAP_S / 60} min TWAP (need ${MIN_POOLS})` };
  const vals = ok.map((o) => o.twap);
  const mid = median(vals);
  const spread = (Math.max(...vals) - Math.min(...vals)) / mid;
  if (spread > MAX_POOL_SPREAD) return { reason: `pool TWAPs disagree by ${(spread * 100).toFixed(1)}%` };
  return {
    point: {
      price: mid,
      observedAt: endTs,
      source: "xstock-twap-mainnet",
      ref: `twap ${TWAP_S / 60}m ` + ok.map((o) => `${o.pool}=${o.twap.toFixed(4)}(${o.traded}m)`).join(" "),
    },
  };
}

export const sideFor = (price: number, strike: number): "yes" | "no" => (price > strike ? "yes" : "no");

/** Median of the candle closes from each pool (one value per pool). */
export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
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
    const why = m.kind === "price" ? (since < PYTH_GRACE_S ? "Reading the Pyth print at the end time" : "Checking the 30 min xStock TWAP across deep pools") : "Reading the xStock multiplier on mainnet";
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
