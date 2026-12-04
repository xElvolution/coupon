"use client";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Logo } from "@/components/perps/parts";
import { AssetChip, DivChip, Spark, Star, useWatchlist } from "./kit";
import { assetHref } from "./links";
import { EmptyArt } from "./EmptyArt";
import type { Asset } from "./useUniverse";
import { untilText } from "@/lib/dividends";

export const fmtPrice = (n: number | null) => {
  if (n == null) return "";
  if (n > 0 && n < 0.01) return `$${n.toLocaleString("en-US", { minimumSignificantDigits: 3, maximumSignificantDigits: 3, maximumFractionDigits: 10 })}`;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n < 10 ? 4 : 2 })}`;
};
export const fmtPct = (n: number | null) => (n == null ? "" : `${n >= 0 ? "+" : ""}${(n * 100).toFixed(2)}%`);

export function PctPill({ v, solid = false }: { v: number | null; solid?: boolean }) {
  const up = (v ?? 0) >= 0;
  if (v == null) return null;
  return (
    <span className={`num fig inline-flex min-w-[62px] justify-center rounded-full px-2 py-[3px] text-[12px] font-semibold ${solid ? (up ? "bg-up text-bg" : "pm-no") : up ? "bg-up/12 text-up" : "bg-down/12 text-down"}`}>{fmtPct(v)}</span>
  );
}

// Desktop only — mobile stays name | price+24h. Tracks span the full table width.
const MD_COLS = "md:grid-cols-[minmax(200px,2.4fr)_minmax(88px,0.8fr)_minmax(76px,0.7fr)_80px_minmax(100px,0.95fr)_minmax(108px,1fr)_minmax(140px,1.35fr)_32px]";

export const fmtUsdShort = (n: number | null | undefined) => {
  if (n == null || !isFinite(n)) return "";
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
};

export function AssetRow({ a, i = 0, showDiv = true }: { a: Asset; i?: number; showDiv?: boolean }) {
  const w = useWatchlist();
  const next = a.div?.next;
  return (
    <motion.div layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: Math.min(i, 12) * 0.02 }}>
      <Link href={assetHref(a)} className={`group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-3 py-3 last:border-0 hover:bg-surface-2/60 ${MD_COLS} md:gap-x-4 md:px-4`}>
        <span className="flex min-w-0 items-center gap-3">
          <Logo symbol={a.symbol} size={40} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5"><span className="text-[15px] font-semibold leading-5 tracking-[-0.015em] text-ink">{a.ticker}</span><AssetChip kind={a.kind} /></span>
            <span className="block mt-0.5 truncate text-[13px] leading-4 text-dim">{a.name}</span>
          </span>
        </span>
        <span className="fig hidden whitespace-nowrap text-right text-[14px] font-medium text-ink md:block">{fmtPrice(a.price)}</span>
        <span className="fig whitespace-nowrap text-right md:hidden">
          <span className="block text-[15px] font-medium leading-5 text-ink">{fmtPrice(a.price)}</span>
          {a.change24h != null && <span className={`block text-[12px] leading-4 ${a.change24h >= 0 ? "text-up" : "text-down"}`}>{fmtPct(a.change24h)}</span>}
        </span>
        <span className="hidden justify-self-end md:block"><PctPill v={a.change24h} /></span>
        <span className="hidden justify-self-end md:block"><Spark data={a.spark} w={72} h={24} /></span>
        <span className="num fig hidden whitespace-nowrap text-right text-[13px] font-medium text-ink md:block">{fmtUsdShort(a.volume24h)}</span>
        <span className="num fig hidden whitespace-nowrap text-right text-[13px] font-medium text-ink md:block">{fmtUsdShort(a.marketCap)}</span>
        <span className="hidden min-w-0 text-[12px] md:block">
          {showDiv && a.div?.payer ? (
            <span className="flex items-center gap-2"><DivChip yieldPct={a.div.yield} />{next && <span className="truncate text-dim">next in {untilText(next.at)}{next.kind === "estimated" ? " (est.)" : ""}</span>}</span>
          ) : a.kind === "stock" ? <span className="text-faint">No dividend</span> : <span className="text-faint">{a.perpLive ? "Perp live" : "Watch only"}</span>}
        </span>
        <span className="hidden justify-self-end md:block"><Star on={w.has(a.symbol)} onClick={() => w.toggle(a.symbol)} /></span>
      </Link>
    </motion.div>
  );
}

export function AssetTable({ rows, empty = "Nothing here yet.", showDiv = true }: { rows: Asset[]; empty?: string; showDiv?: boolean }) {
  return (
    <div>
      <div className={`hidden ${MD_COLS} gap-x-4 border-b border-line px-4 py-2 text-[11px] font-medium text-faint md:grid`}>
        <span>Name</span>
        <span className="text-right">Price</span>
        <span className="text-right">24h</span>
        <span className="text-right">7d</span>
        <span className="text-right">24h volume</span>
        <span className="text-right">Market cap</span>
        <span>Dividends</span>
        <span />
      </div>
      <AnimatePresence initial={false}>
        {rows.length ? rows.map((a, i) => <AssetRow key={a.symbol} a={a} i={i} showDiv={showDiv} />) : <EmptyArt title={empty.replace(/\.$/, "")} line="Try another filter to see more markets." />}
      </AnimatePresence>
    </div>
  );
}

export const AI_NAMES = ["NVDAx", "MSFTx", "GOOGLx", "METAx", "AMZNx"];
