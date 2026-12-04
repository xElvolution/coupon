"use client";
import { SkelBar } from "@/components/ui/shell";
import { Info } from "@/components/v3/ui";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Logo as TokenLogo } from "@/components/perps/parts";
import { MarketArtwork } from "@/components/app/MarketArtwork";
import { HeroCard } from "@/components/ui/HeroCard";
import { usePredictMarkets, type MarketLive } from "@/components/predict/usePredictMarkets";
import { cents, endLabel, endsIn, pctStr, probPath, statusOf } from "@/components/predict/format";
import { useMarkets } from "@/components/useMarkets";
import { useTrader } from "@/components/predict/TraderProvider";
import { usd, srcLabel } from "@/lib/format";

type Cat = "All" | "Dividends" | "Price" | "Awaiting" | "Resolved";
const CATS: Cat[] = ["All", "Dividends", "Price", "Awaiting", "Resolved"];
type SortKey = "volume" | "liquidity" | "ending" | "newest";

export default function PredictionsPage() {
  const router = useRouter();
  const { markets, error } = usePredictMarkets();
  const snap = useMarkets();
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
              <motion.button key={c} type="button" whileTap={{ scale: 0.95 }} onClick={() => setCat(c)} className={`relative h-10 shrink-0 rounded-full px-4 text-[14px] font-medium transition-colors ${active ? "text-bg" : "bg-surface-3 text-dim"}`}>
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
            <button key={k} type="button" onClick={() => setSortBy(k)} className={`relative h-9 flex-1 rounded-full text-[13px] font-medium transition-colors ${sortBy === k ? "text-ink" : "text-dim"}`}>
              {sortBy === k && <motion.span layoutId="pred-sort-pill" className="absolute inset-0 rounded-full bg-surface" transition={{ type: "spring", stiffness: 450, damping: 32 }} />}
              <span className="relative">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {error && !markets && <div className="rounded-[24px] bg-surface p-5 text-sm text-down">Could not load markets. Retrying.</div>}
      {!markets && !error && (
        <div className="grid grid-cols-1 gap-3.5 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-[380px] animate-pulse rounded-[24px] bg-surface" />)}
        </div>
      )}
      {markets && list.length === 0 && <div className="rounded-[24px] bg-surface p-6 text-sm text-dim">No markets in this view yet.</div>}

      <div className="grid grid-cols-1 gap-3.5 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
        {list.map((m, idx) => (
          <Card key={m.spec.market} m={m} idx={idx} onOpen={(side) => router.push(`/app/predictions/${m.spec.market}${side ? `?side=${side}` : ""}`)} live={snap.get(m.spec.symbol)} holding={(trader.tokens[m.yesMint] ?? 0) + (trader.tokens[m.noMint] ?? 0)} />
        ))}
      </div>
    </div>
  );
}


function Card({ m, idx, onOpen, live, holding }: { m: MarketLive; idx: number; onOpen: (side?: "YES" | "NO") => void; live?: { xPrice: number | null; priceSource: "pyth" | "jupiter" | "pyth-onchain" | "none"; multiplier: number | null }; holding: number }) {
  const st = statusOf(m);
  const yes = m.price, no = 1 - m.price;
  const path = probPath(m).map((p) => Math.round(p.p * 100));
  const pts = path.length >= 2 ? path : [path[0] ?? 50, path[0] ?? 50];
  const first = path[0] ?? 50;
  const delta = Math.round(yes * 100) - first;
  const metric =
    m.spec.kind === "price"
      ? { k: `${m.spec.symbol} now · ${srcLabel(live?.priceSource)}`, v: live?.xPrice ? usd(live.xPrice) : "…", t: `Above $${m.spec.strike}` }
      : { k: "Multiplier now · mainnet", v: live?.multiplier ? live.multiplier.toFixed(6) : "…", t: `Above ${m.spec.baseMultiplier?.toFixed(6)}` };
  return (
    <motion.div role="button" tabIndex={0} onClick={() => onOpen()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: idx * 0.03, duration: 0.25 }}
      whileTap={{ scale: 0.985 }}
      className="group flex cursor-pointer flex-col justify-between overflow-hidden rounded-[26px] bg-surface p-1.5 transition-colors">
      <div>
        <div className="overflow-hidden rounded-[21px]">
          <div>
            <MarketArtwork symbol={m.spec.symbol} category={m.spec.kind === "price" ? "Price · Pyth" : "Dividend · Multiplier"} probability={Math.round(yes * 100)} change24h={`${delta >= 0 ? "+" : ""}${delta} pts`} endDate={st === "live" ? `Ends ${endLabel(m.endTs)}` : st === "awaiting" ? "Awaiting settlement" : `Settled ${m.winner?.toUpperCase()}`} points={pts} height="h-[150px]" />
          </div>
        </div>
        <div className="px-3 pb-2 pt-3.5 sm:px-4">
          <h3 className="text-[17px] font-semibold leading-[1.25] tracking-[-0.02em] text-ink">{m.spec.question}</h3>
          <div className="mt-3 grid grid-cols-2 gap-1.5">
            <div className="rounded-[14px] bg-surface-2 px-3 py-2">
              <div className="truncate text-[11.5px] text-dim">{metric.k}</div>
              <div className="num mt-0.5 truncate text-[14px] font-semibold text-ink">{metric.v}</div>
            </div>
            <div className="rounded-[14px] bg-surface-2 px-3 py-2">
              <div className="text-[11.5px] text-dim">Yes if</div>
              <div className="num mt-0.5 truncate text-[14px] font-semibold text-ink">{metric.t}</div>
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="num font-semibold text-up">Yes {pctStr(yes)}</span>
              <span className="num font-semibold text-down">No {pctStr(no)}</span>
            </div>
            <div className="mt-1.5 flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full">
              <div className="h-full rounded-full bg-up transition-all duration-500" style={{ width: `${yes * 100}%` }} />
              <div className="h-full rounded-full bg-down/70 transition-all duration-500" style={{ width: `${no * 100}%` }} />
            </div>
          </div>
        </div>
      </div>
      <div>
        <div className="relative flex items-center">
          <span className="-ml-3.5 h-4 w-4 shrink-0 rounded-full bg-bg" />
          <div className="mx-1 h-px w-full border-t border-dashed border-line-2" />
          <span className="-mr-3.5 h-4 w-4 shrink-0 rounded-full bg-bg" />
        </div>
        <div className="px-1.5 pb-1.5 pt-2.5">
          {st === "live" ? (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={(e) => { e.stopPropagation(); onOpen("YES"); }} className="flex h-12 items-center justify-between rounded-full bg-ink px-4 text-[14px] font-semibold text-bg transition-transform active:scale-[0.97]">
                <span>Yes</span><span className="num text-[14px] font-semibold">{cents(yes)}</span>
              </button>
              <button type="button" onClick={(e) => { e.stopPropagation(); onOpen("NO"); }} className="flex h-12 items-center justify-between rounded-full bg-surface-3 px-4 text-[14px] font-semibold text-ink transition-transform active:scale-[0.97]">
                <span>No</span><span className="num text-[14px] font-semibold">{cents(no)}</span>
              </button>
            </div>
          ) : (
            <div className="flex h-12 items-center justify-center rounded-full bg-surface-3 text-[13px] font-semibold text-dim">
              {st === "resolved" ? `Settled ${m.winner?.toUpperCase()}${holding > 0 ? " · claim your shares" : ""}` : "Ended · the Coupon Resolver is settling it"}
            </div>
          )}
          <div className="mt-2.5 flex items-center justify-between px-2 pb-1 text-[11.5px] text-dim">
            <span className="num">{usd(m.volume, 2)} Vol · {usd(m.poolValue, 0)} Pool · {m.traders} traders</span>
            <span className="num text-ink">{st === "live" ? endsIn(m.endTs) : endLabel(m.endTs)}</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
