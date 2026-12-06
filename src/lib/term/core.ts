// Time to payout pricing for dividend coupons. A coupon (d) pays the dividends of one xStock unit
// until its maturity. Its fair value is the expected payouts discounted to today:
//   price = face / (1 + r)^t
// face = expected USDC per coupon still to be paid before maturity, t = years to the (value
// weighted) payout, r = the implied yield. Mirrors coupon_term's curve in floating point for quotes.
import type { MarketSnapshot } from "../types";
import { dividendInfo } from "../dividends";

export const YEAR_S = 365 * 86_400;
const DAY_MS = 86_400_000;

export type Payout = { at: number; usd: number; kind: "scheduled" | "estimated" };
export type CouponTerms = { payouts: Payout[]; face: number; payoutTs: number; nextTs: number; maturity: number } | null;

/** projected dividends per coupon between now and maturity (unix s), from the stock's own history */
export function couponTerms(m: Pick<MarketSnapshot, "x" | "under" | "name" | "bumps" | "xPrice" | "multiplier" | "newMultiplier" | "newMultiplierEffective" | "trailingYield" | "bumpsSource">, maturity: number, now = Date.now()): CouponTerms {
  const info = dividendInfo(m as MarketSnapshot, now);
  if (!info.next || !m.xPrice) return null;
  const cadence = info.cadenceDays ? info.cadenceDays * DAY_MS : null;
  const avg = info.events.slice(-4).reduce((a, e) => a + e.pct, 0) / Math.max(1, Math.min(4, info.events.length));
  const payouts: Payout[] = [];
  let at = info.next.at, pct = info.next.pct ?? avg, kind = info.next.kind;
  while (at <= maturity * 1000 && payouts.length < 12) {
    payouts.push({ at, usd: m.xPrice * pct, kind });
    if (!cadence) break;
    at += cadence;
    pct = avg;
    kind = "estimated";
  }
  if (!payouts.length) return null;
  const face = payouts.reduce((s, p) => s + p.usd, 0);
  if (!(face > 0)) return null;
  const payoutTs = Math.round(payouts.reduce((s, p) => s + p.usd * p.at, 0) / face / 1000);
  return { payouts, face, payoutTs, nextTs: Math.round(payouts[0].at / 1000), maturity };
}

/** implied annual yield of buying at `price` a claim worth `face` in `tYears` */
export function impliedYield(price: number, face: number, tYears: number) {
  if (!(price > 0) || !(face > 0) || !(tYears > 0)) return null;
  return Math.pow(face / price, 1 / tYears) - 1;
}
export const fairPrice = (face: number, r: number, tYears: number) => face / Math.pow(1 + r, tYears);
export const daysUntil = (ts: number, now = Date.now()) => Math.max(0, Math.ceil((ts * 1000 - now) / DAY_MS));

// ---------- coupon_term curve (float mirror) ----------
export type TermPoolState = {
  face: number; // USDC per coupon
  payoutTs: number;
  nextTs: number;
  termsTs: number; // last set_terms (or init): the program allows the next one 6 h later
  lnRate: number;
  scalarRoot: number;
  rd: number; // coupons in the pool
  ru: number; // USDC in the pool
  supply: number; // LP
  incomeX: number;
  volume: number;
  trades: number;
};
export const FEE = 0.003;
const lnOdds = (p: number) => Math.log(p / (1 - p));

export function curve(s: TermPoolState, now = Date.now() / 1000) {
  const t = s.payoutTs - now;
  if (t <= 0) return null;
  const pt = s.rd * s.face, asset = s.ru;
  const scalar = (s.scalarRoot * YEAR_S) / t;
  const anchor = Math.exp((s.lnRate * t) / YEAR_S) - lnOdds(pt / (pt + asset)) / scalar;
  const rateAt = (p: number) => lnOdds(p) / scalar + anchor;
  return {
    t, pt, asset,
    /** marginal price per coupon now */
    price: s.face / Math.exp((s.lnRate * t) / YEAR_S),
    impliedApy: Math.exp(s.lnRate) - 1,
    /** USDC out for selling `d` coupons (after fee) */
    sell(d: number) {
      const p = (pt + d * s.face) / (pt + asset);
      if (p > 0.96) return null;
      const er = rateAt(p);
      if (er < 1) return null;
      const out = ((d * s.face) / er) * (1 - FEE);
      return out < asset ? { usdc: out, avg: out / d, rate: er } : null;
    },
    /** USDC in for buying exactly `d` coupons (after fee) */
    buy(d: number) {
      if (d >= s.rd) return null;
      const p = (pt - d * s.face) / (pt + asset);
      if (p <= 0) return null;
      const er = rateAt(p);
      if (er < 1) return null;
      const cost = (d * s.face) / er / (1 - FEE);
      return { usdc: cost, avg: cost / d, rate: er };
    },
    /** coupons for a USDC budget (bisection on buy) */
    buyFor(usdc: number) {
      let lo = 0, hi = s.rd * 0.999;
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        const q = this.buy(mid);
        if (q && q.usdc <= usdc) lo = mid; else hi = mid;
      }
      return lo;
    },
    /** implied APY at the post trade state (what the pool will quote next) */
    apyAfter(dToPool: number, usdcFromPool: number) {
      const pt2 = pt + dToPool * s.face, a2 = asset - usdcFromPool;
      const er = rateAt(pt2 / (pt2 + a2));
      return er > 1 ? Math.exp((Math.log(er) * YEAR_S) / t) - 1 : null;
    },
  };
}
