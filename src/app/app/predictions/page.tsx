"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Logo as TokenLogo } from "@/components/perps/parts";
import Icon3D from "@/components/v3/Icon3D";
import { Info, Segment } from "@/components/v3/ui";
import { usePredictMarkets, type MarketLive } from "@/components/predict/usePredictMarkets";
import { cents, endLabel, endsIn, pctStr, probPath, statusOf } from "@/components/predict/format";
import { useMarkets } from "@/components/useMarkets";
import { useTrader } from "@/components/predict/TraderProvider";
import { usd } from "@/lib/format";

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
    <div className="mx-auto max-w-[1100px]">
      <div className="flex flex-col items-center text-center">
        <Icon3D name="orb" size={84} mode="auto" float />
        <h1 className="mt-3 flex items-center gap-1 text-[26px] font-semibold tracking-tight text-ink sm:text-[30px]">
          Predict
          <Info title="Predict"><p>Buy Yes or No on stock outcomes. Winners get $1 a share, settled by the price feed or the stock&apos;s own dividend on chain.</p><p>Runs on Solana devnet with test mUSDC.</p></Info>
        </h1>
        <p className="mt-1 text-[13px] text-dim">Yes or No on stock outcomes</p>
        <div className="fig mt-5 flex gap-8">
          <div><div className="text-[18px] font-semibold text-lime">{markets ? usd(totals.volume, 0) : "·"}</div><div className="text-[11px] text-faint">Volume</div></div>
          <div><div className="text-[18px] font-semibold text-ink">{markets ? totals.traders : "·"}</div><div className="text-[11px] text-faint">Traders</div></div>
          <div><div className="text-[18px] font-semibold text-ink">{markets ? totals.trades : "·"}</div><div className="text-[11px] text-faint">Trades</div></div>
        </div>
        <WalletStrip />
      </div>

      <Segment id="pred-cat" value={cat} onChange={setCat} items={CATS.map((c) => [c, ({ All: "All", Dividends: "Dividend", Price: "Price", Awaiting: "Pending", Resolved: "Settled" } as const)[c]] as const)} className="mt-8" />
      <div className="mx-auto mt-3 flex max-w-[520px] items-center gap-2">
        <div className="glass flex h-10 flex-1 items-center gap-2 rounded-full px-4">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-faint"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5" /></svg>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint" />
        </div>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)} aria-label="Sort" className="glass h-10 rounded-full bg-transparent px-3 text-[12.5px] font-semibold text-ink outline-none">
          <option value="ending">Ending</option><option value="volume">Volume</option><option value="liquidity">Liquidity</option><option value="newest">Newest</option>
        </select>
      </div>

      <div className="mt-6">
        {error && !markets && <div className="glass rounded-[22px] p-5 text-center text-[13px] text-down">Could not read markets. Retrying.</div>}
        {!markets && !error && <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="glass h-[260px] animate-pulse rounded-[26px]" />)}</div>}
        {markets && list.length === 0 && <div className="py-12 text-center text-[13px] text-faint">Nothing here yet</div>}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((m, idx) => (
            <Card key={m.spec.market} m={m} idx={idx} onOpen={(side) => router.push(`/app/predictions/${m.spec.market}${side ? `?side=${side}` : ""}`)} live={snap.get(m.spec.symbol)} holding={(trader.tokens[m.yesMint] ?? 0) + (trader.tokens[m.noMint] ?? 0)} />
          ))}
        </div>
      </div>
    </div>
  );
}

function WalletStrip() {
  const t = useTrader();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="glass fig mt-5 inline-flex h-11 items-center gap-3 rounded-full pl-4 pr-1.5 text-[12.5px]">
      <span className="text-ink">{t.usdc.toLocaleString("en-US", { maximumFractionDigits: 2 })} <span className="text-faint">mUSDC</span></span>
      <Info title="Trading wallet" size={13}><p>{t.mode === "burner" ? "A devnet test wallet in this browser, funded by the faucet. Connect Phantom on devnet to trade from your own wallet." : "Trading from your connected wallet on devnet."}</p><p className="fig">{t.owner ? `${t.owner.toBase58().slice(0, 4)}…${t.owner.toBase58().slice(-4)}` : ""} · {t.sol.toFixed(3)} SOL</p></Info>
      <button type="button" disabled={t.status === "funding"} onClick={async () => { const r = await t.fund(); setMsg(r.ok ? "Added" : "Try later"); setTimeout(() => setMsg(null), 2500); }} className="h-8 rounded-full bg-lime px-3 text-[12px] font-bold text-bg disabled:opacity-50">
        {t.status === "funding" ? "Adding" : msg ?? "+1,000"}
      </button>
    </div>
  );
}

function Card({ m, idx, onOpen, live, holding }: { m: MarketLive; idx: number; onOpen: (side?: "YES" | "NO") => void; live?: { xPrice: number | null; priceSource: "pyth" | "jupiter" | "pyth-onchain" | "none"; multiplier: number | null }; holding: number }) {
  const st = statusOf(m);
  const yes = m.price, no = 1 - m.price;
  const path = probPath(m).map((p) => Math.round(p.p * 100));
  const first = path[0] ?? 50;
  const delta = Math.round(yes * 100) - first;
  const target = m.spec.kind === "price" ? `Above $${m.spec.strike}` : "Pays a dividend";
  const now = m.spec.kind === "price" ? (live?.xPrice ? usd(live.xPrice) : "·") : null;
  return (
    <motion.div role="button" tabIndex={0} onClick={() => onOpen()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
      initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(idx, 9) * 0.04, duration: 0.4 }}
      className="glass group flex cursor-pointer flex-col rounded-[26px] p-4 transition-transform duration-300 hover:-translate-y-1">
      <div className="flex items-center gap-2.5">
        <TokenLogo symbol={m.spec.symbol} size={34} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-ink">{m.spec.symbol.replace(/x$/, "")}</div>
          <div className="text-[11px] text-faint">{m.spec.kind === "price" ? "Price" : "Dividend"}{now ? ` · ${now}` : ""}</div>
        </div>
        <div className="text-right">
          <div className="fig text-[22px] font-semibold leading-none text-ink">{pctStr(yes)}</div>
          <div className={`fig text-[11px] ${delta >= 0 ? "text-up" : "text-down"}`}>{delta >= 0 ? "+" : ""}{delta} pts</div>
        </div>
      </div>
      <h3 className="mt-3 line-clamp-2 min-h-[40px] text-[14.5px] font-medium leading-snug text-ink group-hover:text-lime">{m.spec.question}</h3>
      <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
        <motion.div initial={{ width: 0 }} animate={{ width: `${yes * 100}%` }} transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }} className="h-full rounded-full bg-up" />
      </div>
      <div className="mt-1 text-[11px] text-faint">Yes if {target}</div>
      <div className="perf-line my-4" />
      {st === "live" ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={(e) => { e.stopPropagation(); onOpen("YES"); }} className="flex h-10 items-center justify-between rounded-2xl bg-up/12 px-3.5 text-[13px] font-semibold text-up hover:bg-up/20"><span>Yes</span><span className="fig">{cents(yes)}</span></button>
          <button type="button" onClick={(e) => { e.stopPropagation(); onOpen("NO"); }} className="flex h-10 items-center justify-between rounded-2xl bg-down/12 px-3.5 text-[13px] font-semibold text-down hover:bg-down/20"><span>No</span><span className="fig">{cents(no)}</span></button>
        </div>
      ) : (
        <div className="flex h-10 items-center justify-center rounded-2xl bg-white/[0.04] text-[12.5px] font-semibold text-dim">{st === "resolved" ? `Settled ${m.winner?.toUpperCase()}${holding > 0 ? " · Claim" : ""}` : "Settling"}</div>
      )}
      <div className="fig mt-3 flex items-center justify-between text-[11px] text-faint">
        <span>{usd(m.volume, 0)} vol</span>
        <span>{st === "live" ? endsIn(m.endTs) : endLabel(m.endTs)}</span>
      </div>
    </motion.div>
  );
}
