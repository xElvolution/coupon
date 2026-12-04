"use client";
// "Pays in X days · Implied Y%" for one coupon, read from its trading price.
import { useCouponQuote, type CouponQuote } from "./useTerm";

export const fmtApy = (n: number | null | undefined) => (n == null || !isFinite(n) ? "–" : `${n < 0 ? "−" : ""}${Math.abs(n * 100).toFixed(2)}%`);
export const fmtDays = (d: number | null | undefined) => (d == null ? "–" : d === 0 ? "today" : d === 1 ? "1 day" : `${d} days`);

export function termText(q: CouponQuote | null) {
  if (!q) return null;
  if (q.paysInDays == null) return "No payout before maturity";
  return `Pays in ${fmtDays(q.paysInDays)} · Implied yield ${fmtApy(q.apy)}`;
}

export function CouponTerm({ symbol, className = "", short }: { symbol: string; className?: string; short?: boolean }) {
  const q = useCouponQuote(symbol);
  if (!q) return null;
  if (q.paysInDays == null) return <span data-coupon-term className={`text-faint ${className}`}>No payout before maturity</span>;
  const title = q.source === "term"
    ? "From the fixed yield pool's price. The value weighted payout date of the dividends this coupon still collects."
    : "From the coupon pool's price against the dividends this coupon still collects.";
  return (
    <span data-coupon-term title={title} className={`fig whitespace-nowrap ${className}`}>
      {short ? <>Pays in {q.paysInDays}d · <span className={q.apy != null && q.apy < 0 ? "text-down" : "text-up"}>{fmtApy(q.apy)}</span></> : <>Pays in {fmtDays(q.paysInDays)} · Implied yield <span className={q.apy != null && q.apy < 0 ? "text-down" : "text-up"}>{fmtApy(q.apy)}</span></>}
    </span>
  );
}

/** on a constant product coupon pool: its own implied yield next to the fixed yield pool's */
export function PoolTermCard({ symbol, under }: { symbol: string; under: string }) {
  const q = useCouponQuote(symbol);
  if (!q) return null;
  return (
    <a href={`/app/coupons/${symbol}`} data-coupon-term className="mx-3 mt-3 flex items-center justify-between gap-3 rounded-[14px] border border-line px-3 py-2.5 hover:bg-surface-2/60">
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-ink">{q.paysInDays == null ? "No payout before maturity" : `Pays in ${fmtDays(q.paysInDays)}`}</span>
        <span className="block truncate text-[11.5px] text-dim">
          {q.paysInDays == null ? `${under} has no dividend projected before the coupon matures` : <>Implied yield at this pool&apos;s price <span className={q.cpmmApy != null && q.cpmmApy < 0 ? "text-down" : "text-up"}>{fmtApy(q.cpmmApy)}</span>{q.termApy != null && <> · fixed yield pool {fmtApy(q.termApy)}</>}</>}
        </span>
      </span>
      <span className="shrink-0 text-[12.5px] font-semibold text-lime">Fixed yield ›</span>
    </a>
  );
}

/** list rows for the convert desk when a coupon is being traded */
export function CouponDeskRows({ symbol }: { symbol: string }) {
  const q = useCouponQuote(symbol);
  if (!q) return null;
  return (
    <>
      <div data-coupon-term className="list-row flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-[14px]">
        <span className="text-dim">Pays in</span>
        <span className="fig truncate text-right font-medium text-ink">{q.paysInDays == null ? "No payout before maturity" : `${fmtDays(q.paysInDays)} · ${q.face != null ? `$${q.face.toFixed(4)} per coupon` : ""}`}</span>
      </div>
      {q.paysInDays != null && (
        <a href={`/app/coupons/${symbol}`} className="list-row flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-[14px]">
          <span className="text-dim">Implied yield</span>
          <span className="fig truncate text-right font-medium"><span className={q.cpmmApy != null && q.cpmmApy < 0 ? "text-down" : "text-ink"}>{fmtApy(q.cpmmApy)}</span>{q.termApy != null && <span className="text-lime"> · fixed {fmtApy(q.termApy)} ›</span>}</span>
        </a>
      )}
    </>
  );
}
