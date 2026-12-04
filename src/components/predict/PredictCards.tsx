"use client";
import Link from "next/link";
import { useState } from "react";
import { motion } from "framer-motion";
import { Logo as TokenLogo } from "@/components/perps/parts";
import { usePredictMarkets, type MarketLive } from "@/components/predict/usePredictMarkets";
import { MarketView } from "@/components/predict/MarketView";
import { cents, endLabel, statusOf } from "@/components/predict/format";
import { usd } from "@/lib/format";

/** Polymarket-style market card: logo and ticker, the question, a live odds bar, volume and end date, and Yes / No buttons that show the live price.
 *  Yes and No open the trade panel on that side; the question opens the full market page. */
export function PredictCard({ m, idx = 0, holding = 0, onTrade }: { m: MarketLive; idx?: number; holding?: number; onTrade: (m: MarketLive, side: "YES" | "NO") => void }) {
  const st = statusOf(m);
  const yes = Math.max(0, Math.min(1, m.price));
  const live = st === "live";
  const when = live ? `Ends ${endLabel(m.endTs)}` : st === "awaiting" ? "Settling" : `Settled ${m.winner?.toUpperCase() ?? ""}`;
  const name = m.spec.symbol.replace(/x$/, "");
  const href = `/app/predictions/${m.spec.market}`;
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(idx * 0.03, 0.3), duration: 0.25 }}
      className="pm-card pm-card-lg flex h-full min-w-0 flex-col rounded-[20px] p-4 lg:p-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <TokenLogo symbol={m.spec.symbol} size={36} />
        <div className="min-w-0 flex-1">
          <div className="pm-t truncate text-[13.5px] font-semibold leading-tight">{name}</div>
          <div className="pm-s truncate text-[11.5px] leading-tight">{m.spec.kind === "dividend" ? "Dividend market" : "Price market"}</div>
        </div>
        {holding > 0 && <span className="pm-hold shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold">You hold</span>}
      </div>
      <Link href={href} className="pm-t mt-3 block line-clamp-2 min-h-[2.6em] text-[15px] font-semibold leading-[1.3] tracking-[-0.01em] hover:underline">{m.spec.question}</Link>
      <div className="mt-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="pm-pct num text-[26px] font-semibold leading-none tracking-[-0.03em]">{Math.round(yes * 100)}%<span className="pm-s ml-1.5 text-[12px] font-normal tracking-normal">chance</span></span>
        </div>
        <div className="pm-track mt-2.5 flex h-1.5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`Yes ${Math.round(yes * 100)} percent`}>
          <div className="pm-bar h-full rounded-full" style={{ width: `${yes * 100}%` }} />
        </div>
      </div>
      <div className="pm-s num mt-3 flex items-center justify-between text-[11.5px]">
        <span>{usd(m.volume, 0)} Vol</span><span>{when}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" disabled={!live} onClick={() => onTrade(m, "YES")} aria-label={`Buy Yes at ${cents(yes)}`} className="pm-yes flex h-11 items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold">Yes <span className="num font-bold">{cents(yes)}</span></button>
        <button type="button" disabled={!live} onClick={() => onTrade(m, "NO")} aria-label={`Buy No at ${cents(1 - yes)}`} className="pm-no flex h-11 items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold">No <span className="num font-bold">{cents(1 - yes)}</span></button>
      </div>
    </motion.div>
  );
}

/** A grid of PredictCards plus the trade panel they open. */
export function PredictGrid({ list, holdingOf, className = "" }: { list: MarketLive[]; holdingOf?: (m: MarketLive) => number; className?: string }) {
  const { reload } = usePredictMarkets();
  const [sel, setSel] = useState<{ id: string; side: "YES" | "NO" } | null>(null);
  const cur = sel ? list.find((x) => x.spec.market === sel.id) ?? null : null;
  return (
    <>
      <div className={`grid grid-cols-1 items-stretch gap-3 md:grid-cols-2 xl:grid-cols-3 lg:gap-4 ${className}`}>
        {list.map((m, i) => <PredictCard key={m.spec.market} m={m} idx={i} holding={holdingOf?.(m) ?? 0} onTrade={(x, side) => setSel({ id: x.spec.market, side })} />)}
      </div>
      {cur && sel && <MarketView key={`${sel.id}-${sel.side}`} m={cur} initialSide={sel.side} reload={reload} embedded onClose={() => setSel(null)} />}
    </>
  );
}
