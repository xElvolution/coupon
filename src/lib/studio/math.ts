import type { MarketSnapshot } from "@/lib/types";
import { dividendInfo } from "@/lib/dividends";

export type MixLeg = {
  x: string;
  under: string;
  name: string;
  weight: number;
  notional: number;
  couponCost: number;
  monthly: number;
  yield: number;
  nextAt: number | null;
  cadenceDays: number | null;
};

/** Cost of $1 of stock's 12-month coupon, from the live ask (or fair). */
export function couponCostPerShare(m: MarketSnapshot): number | null {
  const c = m.ask ?? m.fair;
  return c != null && c > 0 ? c : null;
}

export function monthlyFromNotional(notional: number, annualYield: number): number {
  return notional * annualYield / 12;
}

/** Build a diversified coupon mix that targets a monthly USD income, using only real trailing yields. */
export function mixForTarget(monthlyUsd: number, markets: MarketSnapshot[], capUsd?: number): { legs: MixLeg[]; couponCost: number; notional: number; monthly: number; worstCase: number } {
  const payers = markets
    .map((m) => ({ m, info: dividendInfo(m), cost: couponCostPerShare(m) }))
    .filter((r) => r.info.payer && r.info.yield > 0 && r.cost != null && r.m.xPrice != null)
    .sort((a, b) => b.info.yield - a.info.yield)
    .slice(0, 6);
  if (!payers.length || monthlyUsd <= 0) return { legs: [], couponCost: 0, notional: 0, monthly: 0, worstCase: 0 };
  const inv = payers.map((r) => 1 / Math.max(r.info.yield, 1e-6));
  // Safer mixes tilt toward lower-yield (usually more stable) names.
  const raw = payers.map((r, i) => Math.sqrt(r.info.yield) * inv[i]);
  const sumW = raw.reduce((s, w) => s + w, 0);
  const weights = raw.map((w) => w / sumW);
  // notional_i * yield_i / 12 = monthly_i; sum monthly = target
  // Scale so total monthly matches, then optionally cap by coupon budget.
  let scale = 1;
  const draft = payers.map((r, i) => {
    const monthly = monthlyUsd * weights[i];
    const notional = monthly * 12 / r.info.yield;
    const shares = r.m.xPrice! > 0 ? notional / r.m.xPrice! : 0;
    const couponCost = shares * r.cost!;
    return { r, i, monthly, notional, couponCost };
  });
  let couponCost = draft.reduce((s, d) => s + d.couponCost, 0);
  if (capUsd != null && capUsd > 0 && couponCost > capUsd) scale = capUsd / couponCost;
  const legs: MixLeg[] = draft.map((d) => ({
    x: d.r.m.x,
    under: d.r.m.under,
    name: d.r.m.name,
    weight: weights[d.i],
    notional: d.notional * scale,
    couponCost: d.couponCost * scale,
    monthly: d.monthly * scale,
    yield: d.r.info.yield,
    nextAt: d.r.info.next?.at ?? null,
    cadenceDays: d.r.info.cadenceDays,
  }));
  const totalCoupon = legs.reduce((s, l) => s + l.couponCost, 0);
  const totalNotional = legs.reduce((s, l) => s + l.notional, 0);
  const monthly = legs.reduce((s, l) => s + l.monthly, 0);
  // Worst case: no dividend is paid this term, so the coupon expires worthless.
  return { legs, couponCost: totalCoupon, notional: totalNotional, monthly, worstCase: totalCoupon };
}

export function parseIncomeIntent(text: string): { monthly: number; safe: boolean } | null {
  const t = text.trim();
  if (!t) return null;
  const m = t.match(/\$?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const monthly = /year|annual|\/\s*yr|a year/i.test(t) ? n / 12 : n;
  const safe = /safe|conserv|low risk|carefully|steady/i.test(t);
  return { monthly, safe };
}

/** Historical shortfall of a dividend floor, in USD per share, from paid bumps only. */
export function floorFeePerShare(m: MarketSnapshot, floorUsd: number): { fee: number; expected: number; samples: number } {
  const info = dividendInfo(m);
  const paid = info.events.map((e) => e.perShare).filter((x): x is number => x != null && x >= 0);
  const expected = paid.length ? paid.reduce((s, x) => s + x, 0) / paid.length : (info.perYearUsd ?? 0) / Math.max(1, 12 / Math.max((info.cadenceDays ?? 90) / 30, 1));
  const shortfalls = paid.map((x) => Math.max(0, floorUsd - x));
  const avg = shortfalls.length ? shortfalls.reduce((s, x) => s + x, 0) / shortfalls.length : Math.max(0, floorUsd - expected) * 0.5;
  // 10% loading for vault buffer, plus a minimum premium so a low-history name is never free.
  const loaded = avg * 1.1;
  const fee = Math.max(loaded, 0.01, floorUsd * 0.05);
  return { fee, expected, samples: paid.length };
}

export const HAIRCUT: Record<string, number> = {
  usdc: 1,
  stock: 0.95,
  share: 0.9,
  coupon: 0.7,
  perp: 1,
  predict: 0.8,
};

export function haircutValue(kind: keyof typeof HAIRCUT, usd: number): number {
  return Math.max(0, usd) * (HAIRCUT[kind] ?? 0);
}

/** Isolated 1-5x: max loss equals the USDC posted. Coupon income can refill margin over time. */
export function cappedLeverage(marginUsd: number, lev: number, annualYield: number): { notional: number; maxLoss: number; monthsToRefill10: number | null } {
  const L = Math.min(5, Math.max(1, lev));
  const notional = marginUsd * L;
  const monthly = marginUsd * annualYield / 12; // income on the margin if deployed into coupons of the same name
  const monthsToRefill10 = monthly > 0 ? (marginUsd * 0.1) / monthly : null;
  return { notional, maxLoss: marginUsd, monthsToRefill10 };
}
