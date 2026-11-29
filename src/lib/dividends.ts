import type { MarketSnapshot } from "./types";

/**
 * Dividend facts for an xStock, derived only from real sources:
 * - history: mainnet multiplier steps (xStocks API, verified against the Token-2022 ScaledUiAmount extension)
 * - scheduled: a pending newMultiplier with its effective timestamp, read from the mint on mainnet
 * - estimated: next date projected from the stock's own past cadence, always labelled as an estimate
 */
export interface DivEvent {
  at: number; // ms, when the multiplier stepped up (xStocks reinvest on the underlying's ex-date)
  pct: number; // step size, e.g. 0.0017 = 0.17% more stock per token
  perShare: number | null; // ≈ USD per xStock at today's price
  steps: number; // multiplier steps merged into this event
}

export interface DivNext {
  at: number;
  kind: "scheduled" | "estimated";
  pct: number | null; // scheduled step, or the average past step for an estimate
}

export interface DivInfo {
  x: string;
  under: string;
  name: string;
  price: number | null;
  multiplier: number | null;
  payer: boolean;
  events: DivEvent[]; // oldest first
  last: DivEvent | null;
  next: DivNext | null;
  yield: number; // trailing 12m, from the multiplier
  perYearUsd: number | null; // trailing 12m dividends per xStock in USD at today's price
  cadenceDays: number | null;
  source: MarketSnapshot["bumpsSource"];
}

const DAY = 86_400_000;

export function dividendInfo(m: MarketSnapshot, now = Date.now()): DivInfo {
  const raw = [...m.bumps].filter((b) => b.next > b.prev).sort((a, b) => +new Date(a.at) - +new Date(b.at));
  // merge steps that land within 3 days of each other into one dividend
  const events: DivEvent[] = [];
  for (const b of raw) {
    const at = +new Date(b.at);
    const pct = b.next / b.prev - 1;
    const prev = events[events.length - 1];
    if (prev && at - prev.at < 3 * DAY) {
      prev.pct = (1 + prev.pct) * (1 + pct) - 1;
      prev.steps += 1;
      prev.at = at;
    } else events.push({ at, pct, perShare: null, steps: 1 });
  }
  for (const e of events) e.perShare = m.xPrice ? m.xPrice * e.pct : null;
  const last = events[events.length - 1] ?? null;

  const gaps = events.slice(1).map((e, i) => e.at - events[i].at).filter((g) => g > 20 * DAY);
  gaps.sort((a, b) => a - b);
  const cadence = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;

  let next: DivNext | null = null;
  const eff = (m.newMultiplierEffective ?? 0) * 1000;
  if (m.newMultiplier && m.multiplier && m.newMultiplier > m.multiplier && eff > now) {
    next = { at: eff, kind: "scheduled", pct: m.newMultiplier / m.multiplier - 1 };
  } else if (last && cadence) {
    let at = last.at + cadence;
    while (at < now) at += cadence;
    const avg = events.slice(-4).reduce((a, e) => a + e.pct, 0) / Math.min(4, events.length);
    next = { at, kind: "estimated", pct: avg };
  }

  return {
    x: m.x, under: m.under, name: m.name, price: m.xPrice, multiplier: m.multiplier,
    payer: events.length > 0, events, last, next,
    yield: m.trailingYield, perYearUsd: m.xPrice ? m.xPrice * m.trailingYield : null,
    cadenceDays: cadence ? Math.round(cadence / DAY) : null, source: m.bumpsSource,
  };
}

export const allDividends = (ms: MarketSnapshot[] | undefined) => (ms ?? []).map((m) => dividendInfo(m));

export function fmtDate(ms: number, withYear = false) {
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });
}

export function untilText(ms: number, now = Date.now(), lang = "en") {
  const d = ms - now;
  const locale = lang === "zh" ? "zh-Hans" : lang;
  if (d <= 0) return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(0, "second");
  const days = Math.floor(d / DAY);
  const hours = Math.floor((d % DAY) / 3_600_000);
  const minutes = Math.floor((d % 3_600_000) / 60_000);
  const parts = days > 0 ? { days, hours } : hours > 0 ? { hours, minutes } : { minutes };
  const DurationFormat = (Intl as typeof Intl & { DurationFormat?: new (l: string, o?: { style?: string }) => { format: (x: object) => string } }).DurationFormat;
  if (DurationFormat) return new DurationFormat(locale, { style: "short" }).format(parts);
  const unit = (n: number, u: string) => new Intl.NumberFormat(locale, { style: "unit", unit: u, unitDisplay: "narrow" }).format(n);
  if (days > 0) return `${unit(days, "day")} ${unit(hours, "hour")}`;
  if (hours > 0) return `${unit(hours, "hour")} ${unit(minutes, "minute")}`;
  return unit(minutes, "minute");
}
