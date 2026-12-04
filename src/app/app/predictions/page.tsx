"use client";
import { SkelBar } from "@/components/ui/shell";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Logo as TokenLogo } from "@/components/perps/parts";
import { HeroCard } from "@/components/ui/HeroCard";
import { usePredictMarkets, type MarketLive } from "@/components/predict/usePredictMarkets";
import { cents, phaseFor, statusOf } from "@/components/predict/format";
import { useTrader } from "@/components/predict/TraderProvider";
import { usd } from "@/lib/format";

type Cat = "All" | "Dividends" | "Price" | "Awaiting" | "Resolved";
const CATS: Cat[] = ["All", "Dividends", "Price", "Awaiting", "Resolved"];
const CAT_LABEL: Record<Cat, string> = { All: "All", Dividends: "Dividends", Price: "Price", Awaiting: "Resolving", Resolved: "Settled" };
type SortKey = "volume" | "liquidity" | "ending" | "newest";

export default function PredictionsPage() {
  const router = useRouter();
  const { markets, error } = usePredictMarkets();
  const trader = useTrader();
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
    l.sort((a, b) =>
      sortBy === "volume" ? b.volume - a.volume : sortBy === "liquidity" ? b.poolValue - a.poolValue : sortBy === "newest" ? b.startTs - a.startTs : a.endTs - b.endTs,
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
              <div className="mt-5 pb-4">
                <div className="mb-2.5 flex items-center justify-between px-5">
                  <span className="text-[13px] font-medium text-white/80">Dividend markets</span>
                  <button onClick={() => setCat("Dividends")} className="rounded-full bg-white/10 px-3 py-1 text-[12px] text-white/70">See all</button>
                </div>
                <div className="no-scrollbar flex gap-2.5 overflow-x-auto px-5">
                  {dm.map((m, i) => (
                    <motion.button key={m.spec.market} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} whileTap={{ scale: 0.97 }} onClick={() => router.push(`/app/predictions/${m.spec.market}`)} className="w-[220px] shrink-0 rounded-[20px] bg-white/[0.07] p-3.5 text-left">
                      <div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center overflow-hidden rounded-full bg-white"><TokenLogo symbol={m.spec.symbol} size={26} /></span><span className="text-[13.5px] font-semibold text-white">{m.spec.symbol.replace(/x$/, "")}</span><span className="ml-auto text-[11px] text-white/60">ends {new Date(m.endTs * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></div>
                      <div className="mt-2.5 line-clamp-2 min-h-[34px] text-[12.5px] leading-snug text-white/60">{m.spec.question}</div>
                      <div className="mt-3 flex items-baseline justify-between">
                        <span className="num text-[22px] font-semibold leading-none tracking-[-0.03em] text-lime">{Math.round(m.price * 100)}%</span>
                        <span className="num text-[11.5px] text-white/50">Yes {Math.round(m.price * 100)}¢ · No {Math.round((1 - m.price) * 100)}¢</span>
                      </div>
                      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10"><motion.div initial={{ width: 0 }} animate={{ width: `${m.price * 100}%` }} className="h-full rounded-full bg-lime" /></div>
                    </motion.button>
                  ))}
                </div>
              </div>
            )}
            {dm.length === 0 && <div className="h-5" />}
          </HeroCard>
        );
      })()}

      <div className="space-y-2.5 pt-1">
        <div className="no-scrollbar -mx-3 flex items-center gap-1.5 overflow-x-auto px-3">
          {CATS.map((c) => {
            const active = cat === c;
            return (
              <motion.button key={c} type="button" aria-pressed={active} whileTap={{ scale: 0.95 }} onClick={() => setCat(c)} className={`relative h-10 shrink-0 rounded-full px-4 text-[14px] font-medium transition-colors ${active ? "text-bg" : "bg-surface-3 text-dim"}`}>
                {active && <motion.span layoutId="pred-cat-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 450, damping: 32 }} />}
                <span className="relative">{CAT_LABEL[c]}</span>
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
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-[150px] animate-pulse rounded-[20px] bg-surface" />)}
        </div>
      )}
      {markets && list.length === 0 && <div className="rounded-[24px] bg-surface p-6 text-center"><div className="text-[14px] font-semibold text-ink">{cat === "Dividends" ? "No live dividend markets" : cat === "Price" ? "No live price markets" : cat === "Awaiting" ? "Nothing waiting to settle" : cat === "Resolved" ? "No settled markets yet" : query ? `Nothing matches "${query}"` : "No markets yet"}</div><div className="mt-1 text-[12.5px] text-dim">{cat === "All" ? "New markets open every week." : "Try All to see every market."}</div>{cat !== "All" && <button type="button" onClick={() => setCat("All")} className="mt-3 h-10 rounded-full bg-surface-3 px-4 text-[13px] font-semibold text-ink">Show all</button>}</div>}

      <div className="grid grid-cols-2 items-stretch gap-2.5 md:grid-cols-3 xl:grid-cols-4">
        {list.map((m, idx) => (
          <Card key={m.spec.market} m={m} idx={idx} me={trader.owner?.toBase58()} onOpen={() => router.push(`/app/predictions/${m.spec.market}`)} holding={(trader.tokens[m.yesMint] ?? 0) + (trader.tokens[m.noMint] ?? 0)} />
        ))}
      </div>
    </div>
  );
}


/** Compact two-up market card: logo, ticker, end date, the question, Yes odds and prices. Tap opens the market. */
function Card({ m, idx, onOpen, holding, me }: { m: MarketLive; idx: number; onOpen: () => void; holding: number; me?: string }) {
  const ph = phaseFor(m, me);
  const yes = Math.max(0, Math.min(1, m.price));
  const when = ph.phase === "live" ? `ends ${new Date(m.endTs * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ph.label.toLowerCase();
  return (
    <motion.button type="button" onClick={onOpen} aria-label={m.spec.question}
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(idx * 0.03, 0.3), duration: 0.25 }} whileTap={{ scale: 0.97 }}
      className="pm-card flex h-full min-w-0 flex-col rounded-[20px] p-3.5 text-left">
      <div className="flex min-w-0 items-center gap-2">
        <TokenLogo symbol={m.spec.symbol} size={26} />
        <span className="pm-t min-w-0 truncate text-[13.5px] font-semibold">{m.spec.symbol.replace(/x$/, "")}</span>
        <span data-phase={ph.phase} title={ph.detail} className={`ml-auto shrink-0 text-[11px] ${ph.phase === "closing" || ph.phase === "resolving" ? "font-semibold text-ink" : ph.phase === "delayed" ? "font-semibold text-down" : ph.phase === "settled" || ph.phase === "claimed" ? "font-semibold text-up" : "pm-s"}`}>{when}</span>
      </div>
      <div className="pm-s mt-2.5 line-clamp-2 min-h-[34px] text-[12.5px] leading-snug">{m.spec.question}</div>
      <div className="mt-auto pt-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="pm-pct num text-[22px] font-semibold leading-none tracking-[-0.03em]">{Math.round(yes * 100)}%</span>
          {holding > 0 && <span className="pm-hold rounded-full px-1.5 py-0.5 text-[10px] font-semibold">You hold</span>}
        </div>
        <div className="pm-track mt-2 h-1 overflow-hidden rounded-full"><div className="pm-bar h-full rounded-full" style={{ width: `${yes * 100}%` }} /></div>
        <div className="pm-s num mt-2 flex justify-between text-[11px]"><span>Yes {cents(yes)}</span><span>No {cents(1 - yes)}</span></div>
      </div>
    </motion.button>
  );
}
