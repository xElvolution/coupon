"use client";
import { chgTone, signedPct } from "@/lib/pct";
import { PageSkeleton } from "@/components/ui/shell";
import Link from "next/link";
import { Suspense, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { useUniverse, type Asset } from "@/components/ui/useUniverse";
import { AssetChip, PerpStatusChip, Tabs, useWatchlist, Star } from "@/components/ui/kit";
import { AssetTable, MD_COLS, MD_COLS_6, MD_COLS_7, PctPill, SparkCell, fmtPct, fmtPrice } from "@/components/ui/MarketList";
import { Logo, fmtCompact } from "@/components/perps/parts";
import { PERP_SPECS } from "@/lib/perps/markets";
import { perpMarket, perpStatus } from "@/lib/perps/status";
import { Info } from "@/components/v3/ui";
import { EmptyArt } from "@/components/ui/EmptyArt";
import { isMeme } from "@/lib/crypto-list";
import { PoolRows } from "@/components/pools/PoolRows";

type Tier = "spot" | "perps" | "stocks" | "pools";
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

function AboutData() {
  return (
    <Info title="About this data" size={13} compact>
      <p>Stock prices come from Pyth and Jupiter. Charts come from GeckoTerminal. Dividends come from each stock's onchain history.</p>
    </Info>
  );
}

function lastPayoutLabel(a: Asset) {
  const last = a.div?.last;
  if (!last) return null;
  const date = new Date(last.at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (last.perShare != null && isFinite(last.perShare)) return `${date}, $${last.perShare.toFixed(2)}`;
  return date;
}

function nextPayoutLabel(at: number, now = Date.now()) {
  const ms = at - now;
  if (ms <= 0) return null;
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor(ms / 3_600_000);
  if (days >= 1) return `In ${days} day${days === 1 ? "" : "s"}`;
  if (hours >= 1) return `In ${hours} hour${hours === 1 ? "" : "s"}`;
  return "Soon";
}

function LastPayout({ a }: { a: Asset }) {
  const label = lastPayoutLabel(a);
  return label ? <span className="num text-ink">{label}</span> : <span className="text-faint">None</span>;
}

function NextPayout({ a }: { a: Asset }) {
  const next = a.div?.next;
  const label = next ? nextPayoutLabel(next.at) : null;
  if (!label) return <span className="text-faint">None</span>;
  return (
    <span className="@container flex items-baseline justify-end gap-1 overflow-hidden whitespace-nowrap">
      <span className="shrink-0 text-ink">{label}</span>
      {next!.kind === "estimated" && <span className="min-w-0 truncate text-faint hidden @[140px]:inline">estimate</span>}
    </span>
  );
}

function Yield({ a, suffix = "" }: { a: Asset; suffix?: string }) {
  return a.div?.payer
    ? <span className="fig font-medium text-ink">{(a.div.yield * 100).toFixed(2)}%{suffix}</span>
    : <span className="text-faint">None</span>;
}

function PerpRows({ assets, chip, perps, onReset }: { assets: Asset[]; chip: Chip; perps: ReturnType<typeof useUniverse>["perps"]; onReset: () => void }) {
  const w = useWatchlist();
  const listed = PERP_SPECS;
  const keep = new Set(applyChip(assets.filter((a) => listed.some((s) => s.symbol === a.symbol)), chip).map((a) => a.symbol));
  const specs = listed.filter((s) => keep.has(s.symbol) || (chip === "all" && !assets.some((a) => a.symbol === s.symbol)));
  const rows = specs.map((s) => {
    const live = perpMarket(perps, s.symbol);
    return { s, live, a: assets.find((x) => x.symbol === s.symbol), status: perpStatus(perps, s.symbol) };
  });
  rows.sort((a, b) => Number(b.status === "live") - Number(a.status === "live"));
  const showFunding = rows.some((r) => r.live != null && Number.isFinite(r.live.fundingLongHour));
  const showOi = rows.some((r) => r.live != null && Number.isFinite(r.live.longOi + r.live.shortOi));
  const cols = showFunding && showOi ? MD_COLS : showFunding || showOi ? MD_COLS_7 : MD_COLS_6;
  return (
    <div>
      <div className={`hidden ${cols} gap-x-3 border-b border-line px-4 py-2 text-[11px] font-medium text-faint md:grid`}>
        <span>Name</span>
        <span className="text-right">Price</span>
        <span className="text-center">24h</span>
        <span className="text-center">7d</span>
        <span className="text-right"><span className="relative inline-block">Dividends<span className="absolute right-full top-1/2 mr-0.5 -translate-y-1/2"><AboutData /></span></span></span>
        {showFunding && <span className="text-right">Funding / 1h</span>}
        {showOi && <span className="text-right">Open interest</span>}
        <span />
      </div>
      {rows.map(({ s, live, a, status }, i) => {
        const price = live?.price ?? a?.price ?? null;
        const ch = live?.change24h != null ? live.change24h / 100 : a?.change24h ?? null;
        const oi = live != null ? live.longOi + live.shortOi : null;
        return (
          <motion.div key={s.symbol} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.02 }}>
            <Link href={`/app/perps?m=${s.symbol}`} className={`group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-3 py-3 last:border-0 hover:bg-surface-2/60 ${cols} md:gap-x-3 md:px-4`}>
              <span className="flex min-w-0 items-center gap-3">
                <Logo symbol={s.symbol} size={40} />
                <span className="min-w-0">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-[15px] font-semibold leading-5 tracking-[-0.015em] text-ink">{s.underlying}-PERP</span>
                    <span className="inline-flex h-4 shrink-0 items-center rounded-full px-1.5 font-sans text-[10px] font-medium normal-case leading-none bg-surface-3 text-dim">{s.maxLeverage}x</span>
                    <PerpStatusChip status={status} />
                  </span>
                  <span className="block mt-0.5 truncate text-[13px] leading-4 text-dim">{s.name}</span>
                </span>
              </span>
              <span className="fig hidden whitespace-nowrap text-right text-[14px] font-medium text-ink md:block">{fmtPrice(price)}</span>
              <span className="fig whitespace-nowrap text-right md:hidden">
                <span className="block text-[15px] font-medium leading-5 text-ink">{fmtPrice(price)}</span>
                <span className="flex items-center justify-end gap-1.5 text-[11.5px] leading-4">
                  <span className={ch == null ? "text-faint" : chgTone(ch)}>{ch == null ? "" : fmtPct(ch)}</span>
                  {live && <span className="text-faint">{showFunding ? `${(live.fundingLongHour * 100).toFixed(3)}%` : ""}{showOi ? `${showFunding ? ", " : ""}OI ${fmtCompact(live.longOi + live.shortOi)}` : ""}</span>}
                </span>
              </span>
              <span className="hidden justify-self-center md:block"><PctPill v={ch} /></span>
              <SparkCell data={a?.spark} change7d={a?.change7d ?? null} />
              <span className="hidden min-w-0 text-right text-[12px] md:block">{a?.div?.payer ? <span className="fig font-medium text-ink">{(a.div.yield * 100).toFixed(2)}% / yr</span> : <span className="text-faint">None</span>}</span>
              {showFunding && <span className="num hidden text-right text-[12px] md:block">{live && Number.isFinite(live.fundingLongHour) ? <span className={live.fundingLongHour >= 0 ? "text-up" : "text-down"}>{(live.fundingLongHour * 100).toFixed(3)}%</span> : <span className="text-faint">None</span>}</span>}
              {showOi && <span className="num fig hidden whitespace-nowrap text-right text-[13px] font-medium text-ink md:block">{oi != null && Number.isFinite(oi) ? fmtCompact(oi) : <span className="font-medium text-faint">None</span>}</span>}
              <span className="hidden justify-self-end md:block"><Star on={w.has(s.symbol)} onClick={() => w.toggle(s.symbol)} /></span>
            </Link>
          </motion.div>
        );
      })}
      {specs.length === 0 && <EmptyArt title="No perps match" line="Try another filter to see every market." cta="Show all" onCta={onReset} />}
    </div>
  );
}

function StockDividendRows({ rows, info }: { rows: Asset[]; info?: ReactNode }) {
  const w = useWatchlist();
  return (
    <div>
      <div className={`hidden ${MD_COLS} gap-x-3 border-b border-line px-4 py-2 text-[11px] font-medium text-faint md:grid`}>
        <span>Name</span>
        <span className="text-right">Price</span>
        <span className="text-center">24h</span>
        <span className="text-center">7d</span>
        <span className="text-right"><span className="relative inline-block">Yearly yield<span className="absolute right-full top-1/2 mr-0.5 -translate-y-1/2">{info}</span></span></span>
        <span className="text-right">Last payout</span>
        <span className="text-right">Next payout</span>
        <span />
      </div>
      {rows.map((a, i) => (
        <motion.div key={a.symbol} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.02 }}>
          <Link href={`/app/asset/${a.symbol}`} className={`group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-3 py-3 last:border-0 hover:bg-surface-2/60 ${MD_COLS} md:gap-x-3 md:px-4`}>
            <span className="flex min-w-0 items-center gap-3">
              <Logo symbol={a.symbol} size={40} />
              <span className="min-w-0">
                <span className="flex min-w-0 items-center gap-1.5"><span className="truncate text-[15px] font-semibold leading-5 tracking-[-0.015em] text-ink">{a.ticker}</span><AssetChip kind={a.kind} />{a.perpLive && <span className="inline-flex h-4 shrink-0 items-center rounded-full px-1.5 font-sans text-[10px] font-medium normal-case leading-none bg-surface-3 text-dim">Perp</span>}</span>
                <span className="block mt-0.5 truncate text-[13px] leading-4 text-dim">{a.name}</span>
              </span>
            </span>
            <span className="fig hidden whitespace-nowrap text-right text-[14px] font-medium text-ink md:block">{fmtPrice(a.price)}</span>
            <span className="text-right md:hidden">
              {a.div?.payer ? (
                <>
                  <Yield a={a} />
                  {a.div.next && nextPayoutLabel(a.div.next.at) && <span className="mt-1 block text-[11px] text-dim">{nextPayoutLabel(a.div.next.at)}</span>}
                </>
              ) : <span className="text-[11.5px] text-faint">None</span>}
            </span>
            <span className="hidden justify-self-center md:block"><PctPill v={a.change24h} /></span>
            <SparkCell data={a.spark} change7d={a.change7d} />
            <span className="num hidden text-right text-[13px] md:block"><Yield a={a} /></span>
            <span className="num hidden whitespace-nowrap text-right text-[12px] md:block"><LastPayout a={a} /></span>
            <span className="num hidden text-right text-[12px] md:block"><NextPayout a={a} /></span>
            <span className="hidden justify-self-end md:block"><Star on={w.has(a.symbol)} onClick={() => w.toggle(a.symbol)} /></span>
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
  const about = <AboutData />;

  return (
    <div className="space-y-3">
      <div className="panel market-panel overflow-hidden">
        <Tabs id="mk-tier" value={tier} onChange={(v) => { setTier(v); if (v !== "spot" && chip === "memes") setChip("all"); }} items={[["spot", "Spot"], ["perps", "Perps"], ["stocks", "Stocks"], ["pools", "Pools"]] as const} />
        {tier === "pools" ? <div className="pt-2"><PoolRows /></div> : <div className="no-scrollbar row-c flex gap-2 overflow-x-auto px-3 py-3">
          {PILLS.filter(([k]) => (tier === "spot" || k !== "memes") && (tier !== "stocks" || (k !== "stocks" && k !== "crypto" && k !== "memes"))).map(([k, l]) => (
            <button key={k} onClick={() => setChip(k)} className={`h-9 shrink-0 rounded-full px-4 text-[13.5px] font-medium transition-colors ${chip === k ? "bg-ink text-bg" : "chip-idle bg-white/[0.06] text-dim hover:text-ink"}`}>{l}</button>
          ))}
        </div>}
        {tier === "spot" && <AssetTable rows={rows.filter((a) => a.price != null)} empty="Nothing matches this filter right now." info={about} />}
        {tier === "perps" && <PerpRows assets={assets} chip={chip} perps={perps} onReset={() => setChip("all")} />}
        {tier === "stocks" && <StockDividendRows rows={stockRows} info={about} />}
      </div>
    </div>
  );
}

export default function Markets() {
  return <Suspense fallback={<PageSkeleton />}><MarketsInner /></Suspense>;
}
