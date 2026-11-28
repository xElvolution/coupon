"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Logo as TokenLogo } from "@/components/perps/parts";
import { MarketArtwork } from "@/components/app/MarketArtwork";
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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">Predict</h1>
          <p className="mt-0.5 text-[12.5px] text-dim">Buy Yes or No on stock outcomes. Winners get $1 a share, settled by the price feed or the stock’s own dividend on chain.</p>
        </div>
        <div className="num flex gap-4 text-[11.5px] text-dim">
          <span>Volume <span className="text-lime">{markets ? usd(totals.volume, 0) : "…"}</span></span>
          <span>Traders <span className="text-ink">{markets ? totals.traders : "…"}</span></span>
          <span>Trades <span className="text-ink">{markets ? totals.trades : "…"}</span></span>
        </div>
      </div>

      {(() => {
        const dm = (markets ?? []).filter((m) => m.spec.kind === "dividend" && !m.resolved).sort((x, y) => x.endTs - y.endTs);
        if (!dm.length) return null;
        return (
          <div className="stub div-glow overflow-hidden rounded-2xl border border-lime/25 p-3.5">
            <div className="mb-2.5 flex items-center justify-between px-0.5">
              <span className="text-[13px] font-semibold text-lime">Dividend markets · will it pay by the date?</span>
              <button onClick={() => setCat("Dividends")} className="text-[11px] text-dim hover:text-lime">See all ›</button>
            </div>
            <div className="no-scrollbar flex gap-2.5 overflow-x-auto">
              {dm.map((m, i) => (
                <motion.button key={m.spec.market} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} onClick={() => router.push(`/app/predictions/${m.spec.market}`)} className="w-[230px] shrink-0 rounded-xl border border-line-2 bg-bg/60 p-3 text-left hover:border-lime/40">
                  <div className="flex items-center gap-2"><TokenLogo symbol={m.spec.symbol} size={22} /><span className="text-[12.5px] font-semibold text-ink">{m.spec.symbol.replace(/x$/, "")}</span><span className="ml-auto text-[10.5px] text-faint">ends {new Date(m.endTs * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></div>
                  <div className="mt-2 line-clamp-2 min-h-[34px] text-[12px] text-dim">{m.spec.question}</div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-down/30"><motion.div initial={{ width: 0 }} animate={{ width: `${m.price * 100}%` }} className="h-full rounded-full bg-up" /></div>
                  <div className="num mt-1.5 flex justify-between text-[11.5px]"><span className="text-up">Yes {Math.round(m.price * 100)}¢</span><span className="text-down">No {Math.round((1 - m.price) * 100)}¢</span></div>
                </motion.button>
              ))}
            </div>
          </div>
        );
      })()}

      <WalletStrip />

      <div className="flex flex-col gap-2.5 rounded-2xl border border-line-2 bg-surface p-2.5 sm:flex-row sm:items-center sm:justify-between sm:p-3.5">
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5 sm:gap-1.5 sm:pb-0">
          {CATS.map((c) => {
            const active = cat === c;
            return (
              <button key={c} type="button" onClick={() => setCat(c)} className={`relative shrink-0 rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors sm:px-3.5 sm:py-2 sm:text-xs ${active ? "text-bg" : "text-dim hover:text-ink"}`}>
                {active && <motion.span layoutId="pred-cat-pill" className="absolute inset-0 rounded-full bg-lime" transition={{ type: "spring", stiffness: 450, damping: 32 }} />}
                <span className="relative">{c}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-[180px] sm:min-w-[200px]">
            <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search xStock or question..." className="h-9 w-full rounded-full border border-line-2 bg-bg px-3.5 pr-8 text-xs text-ink outline-none transition-colors placeholder:text-faint focus:border-lime/60" />
            {query && <button type="button" onClick={() => setQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-dim hover:text-ink">✕</button>}
          </div>
          <div className="flex items-center justify-between gap-1 rounded-full border border-line-2 bg-bg p-1 sm:justify-start">
            {([["ending", "Ending"], ["volume", "Volume"], ["liquidity", "Liquidity"], ["newest", "Newest"]] as [SortKey, string][]).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setSortBy(k)} className={`flex-1 rounded-full px-2.5 py-1 text-[11px] transition-colors sm:flex-none ${sortBy === k ? "bg-surface-2 font-semibold text-lime" : "text-dim hover:text-ink"}`}>{label}</button>
            ))}
          </div>
        </div>
      </div>

      {error && !markets && <div className="card p-5 text-sm text-rose-300">Could not read the markets from Solana devnet: {error}. Retrying.</div>}
      {!markets && !error && (
        <div className="grid grid-cols-1 gap-3.5 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="card h-[380px] animate-pulse bg-surface-2/40" />)}
        </div>
      )}
      {markets && list.length === 0 && <div className="card p-6 text-sm text-dim">No markets in this view yet.</div>}

      <div className="grid grid-cols-1 gap-3.5 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
        {list.map((m, idx) => (
          <Card key={m.spec.market} m={m} idx={idx} onOpen={(side) => router.push(`/app/predictions/${m.spec.market}${side ? `?side=${side}` : ""}`)} live={snap.get(m.spec.symbol)} holding={(trader.tokens[m.yesMint] ?? 0) + (trader.tokens[m.noMint] ?? 0)} />
        ))}
      </div>
    </div>
  );
}

function WalletStrip() {
  const t = useTrader();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface-2/30 px-3.5 py-2.5 text-[11px] sm:flex-row sm:items-center sm:justify-between sm:text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-dim">
        <span className="rounded-full border border-lime/40 bg-lime/10 px-2 py-0.5 font-semibold text-lime">{t.mode === "wallet" ? "Wallet" : "One tap wallet"}</span>
        <span className="num">{t.owner ? `${t.owner.toBase58().slice(0, 4)}…${t.owner.toBase58().slice(-4)}` : "creating…"}</span>
        <span className="num text-ink">{t.usdc.toLocaleString("en-US", { maximumFractionDigits: 2 })} mUSDC</span>
        <span className="num">{t.sol.toFixed(3)} SOL</span>
        {t.mode === "burner" && <span className="text-faint">Devnet test wallet in this browser, funded by the pm-AMM faucet. Connect Phantom on devnet to trade from your own wallet.</span>}
      </div>
      <div className="flex items-center gap-2">
        {msg && <span className="text-faint">{msg}</span>}
        <button type="button" disabled={t.status === "funding"} onClick={async () => setMsg((await t.fund()).msg)} className="rounded-full border border-line-2 px-3 py-1 font-semibold text-ink hover:border-lime/60 hover:text-lime disabled:opacity-50">
          {t.status === "funding" ? "Funding…" : "Get 1,000 test mUSDC"}
        </button>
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
      className="card group flex cursor-pointer flex-col justify-between overflow-hidden border-line-2 transition-all duration-300 hover:-translate-y-1 hover:border-lime/45 hover:shadow-[0_24px_60px_-24px_rgba(200,245,96,0.18)]">
      <div>
        <div className="overflow-hidden border-b border-line">
          <div className="transition-transform duration-500 group-hover:scale-[1.02]">
            <MarketArtwork symbol={m.spec.symbol} category={m.spec.kind === "price" ? "Price · Pyth" : "Dividend · Multiplier"} probability={Math.round(yes * 100)} change24h={`${delta >= 0 ? "+" : ""}${delta} pts`} endDate={st === "live" ? `Ends ${endLabel(m.endTs)}` : st === "awaiting" ? "Awaiting settlement" : `Settled ${m.winner?.toUpperCase()}`} points={pts} height="h-28 sm:h-34" />
          </div>
        </div>
        <div className="p-3.5 pb-3 sm:p-5 sm:pb-4">
          <h3 className="display text-[16px] leading-[1.2] text-ink transition-colors group-hover:text-lime sm:text-[19px]">{m.spec.question}</h3>
          <div className="mt-2.5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line">
            <div className="bg-surface px-2.5 py-1.5 sm:px-3 sm:py-2">
              <div className="micro !text-[8px] text-dim">{metric.k}</div>
              <div className="num mt-0.5 truncate text-[11px] font-semibold text-ink sm:text-xs">{metric.v}</div>
            </div>
            <div className="bg-surface px-2.5 py-1.5 sm:px-3 sm:py-2">
              <div className="micro !text-[8px] text-dim">YES if</div>
              <div className="num mt-0.5 truncate text-[11px] font-semibold text-lime sm:text-xs">{metric.t}</div>
            </div>
          </div>
          <div className="mt-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="num font-semibold text-lime">Yes {pctStr(yes)}</span>
              <span className="num font-semibold text-rose-400">No {pctStr(no)}</span>
            </div>
            <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-l-full bg-lime transition-all duration-500" style={{ width: `${yes * 100}%` }} />
              <div className="h-full rounded-r-full bg-rose-500/80 transition-all duration-500" style={{ width: `${no * 100}%` }} />
            </div>
          </div>
        </div>
      </div>
      <div>
        <div className="relative flex items-center">
          <span className="-ml-2 h-4 w-4 shrink-0 rounded-full border border-line-2 bg-bg" />
          <div className="perf-h h-1.5 w-full bg-surface-2/60" />
          <span className="-mr-2 h-4 w-4 shrink-0 rounded-full border border-line-2 bg-bg" />
        </div>
        <div className="bg-surface-2/30 px-3.5 pb-3 pt-2.5 sm:px-5 sm:pb-4 sm:pt-3">
          {st === "live" ? (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={(e) => { e.stopPropagation(); onOpen("YES"); }} className="flex h-9 items-center justify-between rounded-xl border border-lime/40 bg-lime/12 px-3 text-xs font-semibold text-lime transition-all hover:bg-lime hover:text-bg sm:h-10">
                <span>Yes</span><span className="num text-xs font-bold sm:text-sm">{cents(yes)}</span>
              </button>
              <button type="button" onClick={(e) => { e.stopPropagation(); onOpen("NO"); }} className="flex h-9 items-center justify-between rounded-xl border border-rose-500/35 bg-rose-500/12 px-3 text-xs font-semibold text-rose-300 transition-all hover:bg-rose-500 hover:text-white sm:h-10">
                <span>No</span><span className="num text-xs font-bold sm:text-sm">{cents(no)}</span>
              </button>
            </div>
          ) : (
            <div className="flex h-9 items-center justify-center rounded-xl border border-line-2 text-xs font-semibold text-dim sm:h-10">
              {st === "resolved" ? `Settled ${m.winner?.toUpperCase()}${holding > 0 ? " · claim your shares" : ""}` : "Ended · the Coupon Resolver is settling it"}
            </div>
          )}
          <div className="mt-2 flex items-center justify-between text-[10px] text-dim sm:text-[11px]">
            <span className="num">{usd(m.volume, 2)} Vol · {usd(m.poolValue, 0)} Pool · {m.traders} traders</span>
            <span className="num text-share">{st === "live" ? endsIn(m.endTs) : endLabel(m.endTs)}</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
