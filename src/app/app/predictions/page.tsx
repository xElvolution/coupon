"use client";
import { SkelBar } from "@/components/ui/shell";
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { PredictGrid, PredictStrip, usePredictTrade } from "@/components/predict/PredictCards";
import { HeroCard } from "@/components/ui/HeroCard";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { statusOf } from "@/components/predict/format";
import { useTrader } from "@/components/predict/TraderProvider";
import { usd } from "@/lib/format";

type Cat = "All" | "Dividends" | "Price" | "Awaiting" | "Resolved";
const CATS: Cat[] = ["All", "Dividends", "Price", "Awaiting", "Resolved"];
type SortKey = "volume" | "liquidity" | "ending" | "newest";

export default function PredictionsPage() {
  const { markets, error } = usePredictMarkets();
  const trader = useTrader();
  const trade = usePredictTrade();
  const [cat, setCat] = useState<Cat>("All");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("ending");

  const list = useMemo(() => {
    let l = [...(markets ?? [])];
    const now = Date.now() / 1000;
    if (cat === "Dividends") l = l.filter((m) => m.spec.kind === "dividend" && statusOf(m, now) === "live");
    else if (cat === "Price") l = l.filter((m) => m.spec.kind === "price" && statusOf(m, now) === "live");
    else if (cat === "Awaiting") l = l.filter((m) => statusOf(m, now) === "awaiting");
    else if (cat === "Resolved") l = l.filter((m) => statusOf(m, now) === "resolved");
    else l = l.filter((m) => statusOf(m, now) !== "resolved");
    if (query.trim()) {
      const q = query.toLowerCase();
      l = l.filter((m) => m.spec.question.toLowerCase().includes(q) || m.spec.symbol.toLowerCase().includes(q));
    }
    l.sort((a, b) => Number(statusOf(a, now) !== "live") - Number(statusOf(b, now) !== "live") || (
      sortBy === "volume" ? b.volume - a.volume : sortBy === "liquidity" ? b.poolValue - a.poolValue : sortBy === "newest" ? b.startTs - a.startTs : a.endTs - b.endTs),
    );
    return l;
  }, [markets, cat, query, sortBy]);

  const totals = useMemo(() => {
    const ms = markets ?? [];
    return {
      volume: ms.reduce((a, m) => a + m.volume, 0),
      liquidity: ms.reduce((a, m) => a + m.poolValue, 0),
      trades: ms.reduce((a, m) => a + m.trades.filter((t) => t.price != null).length, 0),
      traders: new Set(ms.flatMap((m) => m.trades.filter((t) => t.price != null).map((t) => t.wallet))).size,
    };
  }, [markets]);

  return (
    <div className="space-y-3">
      {(() => {
        const dm = (markets ?? []).filter((m) => m.spec.kind === "dividend" && !m.resolved).sort((x, y) => x.endTs - y.endTs);
        return (
          <HeroCard pad="p-0">
            <div className="px-5 pt-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] text-white/60">Predict volume</span>
                <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-white/65">Solana mainnet</span>
              </div>
              {markets ? (
                <>
                  <div className="mt-3 display tab-num text-[48px] leading-none text-white">{usd(totals.volume, 2)}</div>
                  <div className="num mt-2.5 text-[14px] text-white/55">{totals.traders} traders · {usd(totals.liquidity, 0)} in pools · {totals.trades} trades</div>
                </>
              ) : (
                <div aria-label="Loading volume" className="mt-3">
                  <SkelBar tone="dark" w={170} h={46} className="rounded-2xl" />
                  <SkelBar tone="dark" w={230} h={13} className="mt-3.5" />
                </div>
              )}
            </div>
            {dm.length > 0 && (
              <PredictStrip
                list={dm}
                holdingOf={(m) => (trader.tokens[m.yesMint] ?? 0) + (trader.tokens[m.noMint] ?? 0)}
                onTrade={trade.open}
                onSeeAll={() => setCat("Dividends")}
              />
            )}
            {dm.length === 0 && <div className="h-5" />}
          </HeroCard>
        );
      })()}

      <div className="space-y-2.5 pt-1">
        <div className="no-scrollbar row-c -mx-3 flex items-center gap-1.5 overflow-x-auto px-3">
          {CATS.map((c) => {
            const active = cat === c;
            return (
              <motion.button key={c} type="button" aria-pressed={active} whileTap={{ scale: 0.95 }} onClick={() => setCat(c)} className={`relative h-10 shrink-0 rounded-full px-4 text-[14px] font-medium transition-colors ${active ? "text-bg" : "bg-surface-3 text-dim"}`}>
                {active && <motion.span layoutId="pred-cat-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 450, damping: 32 }} />}
                <span className="relative">{c}</span>
              </motion.button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search xStock or question" className="h-11 w-full rounded-full bg-surface pl-10 pr-9 text-[14px] text-ink outline-none placeholder:text-faint" />
            {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear" className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-dim hover:text-ink">✕</button>}
          </div>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-surface-3 p-1">
          {([["ending", "Ending"], ["volume", "Volume"], ["liquidity", "Liquidity"], ["newest", "Newest"]] as [SortKey, string][]).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={sortBy === k} onClick={() => setSortBy(k)} className={`relative h-9 flex-1 rounded-full text-[13px] font-medium transition-colors ${sortBy === k ? "text-ink" : "text-dim"}`}>
              {sortBy === k && <motion.span layoutId="pred-sort-pill" className="absolute inset-0 rounded-full bg-surface" transition={{ type: "spring", stiffness: 450, damping: 32 }} />}
              <span className="relative">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {error && !markets && <div className="rounded-[24px] bg-surface p-5 text-sm text-down">Could not load markets. Retrying.</div>}
      {!markets && !error && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-[230px] animate-pulse rounded-[20px] bg-surface" />)}
        </div>
      )}
      {markets && list.length === 0 && <div className="rounded-[24px] bg-surface p-6 text-center"><div className="text-[14px] font-semibold text-ink">{cat === "Dividends" ? "No live dividend markets" : cat === "Price" ? "No live price markets" : cat === "Awaiting" ? "Nothing waiting to settle" : cat === "Resolved" ? "No settled markets yet" : query ? `Nothing matches "${query}"` : "No markets yet"}</div><div className="mt-1 text-[12.5px] text-dim">{cat === "All" ? "New markets open every week." : "Try All to see every market."}</div>{cat !== "All" && <button type="button" onClick={() => setCat("All")} className="mt-3 h-10 rounded-full bg-surface-3 px-4 text-[13px] font-semibold text-ink">Show all</button>}</div>}

      <PredictGrid list={list} holdingOf={(m) => (trader.tokens[m.yesMint] ?? 0) + (trader.tokens[m.noMint] ?? 0)} onTrade={trade.open} />
      {trade.panel}
    </div>
  );
}
