"use client";
import { PageSkeleton } from "@/components/ui/shell";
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
import { Info } from "@/components/v3/ui";
import { EmptyArt } from "@/components/ui/EmptyArt";
import { HeroCard } from "@/components/ui/HeroCard";
import { isMeme } from "@/lib/crypto-list";

type Tier = "spot" | "perps" | "stocks";
type Chip = "all" | "stocks" | "crypto" | "memes" | "dividends" | "gainers" | "losers";
const PILLS: [Chip, string][] = [["all", "All"], ["stocks", "Stocks"], ["crypto", "Crypto"], ["memes", "Memes"], ["dividends", "Dividends"], ["gainers", "Gainers"], ["losers", "Losers"]];

function applyChip(xs: Asset[], c: Chip) {
  const hot = (ys: Asset[]) => [...ys].sort((a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0));
  if (c === "all") return hot(xs);
  if (c === "stocks") return hot(xs.filter((a) => a.kind === "stock"));
  if (c === "crypto") return hot(xs.filter((a) => a.kind === "crypto"));
  if (c === "memes") return hot(xs.filter((a) => a.kind === "crypto" && isMeme(a.symbol)));
  if (c === "dividends") return xs.filter((a) => a.div?.payer).sort((a, b) => b.div!.yield - a.div!.yield);
  if (c === "gainers") return xs.filter((a) => (a.change24h ?? 0) > 0).sort((a, b) => b.change24h! - a.change24h!);
  return xs.filter((a) => (a.change24h ?? 0) < 0).sort((a, b) => a.change24h! - b.change24h!);
}

function PerpRows({ assets, chip, perps, onReset }: { assets: Asset[]; chip: Chip; perps: ReturnType<typeof useUniverse>["perps"]; onReset: () => void }) {
  // every supported perp market, crypto and stock; the ones already trading onchain carry funding and open interest
  const listed = PERP_SPECS;
  const keep = new Set(applyChip(assets.filter((a) => listed.some((s) => s.symbol === a.symbol)), chip).map((a) => a.symbol));
  const specs = listed.filter((s) => keep.has(s.symbol) || (chip === "all" && !assets.some((a) => a.symbol === s.symbol)));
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
            <Link href={`/app/perps?m=${s.symbol}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-3 py-3 last:border-0 hover:bg-surface-2/60 md:grid-cols-[minmax(0,1.5fr)_110px_100px_minmax(0,1fr)_110px_110px] md:px-3">
              <span className="flex min-w-0 items-center gap-3">
                <Logo symbol={s.symbol} size={40} />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5"><span className="text-[15px] font-semibold leading-5 tracking-[-0.015em] text-ink">{s.underlying}-PERP</span><span className="rounded-[4px] bg-white/[0.06] px-1 text-[8.5px] font-semibold text-dim">{s.maxLeverage}x</span></span>
                  <span className="block mt-0.5 truncate text-[13px] leading-4 text-dim">{s.name}</span>
                </span>
              </span>
              <span className="fig whitespace-nowrap text-right md:hidden"><span className="block text-[15px] font-medium leading-5 text-ink">{fmtPrice(price)}</span><span className="flex items-center justify-end gap-1.5 text-[11.5px] leading-4"><span className={ch == null ? "text-faint" : ch >= 0 ? "text-up" : "text-down"}>{ch == null ? "" : `${ch >= 0 ? "+" : ""}${(ch * 100).toFixed(2)}%`}</span><span className="text-faint">{live ? `${(live.fundingLongHour * 100).toFixed(3)}% · OI ${fmtCompact(live.longOi + live.shortOi)}` : "Opening soon"}</span></span></span>
              <span className="fig hidden whitespace-nowrap text-right text-[14px] font-medium text-ink md:block">{fmtPrice(price)}</span>
              <span className="hidden justify-self-end md:block"><PctPill v={ch} /></span>
              <span className="hidden text-[11.5px] md:block">{a?.div?.payer ? <span className="flex items-center gap-2"><DivChip yieldPct={a.div.yield} /><span className="text-dim">longs collect</span></span> : <span className="text-faint">{s.kind === "crypto" ? "None (crypto)" : "No dividend"}</span>}</span>
              <span className="num hidden text-right text-[12px] md:block">{live ? <span className={live.fundingLongHour >= 0 ? "text-up" : "text-down"}>{(live.fundingLongHour * 100).toFixed(3)}%</span> : <span className="text-faint">None</span>}</span>
              <span className="hidden text-right text-[11.5px] md:block">{live ? <span className="text-up">Live · OI {fmtCompact(live.longOi + live.shortOi)}</span> : <span className="text-faint">Opening soon</span>}</span>
            </Link>
          </motion.div>
        );
      })}
      {specs.length === 0 && <EmptyArt title="No perps match" line="Try another filter to see every market." cta="Show all" onCta={onReset} />}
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
          <Link href={`/app/asset/${a.symbol}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-3 py-3 last:border-0 hover:bg-surface-2/60 md:grid-cols-[minmax(0,1.4fr)_110px_100px_100px_minmax(0,1fr)_minmax(0,1fr)] md:px-3">
            <span className="flex min-w-0 items-center gap-3">
              <Logo symbol={a.symbol} size={40} />
              <span className="min-w-0"><span className="block text-[15px] font-semibold leading-5 tracking-[-0.015em] text-ink">{a.ticker}</span><span className="block mt-0.5 truncate text-[13px] leading-4 text-dim">{a.name}</span></span>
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
  const [chip, setChip] = useState<Chip>((sp.get("chip") as Chip) || "all");
  const rows = useMemo(() => applyChip(assets, chip), [assets, chip]);
  const stockRows = useMemo(() => applyChip(assets.filter((a) => a.kind === "stock"), chip === "crypto" || chip === "stocks" ? "all" : chip), [assets, chip]);
  const payers = assets.filter((a) => a.div?.payer);
  const avgYield = payers.length ? payers.reduce((s, a) => s + a.div!.yield, 0) / payers.length : 0;

  return (
    <div className="space-y-3">
      <HeroCard>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[14px] text-white/60">Average dividend yield</span>
          <span className="flex items-center gap-3"><HoursChip kind="stock" compact /><HoursChip kind="crypto" compact /></span>
        </div>
        <div className="mt-3 flex items-baseline gap-2">
          {payers.length ? (
            <><span className="display tab-num text-[52px] leading-none text-white">{(avgYield * 100).toFixed(2)}</span>
            <span className="text-[20px] font-medium text-white/50">% a year</span></>
          ) : <span className="block h-[52px] w-44 animate-pulse rounded-2xl bg-white/[0.08]" />}
        </div>
        <div className="mt-2.5 text-[14px] text-white/55">{payers.length ? `${payers.length} stocks pay dividends · ${assets.length} markets live` : "Reading dividend history"}</div>
        <motion.div whileTap={{ scale: 0.97 }} className="mt-5">
          <Link href="/app/dividends" className="flex h-[50px] items-center justify-center rounded-full bg-lime text-[15.5px] font-semibold text-[#121a02]">See payout calendar</Link>
        </motion.div>
      </HeroCard>

      <div className="panel market-panel overflow-hidden">
        <Tabs id="mk-tier" value={tier} onChange={(v) => { setTier(v); if (v !== "spot" && chip === "memes") setChip("all"); }} items={[["spot", "Spot"], ["perps", "Perps"], ["stocks", "Stocks"]] as const} />
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-3 py-3">
          {PILLS.filter(([k]) => (tier === "spot" || k !== "memes") && (tier !== "stocks" || (k !== "stocks" && k !== "crypto" && k !== "memes"))).map(([k, l]) => (
            <button key={k} onClick={() => setChip(k)} className={`h-9 shrink-0 rounded-full px-4 text-[13.5px] font-medium transition-colors ${chip === k ? "bg-ink text-bg" : "chip-idle bg-white/[0.06] text-dim hover:text-ink"}`}>{l}</button>
          ))}
        </div>
        {tier === "spot" && <AssetTable rows={rows.filter((a) => a.price != null)} empty="Nothing matches this filter right now." />}
        {tier === "perps" && <div className="pt-2"><PerpRows assets={assets} chip={chip} perps={perps} onReset={() => setChip("all")} /></div>}
        {tier === "stocks" && <StockDividendRows rows={stockRows} />}
        <div className="flex items-center justify-end border-t border-line px-3 py-2">
          <Info title="About this data" size={15}>
            <p>Stock prices come from Pyth and Jupiter. Charts come from GeckoTerminal. Dividends come from each stock’s onchain history.</p>
            <p><Link href="/app/replay?x=SPYx" className="font-semibold text-lime">How we verify dividends ›</Link></p>
          </Info>
        </div>
      </div>

    </div>
  );
}

export default function Markets() {
  return <Suspense fallback={<PageSkeleton />}><MarketsInner /></Suspense>;
}
