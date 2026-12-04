"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EarnNav, Chip, Stat, usd, DASH, Note, marketOf } from "@/components/pools/kit";
import { HowItWorks } from "@/components/pools/HowItWorks";
import { TokenDot } from "@/components/app/ui";
import { useCouponQuotes } from "@/components/term/useTerm";
import { fmtApy, fmtDays } from "@/components/term/CouponTerm";

type S = "apy" | "days" | "liq";

export default function CouponsPage() {
  const { data, quotes } = useCouponQuotes();
  const [s, setS] = useState<S>("days");
  const rows = useMemo(() => quotes.map((q) => ({ q, liq: q.m.pool && q.termPrice ? q.m.pool.ru + q.m.pool.rd * q.termPrice : 0 })), [quotes]);
  const live = rows.filter((r) => r.q.paysInDays != null);
  const shown = [...live].sort((a, b) => (s === "apy" ? (b.q.apy ?? -9) - (a.q.apy ?? -9) : s === "liq" ? b.liq - a.liq : (a.q.paysInDays ?? 1e9) - (b.q.paysInDays ?? 1e9)));
  const idle = rows.filter((r) => r.q.paysInDays == null);
  const liq = rows.reduce((t, r) => t + r.liq, 0);
  const best = live.reduce<number | null>((m, r) => (r.q.termApy != null && (m == null || r.q.termApy > m) ? r.q.termApy : m), null);
  const sortBtn = (k: S, l: string, cls = "") => <button onClick={() => setS(k)} className={`${cls} ${s === k ? "text-ink" : "text-faint hover:text-dim"}`}>{l}{s === k ? " ↓" : ""}</button>;
  return (
    <div className="mx-auto w-full max-w-[1160px] pb-dock">
      <EarnNav />
      <div className="flex items-start justify-between gap-3 px-3 pt-3">
        <div>
          <h1 className="text-[22px] font-semibold leading-7 tracking-[-0.02em] text-ink">Fixed yield coupons</h1>
          <p className="text-[12.5px] text-dim">Priced by time to payout. Buy to lock a yield, sell to cash out early.</p>
        </div>
        <HowItWorks topic="coupons" />
      </div>
      <div className="mx-3 mt-3 grid grid-cols-3 gap-3 rounded-[14px] bg-surface-2 px-3 py-2.5">
        <Stat k="Coupons trading" v={data ? String(live.filter((r) => r.q.source === "term").length) : DASH} />
        <Stat k="Pool liquidity" v={data ? usd(liq, 0) : DASH} />
        <Stat k="Best implied yield" v={best == null ? DASH : fmtApy(best)} tone={best != null ? "up" : undefined} />
      </div>
      <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto px-3">
        {([["days", "Soonest payout"], ["apy", "Highest yield"], ["liq", "Most liquid"]] as [S, string][]).map(([k, l]) => <Chip key={k} on={s === k} onClick={() => setS(k)}>{l}</Chip>)}
      </div>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_72px_76px] gap-2 border-b border-line px-3 py-1.5 text-[11px] font-medium sm:grid-cols-[minmax(0,1fr)_96px_96px_96px]">
        <span className="text-faint">Coupon</span>
        <span className="text-right text-faint">Price</span>
        {sortBtn("days", "Pays in", "hidden text-right sm:block")}
        {sortBtn("apy", "Implied yield", "text-right")}
      </div>
      {!data && <div className="px-3 py-6"><Note>Loading coupons…</Note></div>}
      {shown.map(({ q }) => (
        <Link key={q.m.symbol} href={`/app/coupons/${q.m.symbol}`} className="grid grid-cols-[minmax(0,1fr)_72px_76px] items-center gap-2 border-b border-line px-3 py-2.5 hover:bg-surface-2/60 sm:grid-cols-[minmax(0,1fr)_96px_96px_96px]">
          <span className="flex min-w-0 items-center gap-2.5">
            <TokenDot m={marketOf(q.m)} size={30} badge="d" />
            <span className="min-w-0">
              <span className="block truncate text-[14.5px] font-semibold leading-5 text-ink">{q.m.under} coupon</span>
              <span className="block truncate text-[11.5px] leading-4 text-dim">Pays in {fmtDays(q.paysInDays)}<span className="hidden sm:inline"> · {usd(q.face, 4)} of payouts</span></span>
            </span>
          </span>
          <span className="fig text-right text-[13.5px] font-medium text-ink">{usd(q.price, 4)}</span>
          <span className="fig hidden text-right text-[13.5px] text-dim sm:block">{fmtDays(q.paysInDays)}</span>
          <span className={`fig text-right text-[13.5px] font-semibold ${q.apy == null ? "text-faint" : q.apy < 0 ? "text-down" : "text-up"}`}>{fmtApy(q.apy)}</span>
        </Link>
      ))}
      {idle.length > 0 && (
        <div className="px-3 pt-3">
          <div className="text-[11.5px] font-medium text-faint">No dividend before maturity</div>
          <div className="mt-1 flex flex-wrap gap-1.5">{idle.map(({ q }) => <Link key={q.m.symbol} href={`/app/asset/${q.m.symbol}`} className="rounded-full bg-surface-2 px-3 py-1.5 text-[12px] text-dim hover:text-ink">{q.m.under} coupon</Link>)}</div>
        </div>
      )}
      <p className="px-3 pt-3 text-[11px] leading-relaxed text-faint">Price and implied yield come from each coupon&apos;s fixed yield pool. Pays in is the value weighted date of the dividends the coupon still collects, projected from the stock&apos;s own payout history.</p>
    </div>
  );
}
