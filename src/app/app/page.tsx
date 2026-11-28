"use client";
import { openDeposit } from "@/components/app/DepositSheet";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useUniverse, type Asset } from "@/components/ui/useUniverse";
import { useTotals } from "@/components/ui/useTotals";
import { HoursChip, Seg, useWatchlist } from "@/components/ui/kit";
import { AI_NAMES, AssetTable, PctPill } from "@/components/ui/MarketList";
import { DividendBanner, IncomeCard, NextPayouts } from "@/components/dividends/parts";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { Logo } from "@/components/perps/parts";
import { assetHref } from "@/components/ui/links";

type Top = "all" | "stocks" | "crypto" | "dividends" | "earn";
type ListF = "watch" | "all" | "gainers" | "losers" | "dividends";

const ACTIONS: { href: string | null; label: string; d: string; soon?: boolean }[] = [
  { href: "/app/split", label: "Split", d: "M12 3v6M12 9l-6 6M12 9l6 6M4 19h4M16 19h4" },
  { href: "/app/dividends", label: "Dividends", d: "M3 6.5h18v4a2 2 0 0 0 0 3v4H3v-4a2 2 0 0 0 0-3zM14 7v2M14 11v2M14 15v2" },
  { href: "/app/perps", label: "Perps", d: "M4 18l5-6 4 3 7-9M15 6h5v5" },
  { href: "/app/predictions", label: "Predict", d: "M12 3a9 9 0 1 0 9 9M12 7v5l3 3" },
  { href: null, label: "Earn", d: "M12 3v18M5 8h11a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h11", soon: true },
  { href: null, label: "Share", d: "M4 12v7h16v-7M12 3v12M7 8l5-5 5 5", soon: true },
  { href: null, label: "Borrow", d: "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z", soon: true },
  { href: "/app/referrals", label: "Rewards", d: "M20 12v9H4v-9M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z" },
];

function Money({ v, hide }: { v: number; hide: boolean }) {
  return <>{hide ? "••••••" : `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</>;
}

function TotalCard() {
  const t = useTotals();
  const [hide, setHide] = useState(false);
  useEffect(() => { setHide(localStorage.getItem("coupon.hide") === "1"); }, []);
  const flip = () => { const n = !hide; setHide(n); localStorage.setItem("coupon.hide", n ? "1" : "0"); };
  return (
    <div className="panel p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button onClick={flip} className="flex items-center gap-1.5 text-[12px] text-dim hover:text-ink">
            Total assets
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">{hide ? <path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4.4-1" /> : <><path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><circle cx="12" cy="12" r="2.6" /></>}</svg>
          </button>
          <motion.div key={hide ? "h" : "s"} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="num mt-1 text-[30px] font-semibold leading-none tracking-tight text-ink sm:text-[34px]"><Money v={t.total} hide={hide} /></motion.div>
          <div className="num mt-2 text-[12px] text-dim">Open P&amp;L <span className={t.openPnl >= 0 ? "text-up" : "text-down"}>{hide ? "••••" : `${t.openPnl >= 0 ? "+" : "-"}$${Math.abs(t.openPnl).toFixed(2)}`}</span></div>
        </div>
        <button onClick={openDeposit} className="btn btn-lime h-10 shrink-0 px-5 text-[13px]">Deposit</button>
      </div>
      <div className="mt-4 space-y-2">
        {t.accounts.map((a) => (
          <Link key={a.k} href="/app/portfolio" className="flex items-center gap-2.5 text-[12.5px]">
            <span className={`h-2 w-2 rounded-full ${a.k === "Trading" ? "bg-crypto" : a.k === "Predict" ? "bg-stock" : "bg-lime"}`} />
            <span className="text-ink">{a.k}</span><span className="hidden truncate text-faint sm:inline">{a.sub}</span>
            <span className="num ml-auto text-ink"><Money v={a.v} hide={hide} /></span>
            <span className="text-faint">›</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function ActionGrid() {
  const [soon, setSoon] = useState<string | null>(null);
  return (
    <div className="panel grid grid-cols-4 gap-y-3 p-3 sm:grid-cols-8">
      {ACTIONS.map((a) => {
        const inner = (
          <>
            <span className={`relative grid h-11 w-11 place-items-center rounded-2xl border ${a.label === "Dividends" ? "border-lime/40 bg-lime/10 text-lime" : "border-line-2 bg-surface-2 text-ink"}`}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={a.d} /></svg>
              {a.soon && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-surface-3 px-1 text-[8px] font-bold text-dim">SOON</span>}
            </span>
            <span className={`text-[11.5px] ${a.soon ? "text-faint" : "text-ink"}`}>{a.label}</span>
          </>
        );
        return a.href ? (
          <Link key={a.label} href={a.href} className="flex flex-col items-center gap-1.5 transition-transform active:scale-95">{inner}</Link>
        ) : (
          <button key={a.label} onClick={() => { setSoon(a.label); setTimeout(() => setSoon(null), 1800); }} className="relative flex flex-col items-center gap-1.5">
            {inner}
            {soon === a.label && <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="absolute -top-7 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-[10.5px] font-semibold text-bg">Coming soon</motion.span>}
          </button>
        );
      })}
    </div>
  );
}

function Block({ title, a, note, href, soon }: { title: string; a?: Asset; note?: string; href?: string; soon?: boolean }) {
  const body = (
    <div className={`panel h-full p-3 transition-colors ${soon ? "opacity-70" : "hover:border-line-2"}`}>
      <div className="flex items-center justify-between text-[12px] font-semibold text-ink">{title}<span className="text-faint">›</span></div>
      {soon ? (
        <div className="mt-3"><div className="text-[13px] text-dim">Coming soon</div><div className="mt-1 text-[11px] text-faint">{note}</div></div>
      ) : a ? (
        <div className="mt-3 flex items-center gap-2">
          <Logo symbol={a.symbol} size={26} />
          <div className="min-w-0 flex-1"><div className="text-[13px] font-semibold text-ink">{a.ticker}</div><div className="truncate text-[10.5px] text-faint">{note}</div></div>
          <PctPill v={a.change24h} solid />
        </div>
      ) : <div className="mt-3 h-[26px] animate-pulse rounded bg-surface-2" />}
    </div>
  );
  return href && !soon ? <Link href={href}>{body}</Link> : body;
}

export default function Home() {
  const { assets } = useUniverse();
  const { markets } = usePredictMarkets();
  const t = useTotals();
  const w = useWatchlist();
  const [top, setTop] = useState<Top>("all");
  const [f, setF] = useState<ListF>("all");
  const stocks = assets.filter((a) => a.kind === "stock");
  const crypto = assets.filter((a) => a.kind === "crypto");
  const best = (xs: Asset[]) => [...xs].filter((a) => a.change24h != null).sort((a, b) => b.change24h! - a.change24h!)[0] ?? xs[0];
  const topYield = [...stocks].sort((a, b) => (b.div?.yield ?? 0) - (a.div?.yield ?? 0))[0];

  const rows = useMemo(() => {
    let xs = assets;
    if (top === "stocks") xs = xs.filter((a) => a.kind === "stock");
    if (top === "crypto") xs = xs.filter((a) => a.kind === "crypto");
    if (top === "dividends") xs = xs.filter((a) => a.div?.payer);
    if (f === "watch") xs = xs.filter((a) => w.has(a.symbol));
    if (f === "gainers") xs = xs.filter((a) => (a.change24h ?? 0) > 0).sort((a, b) => b.change24h! - a.change24h!);
    if (f === "losers") xs = xs.filter((a) => (a.change24h ?? 0) < 0).sort((a, b) => a.change24h! - b.change24h!);
    if (f === "dividends") xs = xs.filter((a) => a.div?.payer).sort((a, b) => b.div!.yield - a.div!.yield);
    return xs;
  }, [assets, top, f, w]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Seg id="home-top" value={top} onChange={setTop} items={[["all", "All"], ["stocks", "Stocks"], ["crypto", "Crypto"], ["dividends", "Dividends"], ["earn", "Earn"]] as const} />
        <div className="hidden shrink-0 items-center gap-3 md:flex"><HoursChip kind="stock" /><HoursChip kind="crypto" /></div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <TotalCard />
            <DividendBanner assets={assets} markets={markets} />
          </div>
          <ActionGrid />

          {top === "earn" ? (
            <div className="panel p-5 text-center">
              <div className="text-[15px] font-semibold text-ink">Earn is coming soon</div>
              <p className="mx-auto mt-1 max-w-md text-[12.5px] text-dim">Today you can already earn: hold a dividend coupon to collect a stock’s dividends, or add liquidity to the perps pool and earn trading fees.</p>
              <div className="mt-3 flex justify-center gap-2"><Link href="/app/trade" className="btn btn-lime h-9 px-4 text-xs">Buy a dividend coupon</Link><Link href="/app/perps" className="btn btn-line h-9 px-4 text-xs">Perps pool</Link></div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Block title="Stocks" a={best(stocks)} note="Top mover today" href={best(stocks) ? assetHref(best(stocks)) : undefined} />
                <Block title="Crypto" a={best(crypto)} note="Trades 24/7" href={best(crypto) ? assetHref(best(crypto)) : undefined} />
                <Block title="Dividend coupons" a={topYield} note={topYield?.div ? `${(topYield.div.yield * 100).toFixed(2)}% a year` : ""} href="/app/dividends" />
                <Block title="AI" a={best(stocks.filter((s) => AI_NAMES.includes(s.symbol)))} note="NVDA, MSFT, GOOGL, META" href="/app/markets?tab=stocks&chip=ai" />
                <div className="col-span-2 sm:col-span-1"><Block title="Pre-IPO" soon note="Private company shares, tokenized" /></div>
              </div>

              <div className="panel overflow-hidden">
                <div className="flex items-center gap-1.5 overflow-x-auto px-3 pb-2 pt-3 no-scrollbar">
                  <button onClick={() => setF("watch")} className={`grid h-8 w-10 shrink-0 place-items-center rounded-full border ${f === "watch" ? "border-lime bg-lime/12" : "border-line-2"}`}><svg width="15" height="15" viewBox="0 0 24 24" fill={f === "watch" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" className="text-lime"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" /></svg></button>
                  <Seg id="home-list" size="sm" value={f === "watch" ? ("" as ListF) : f} onChange={setF} items={[["all", "All"], ["gainers", "Gainers"], ["losers", "Losers"], ["dividends", "Dividends"]] as const} />
                  <Link href="/app/markets" className="ml-auto shrink-0 text-[11.5px] text-dim hover:text-lime">All markets ›</Link>
                </div>
                <AssetTable rows={rows} empty={f === "watch" ? "Tap the star on any asset to add it to your watchlist." : "Nothing matches."} />
              </div>
            </>
          )}
        </div>

        <div className="space-y-3">
          <IncomeCard claimable={t.claimable} projected={t.projected} total={t.total} connected={!!t.vault.owner} />
          <NextPayouts assets={assets} limit={6} />
        </div>
      </div>
    </div>
  );
}
