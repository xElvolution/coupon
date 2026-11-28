"use client";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { useUniverse, type Asset } from "@/components/ui/useUniverse";
import { DivChip, HoursChip, Seg, Src, Tabs } from "@/components/ui/kit";
import { AI_NAMES, AssetTable, PctPill, fmtPrice } from "@/components/ui/MarketList";
import { Logo, fmtCompact } from "@/components/perps/parts";
import { PERP_SPECS } from "@/lib/perps/markets";
import { untilText } from "@/lib/dividends";

type Tier = "spot" | "perps" | "stocks";
type Sub = "crypto" | "stocks";
type Chip = "hot" | "dividends" | "ai" | "gainers" | "losers";

function applyChip(xs: Asset[], c: Chip) {
  if (c === "hot") return [...xs].sort((a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0));
  if (c === "dividends") return xs.filter((a) => a.div?.payer).sort((a, b) => b.div!.yield - a.div!.yield);
  if (c === "ai") return xs.filter((a) => AI_NAMES.includes(a.symbol));
  if (c === "gainers") return xs.filter((a) => (a.change24h ?? 0) > 0).sort((a, b) => b.change24h! - a.change24h!);
  return xs.filter((a) => (a.change24h ?? 0) < 0).sort((a, b) => a.change24h! - b.change24h!);
}

function PerpRows({ assets, sub, perps }: { assets: Asset[]; sub: Sub; perps: ReturnType<typeof useUniverse>["perps"] }) {
  const specs = PERP_SPECS.filter((s) => (sub === "crypto" ? s.kind === "crypto" : s.kind === "xstock"));
  return (
    <div>
      <div className="hidden grid-cols-[minmax(0,1.5fr)_110px_100px_minmax(0,1fr)_110px_110px] gap-3 border-b border-line px-3 py-2 text-[11px] font-medium text-faint md:grid">
        <span>Perpetual</span><span className="text-right">Price</span><span className="text-right">24h</span><span>Dividends</span><span className="text-right">Funding / 1h</span><span className="text-right">Status</span>
      </div>
      {specs.map((s, i) => {
        const live = perps?.markets.find((m) => m.symbol === s.symbol);
        const a = assets.find((x) => x.symbol === s.symbol);
        const price = live?.price ?? a?.price ?? null;
        const ch = live?.change24h != null ? live.change24h / 100 : a?.change24h ?? null;
        return (
          <motion.div key={s.symbol} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.02 }}>
            <Link href={`/app/perps?m=${s.symbol}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-2 py-2.5 last:border-0 hover:bg-surface-2/60 md:grid-cols-[minmax(0,1.5fr)_110px_100px_minmax(0,1fr)_110px_110px] md:px-3">
              <span className="flex min-w-0 items-center gap-3">
                <Logo symbol={s.symbol} size={32} />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5"><span className="text-[14px] font-semibold leading-5 text-ink">{s.underlying}-PERP</span><span className="rounded-[4px] bg-white/[0.06] px-1 text-[8.5px] font-semibold text-dim">{s.maxLeverage}x</span></span>
                  <span className="block truncate text-[12px] leading-4 text-faint">{s.name}</span>
                </span>
              </span>
              <span className="fig whitespace-nowrap text-right md:hidden"><span className="block text-[14px] font-medium leading-5 text-ink">{fmtPrice(price)}</span><span className="text-[12px] leading-4">{live ? <span className="text-up">Live</span> : <span className="text-faint">Opening soon</span>}</span></span>
              <span className="fig hidden whitespace-nowrap text-right text-[14px] font-medium text-ink md:block">{fmtPrice(price)}</span>
              <span className="hidden justify-self-end md:block"><PctPill v={ch} /></span>
              <span className="hidden text-[11.5px] md:block">{a?.div?.payer ? <span className="flex items-center gap-2"><DivChip yieldPct={a.div.yield} /><span className="text-dim">longs collect</span></span> : <span className="text-faint">{s.kind === "crypto" ? "None (crypto)" : "No dividend"}</span>}</span>
              <span className="num hidden text-right text-[12px] md:block">{live ? <span className={live.fundingLongHour >= 0 ? "text-up" : "text-down"}>{(live.fundingLongHour * 100).toFixed(3)}%</span> : <span className="text-faint">None</span>}</span>
              <span className="hidden text-right text-[11.5px] md:block">{live ? <span className="text-up">Live · OI {fmtCompact(live.longOi + live.shortOi)}</span> : <span className="text-faint">Opening soon</span>}</span>
            </Link>
          </motion.div>
        );
      })}
      <div className="px-3 py-2.5"><Src>Stock perps open once their live price feed is ready. Dividends and charts are here now.</Src></div>
    </div>
  );
}

function StockDividendRows({ rows }: { rows: Asset[] }) {
  return (
    <div>
      <div className="hidden grid-cols-[minmax(0,1.4fr)_110px_100px_100px_minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b border-line px-3 py-2 text-[11px] font-medium text-faint md:grid">
        <span>Stock</span><span className="text-right">Price</span><span className="text-right">24h</span><span className="text-right">Yearly yield</span><span>Last payout</span><span>Next payout</span>
      </div>
      {rows.map((a, i) => (
        <motion.div key={a.symbol} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.02 }}>
          <Link href={`/app/asset/${a.symbol}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-2 py-2.5 last:border-0 hover:bg-surface-2/60 md:grid-cols-[minmax(0,1.4fr)_110px_100px_100px_minmax(0,1fr)_minmax(0,1fr)] md:px-3">
            <span className="flex min-w-0 items-center gap-3">
              <Logo symbol={a.symbol} size={32} />
              <span className="min-w-0"><span className="block text-[14px] font-semibold leading-5 text-ink">{a.ticker}</span><span className="block truncate text-[12px] leading-4 text-faint">{a.name}</span></span>
            </span>
            <span className="text-right md:hidden">{a.div?.payer ? <><DivChip yieldPct={a.div.yield} />{a.div.next && <span className="mt-1 block text-[11px] text-dim">next in {untilText(a.div.next.at)}</span>}</> : <span className="text-[11.5px] text-faint">No dividend</span>}</span>
            <span className="fig hidden whitespace-nowrap text-right text-[14px] font-medium text-ink md:block">{fmtPrice(a.price)}</span>
            <span className="hidden justify-self-end md:block"><PctPill v={a.change24h} /></span>
            <span className="num hidden text-right text-[13px] md:block">{a.div?.payer ? <span className="text-lime">{(a.div.yield * 100).toFixed(2)}%</span> : <span className="text-faint">None</span>}</span>
            <span className="num hidden text-[12px] text-dim md:block">{a.div?.last ? `${new Date(a.div.last.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · ≈ $${(a.div.last.perShare ?? 0).toFixed(2)}` : ""}</span>
            <span className="num hidden text-[12px] md:block">{a.div?.next ? <span className="text-ink">in {untilText(a.div.next.at)} <span className="text-faint">{a.div.next.kind === "estimated" ? "estimate" : "scheduled"}</span></span> : <span className="text-faint">None</span>}</span>
          </Link>
        </motion.div>
      ))}
    </div>
  );
}

function MarketsInner() {
  const sp = useSearchParams();
  const { assets, perps } = useUniverse();
  const [tier, setTier] = useState<Tier>((sp.get("tab") as Tier) || "spot");
  const [sub, setSub] = useState<Sub>(tier === "stocks" ? "stocks" : "stocks");
  const [chip, setChip] = useState<Chip>((sp.get("chip") as Chip) || "hot");
  useEffect(() => { if (tier === "stocks") setSub("stocks"); }, [tier]);
  const rows = useMemo(() => applyChip(assets.filter((a) => (sub === "crypto" ? a.kind === "crypto" : a.kind === "stock")), chip), [assets, sub, chip]);
  const payers = assets.filter((a) => a.div?.payer);
  const avgYield = payers.length ? payers.reduce((s, a) => s + a.div!.yield, 0) / payers.length : 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-ink">Markets</h1>
          <div className="mt-0.5 flex items-center gap-3"><HoursChip kind="stock" /><HoursChip kind="crypto" /></div>
        </div>
        <Link href="/app/dividends" className="hidden items-center gap-2 rounded-full border border-lime/30 bg-lime/10 px-3 py-1.5 text-[12px] text-lime sm:inline-flex">{payers.length} stocks pay dividends · avg {(avgYield * 100).toFixed(2)}% a year ›</Link>
      </div>

      <div className="panel overflow-hidden">
        <Tabs id="mk-tier" value={tier} onChange={setTier} items={[["spot", "Spot"], ["perps", "Perps"], ["stocks", "Stocks"]] as const} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 pt-3">
          {tier !== "stocks" && (
            <div className="flex gap-5 text-[14px]">
              {([["stocks", "Tokenized stocks"], ["crypto", "Crypto"]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setSub(k)} className={`font-semibold ${sub === k ? "text-ink" : "text-faint hover:text-dim"}`}>{l}{sub === k && <motion.span layoutId="mk-sub" className="mt-0.5 block h-[2px] rounded bg-ink" />}</button>
              ))}
            </div>
          )}
        </div>
        {tier !== "perps" && (
          <div className="px-3 py-2.5">
            <Seg id="mk-chip" size="sm" value={chip} onChange={setChip} items={(sub === "crypto" && tier === "spot" ? [["hot", "Hot"], ["gainers", "Gainers"], ["losers", "Losers"]] : [["hot", "Hot"], ["dividends", "Dividends"], ["ai", "AI"], ["gainers", "Gainers"], ["losers", "Losers"]]) as unknown as readonly (readonly [Chip, string])[]} />
          </div>
        )}
        {tier === "spot" && <AssetTable rows={rows} empty="Nothing matches this filter right now." />}
        {tier === "perps" && <div className="pt-2"><PerpRows assets={assets} sub={sub} perps={perps} /></div>}
        {tier === "stocks" && <StockDividendRows rows={rows} />}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2.5">
          <Src>Stock prices: Pyth and Jupiter, Solana mainnet. Charts: GeckoTerminal. Dividends: each stock’s on chain history.</Src>
          <Link href="/app/replay?x=SPYx" className="text-[11px] text-dim hover:text-lime">How we verify dividends ›</Link>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {[
          ["Own the dividend, not the stock", "A dividend coupon pays you everything a stock pays out for 12 months. Cheaper than the stock.", "/app/trade", "Buy a coupon"],
          ["Split a stock in two", "Turn one stock into its price part and its dividend part. Keep one, sell the other.", "/app/split", "Try split"],
          ["Bet on the next payout", "Markets on whether a stock pays a dividend by a date. Settled by the stock itself.", "/app/predictions", "See markets"],
        ].map(([t, d, h, c]) => (
          <Link key={h} href={h} className="panel group p-4 hover:border-lime/30">
            <div className="text-[14px] font-semibold text-ink">{t}</div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-dim">{d}</p>
            <span className="mt-3 inline-block text-[12px] font-semibold text-lime">{c} <span className="inline-block transition-transform group-hover:translate-x-1">→</span></span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function Markets() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-surface" />}><MarketsInner /></Suspense>;
}
