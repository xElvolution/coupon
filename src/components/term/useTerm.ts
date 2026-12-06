"use client";
// Time to payout data for every coupon: the payout schedule, the time aware pool (coupon_term) and
// the implied yield at each venue's trading price.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useConnection } from "@/lib/wallet";
import { useVault } from "@/components/useVault";
import { TermClient } from "@/lib/term/sdk";
import { TERM_DEPLOYMENT } from "@/lib/term/deployment";
import { curve, daysUntil, impliedYield, YEAR_S } from "@/lib/term/core";
import type { TermData, TermMarket, TermTrade } from "@/lib/term/server";

export type { TermData, TermMarket, TermTrade };

let shared: { at: number; data: TermData } | null = null;
let inflight: Promise<TermData | null> | null = null;
const subs = new Set<(d: TermData) => void>();
export async function fetchTerm(force = false): Promise<TermData | null> {
  if (!force && shared && Date.now() - shared.at < 20_000) return shared.data;
  if (force) inflight = null;
  inflight ??= fetch(`/api/term${force ? "?fresh=1" : ""}`).then((r) => (r.ok ? r.json() : null)).then((d: TermData | null) => {
    if (d?.markets) { shared = { at: Date.now(), data: d }; subs.forEach((f) => f(d)); }
    return d?.markets ? d : shared?.data ?? null;
  }).catch(() => shared?.data ?? null).finally(() => { inflight = null; });
  return inflight;
}

export function useTermData() {
  const [data, setData] = useState<TermData | null>(shared?.data ?? null);
  useEffect(() => {
    subs.add(setData);
    fetchTerm().then((d) => d && setData(d));
    const t = setInterval(() => fetchTerm(), 30_000);
    return () => { subs.delete(setData); clearInterval(t); };
  }, []);
  return { data, reload: () => fetchTerm(true) };
}

export type CouponQuote = {
  m: TermMarket;
  paysInDays: number | null;
  nextInDays: number | null;
  face: number | null;
  /** time aware pool */
  termPrice: number | null;
  termApy: number | null;
  /** constant product pool (no time awareness) at its own price */
  cpmmPrice: number | null;
  cpmmApy: number | null;
  /** headline: the time aware pool when it trades, else the constant product price */
  price: number | null;
  apy: number | null;
  source: "term" | "cpmm" | null;
};

export function quoteOf(m: TermMarket | undefined, cpmmPrice: number | null, now = Date.now()): CouponQuote | null {
  if (!m) return null;
  const p = m.pool;
  const c = p ? curve(p, now / 1000) : null;
  const payoutTs = p && c ? p.payoutTs : m.terms?.payoutTs ?? null;
  const face = p && c ? p.face : m.terms?.face ?? null;
  const t = payoutTs ? (payoutTs - now / 1000) / YEAR_S : null;
  const cpmmApy = cpmmPrice && face && t && t > 0 ? impliedYield(cpmmPrice, face, t) : null;
  const termPrice = c ? c.price : null, termApy = c ? c.impliedApy : null;
  return {
    m, face, termPrice, termApy, cpmmPrice, cpmmApy,
    paysInDays: payoutTs ? daysUntil(payoutTs, now) : null,
    nextInDays: m.terms ? daysUntil(m.terms.nextTs, now) : null,
    price: termPrice ?? cpmmPrice, apy: termApy ?? cpmmApy, source: termPrice != null ? "term" : cpmmApy != null ? "cpmm" : null,
  };
}

/** quote for one coupon (by xStock symbol) */
export function useCouponQuote(symbol: string | null | undefined) {
  const { data } = useTermData();
  const v = useVault();
  const cm = symbol ? v.markets[symbol] : undefined;
  return useMemo(() => quoteOf(data?.markets.find((x) => x.symbol === symbol), cm?.poolPrice ?? null), [data, symbol, cm?.poolPrice]);
}

/** every coupon's quote */
export function useCouponQuotes() {
  const { data, reload } = useTermData();
  const v = useVault();
  const quotes = useMemo(() => (data?.markets ?? []).map((m) => quoteOf(m, v.markets[m.symbol]?.poolPrice ?? null)!).filter(Boolean), [data, v.markets]);
  return { data, quotes, reload };
}

/** the connected wallet's coupons, USDC and term LP for one market */
export function useTermWallet(symbol: string) {
  const v = useVault();
  const { connection } = useConnection();
  const tc = useMemo(() => (v.vault && TERM_DEPLOYMENT ? new TermClient(v.vault, TERM_DEPLOYMENT) : null), [v.vault]);
  const m = v.vault?.dep.markets.find((x) => x.symbol === symbol) ?? null;
  const [lp, setLp] = useState(0n);
  const refresh = useCallback(async () => {
    if (!tc || !m || !v.owner || !TERM_DEPLOYMENT?.pools[symbol]) return setLp(0n);
    const k = tc.keys(m);
    const a = await connection.getTokenAccountBalance(tc.vault.ata(k.tlp!, v.owner)).catch(() => null);
    setLp(a ? BigInt(a.value.amount) : 0n);
  }, [tc, m, v.owner, connection, symbol]);
  useEffect(() => { refresh(); }, [refresh, v.tx.state]);
  const pos = v.positions[symbol];
  return { v, tc, m, lp, coupons: pos ? pos.d : 0n, usdc: v.usdc, refresh };
}

export function useTermActivity(symbol: string) {
  const [d, setD] = useState<TermTrade[] | null>(null);
  useEffect(() => {
    let on = true;
    const load = () => fetch(`/api/term?symbol=${encodeURIComponent(symbol)}`).then((r) => (r.ok ? r.json() : null)).then((x) => on && Array.isArray(x) && setD(x)).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => { on = false; clearInterval(t); };
  }, [symbol]);
  return d;
}
