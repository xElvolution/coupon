"use client";
import { Info } from "@/components/v3/ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Logo } from "@/components/perps/parts";
import { CouponGlyph, Src, useNow } from "@/components/ui/kit";
import type { Asset } from "@/components/ui/useUniverse";
import { fmtDate, untilText, type DivInfo } from "@/lib/dividends";
import type { MarketLive } from "@/lib/predict/activity";

export function upcoming(assets: Asset[]) {
  return assets.filter((a) => a.div?.next).map((a) => ({ a, d: a.div as DivInfo, next: a.div!.next! })).sort((x, y) => x.next.at - y.next.at);
}

/** the hero: one plain sentence about the next payout, then the details */
export function DividendBanner({ assets, markets }: { assets: Asset[]; markets: MarketLive[] | null }) {
  const now = useNow(30_000);
  const up = upcoming(assets);
  const first = up[0];
  const divMkt = (markets ?? []).filter((m) => m.spec.kind === "dividend" && !m.resolved).sort((a, b) => b.price - a.price)[0];
  const slides = [
    first && (
      <Link key="d" href="/app/dividends" className="block h-full">
        <div className="flex h-full items-center gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/80"><CouponGlyph size={12} /> Earn dividends</div>
            <div className="mt-1 text-[22px] font-bold leading-tight text-white sm:text-[26px]">Next payout in {untilText(first.next.at, now)}</div>
            <div className="mt-1 text-[12.5px] text-white/80">{first.a.ticker} · {first.next.kind === "scheduled" ? "scheduled on chain" : "estimated from its past payouts"} · {(first.d.yield * 100).toFixed(2)}% a year</div>
          </div>
          <div className="flex -space-x-2">{up.slice(0, 4).map((u) => <Logo key={u.a.symbol} symbol={u.a.symbol} size={34} />)}</div>
        </div>
      </Link>
    ),
    divMkt && (
      <Link key="p" href={`/app/predictions/${divMkt.spec.market}`} className="block h-full">
        <div className="text-[11px] font-semibold text-white/80">Dividend markets</div>
        <div className="mt-1 text-[20px] font-bold leading-tight text-white sm:text-[24px]">{divMkt.spec.question.replace(/\?$/, "")}?</div>
        <div className="mt-1 text-[12.5px] text-white/80">Crowd says {Math.round(divMkt.price * 100)}% yes · settled by the stock’s own on chain dividend</div>
      </Link>
    ),
    <Link key="f" href="/app/perps" className="block h-full">
      <div className="text-[11px] font-semibold text-white/80">Perps that pay</div>
      <div className="mt-1 text-[20px] font-bold leading-tight text-white sm:text-[24px]">Long a stock perp, collect its dividend</div>
      <div className="mt-1 text-[12.5px] text-white/80">Booked on chain the moment the stock pays. Stock perps open as their price feeds go live; SOL trades now.</div>
    </Link>,
  ].filter(Boolean) as React.ReactNode[];
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((x) => (x + 1) % Math.max(1, slides.length)), 6000);
    return () => clearInterval(id);
  }, [slides.length]);
  const idx = i % Math.max(1, slides.length);
  return (
    <div>
      <div className="sheen relative h-[118px] overflow-hidden rounded-2xl bg-lime px-4 py-3.5 sm:h-[124px] sm:px-5">
        <svg className="pointer-events-none absolute -right-6 -top-8 h-[180px] w-[260px] opacity-25" viewBox="0 0 260 180" fill="none" stroke="#090909" strokeWidth="1">
          {Array.from({ length: 14 }).map((_, k) => <path key={k} d={`M0 ${40 + k * 9} C 70 ${10 + k * 9}, 150 ${90 + k * 7}, 260 ${30 + k * 10}`} />)}
        </svg>
        <AnimatePresence mode="wait">
          <motion.div key={idx} initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -18 }} transition={{ duration: 0.35 }} className="relative h-full">
            {slides[idx] ?? <div className="text-bg">Loading dividends…</div>}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="mt-2 flex justify-center gap-1.5">
        {slides.map((_, k) => <button key={k} aria-label={`Slide ${k + 1}`} onClick={() => setI(k)} className={`h-1 rounded-full transition-all ${k === idx ? "w-5 bg-ink" : "w-2 bg-line-2"}`} />)}
      </div>
    </div>
  );
}

export function NextPayouts({ assets, limit = 6, title = "Upcoming dividends" }: { assets: Asset[]; limit?: number; title?: string }) {
  const now = useNow(60_000);
  const up = upcoming(assets).slice(0, limit);
  return (
    <div className="panel overflow-hidden">
      <div className="panel-h">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink"><span className="text-lime"><CouponGlyph size={13} /></span>{title}</span>
        <Link href="/app/dividends" className="text-[11.5px] text-dim hover:text-lime">Calendar ›</Link>
      </div>
      {up.length === 0 && <div className="p-4 text-[12px] text-dim">Loading dividend history…</div>}
      {up.map(({ a, d, next }) => (
        <Link key={a.symbol} href={`/app/asset/${a.symbol}`} className="flex items-center gap-3 border-b border-line px-3 py-2.5 last:border-0 hover:bg-surface-2/60">
          <Logo symbol={a.symbol} size={28} />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-ink">{a.ticker}</span>
            <span className="block text-[11px] text-dim">{fmtDate(next.at)} · {next.kind === "scheduled" ? <span className="text-lime">scheduled</span> : "estimate"}</span>
          </span>
          <span className="num text-right">
            <span className="block text-[13px] text-lime">in {untilText(next.at, now)}</span>
            <span className="block text-[11px] text-dim">{d.last?.perShare ? `last ≈ $${d.last.perShare.toFixed(2)}/share` : `${(d.yield * 100).toFixed(2)}% a year`}</span>
          </span>
        </Link>
      ))}
      <div className="flex justify-end px-3 py-2"><Info title="About dates" size={15}><p>Past payouts are the stock’s onchain dividend history. Dates marked estimate follow its usual rhythm.</p></Info></div>
    </div>
  );
}

export function IncomeCard({ claimable, projected, total, connected, className = "" }: { claimable: number; projected: number; total: number; connected: boolean; className?: string }) {
  const y = total > 0 ? projected / total : 0;
  return (
    <div className={`stub div-glow rounded-2xl border border-lime/20 p-4 ${className}`}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-lime"><CouponGlyph size={13} /> Dividend income</span>
        <Link href="/app/dividends" className="text-[11px] text-dim hover:text-lime">Details ›</Link>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        <div><div className="lbl">Ready to collect</div><div className="num mt-1 text-[19px] font-semibold text-ink">${claimable.toFixed(2)}</div></div>
        <div className="border-l border-dashed border-line-2 pl-3"><div className="lbl">Next 12 months</div><div className="num mt-1 text-[19px] font-semibold text-lime">${projected.toFixed(2)}</div></div>
        <div className="border-l border-dashed border-line-2 pl-3"><div className="lbl">Your yield</div><div className="num mt-1 text-[19px] font-semibold text-ink">{(y * 100).toFixed(2)}%</div></div>
      </div>
      <div className="mt-3"><Src>{connected ? "Ready to collect is read from your vault on chain. Next 12 months is a projection from each stock’s last year of dividends." : "Connect a wallet to see dividends you hold. Projections use each stock’s last year of dividends."}</Src></div>
    </div>
  );
}
