"use client";
import { chgTone, signedPct } from "@/lib/pct";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Logo } from "@/components/perps/parts";
import { AssetChip, Spark, Star, useWatchlist } from "./kit";
import { assetHref } from "./links";
import { EmptyArt } from "./EmptyArt";
import type { ReactNode } from "react";
import type { Asset } from "./useUniverse";

export const fmtPrice = (n: number | null) => {
  if (n == null) return "";
  if (n > 0 && n < 0.01) return `$${n.toLocaleString("en-US", { minimumSignificantDigits: 3, maximumSignificantDigits: 3, maximumFractionDigits: 10 })}`;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n < 10 ? 4 : 2 })}`;
};
export const fmtPct = (n: number | null) => signedPct(n);

export function PctPill({ v, solid = false }: { v: number | null; solid?: boolean }) {
  if (v == null) return null;
  const tone = chgTone(v);
  return (
    <span className={`num fig inline-flex min-w-[62px] justify-center rounded-full px-2 py-[3px] text-[12px] font-semibold ${solid ? (tone === "text-up" ? "bg-up on-up" : tone === "text-down" ? "pm-no" : "bg-surface-3 text-dim") : tone === "text-up" ? "bg-up/12 text-up" : tone === "text-down" ? "bg-down/12 text-down" : "bg-surface-3 text-dim"}`}>{fmtPct(v)}</span>
  );
}

// Desktop only: mobile stays name | price+24h. Tracks span the full table width.
export const MD_COLS = "md:grid-cols-[256px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_40px]";
export const MD_COLS_7 = "md:grid-cols-[256px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_40px]";
export const MD_COLS_6 = "md:grid-cols-[256px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_40px]";

export const fmtUsdShort = (n: number | null | undefined) => {
  if (n == null || !isFinite(n)) return "";
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
};

export function SparkCell({ data, change7d }: { data: number[] | undefined; change7d: number | null }) {
  return (
    <span className="hidden flex-col items-center justify-center gap-1 justify-self-center md:flex">
      <Spark data={data} w={72} h={24} up={change7d == null ? undefined : change7d >= 0} />
      {change7d != null && <span className={`num fig text-[10.5px] leading-[14px] ${chgTone(change7d)}`}>{fmtPct(change7d)}</span>}
    </span>
  );
}

export function AssetRow({ a, i = 0, showDiv = true }: { a: Asset; i?: number; showDiv?: boolean }) {
  const w = useWatchlist();
  return (
    <motion.div layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: Math.min(i, 12) * 0.02 }}>
      <Link href={assetHref(a)} className={`group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-3 py-3 last:border-0 hover:bg-surface-2/60 ${MD_COLS} md:gap-x-3 md:px-4`}>
        <span className="flex min-w-0 items-center gap-3">
          <Logo symbol={a.symbol} size={40} />
          <span className="min-w-0">
            <span className="flex min-w-0 items-center gap-1.5"><span className="truncate text-[15px] font-semibold leading-5 tracking-[-0.015em] text-ink">{a.ticker}</span><AssetChip kind={a.kind} />{a.perpLive && <span className="inline-flex h-4 shrink-0 items-center rounded-full px-1.5 font-sans text-[10px] font-medium normal-case leading-none bg-surface-3 text-dim">Perp</span>}</span>
            <span className="block mt-0.5 truncate text-[13px] leading-4 text-dim">{a.name}</span>
          </span>
        </span>
        <span className="fig hidden whitespace-nowrap text-right text-[14px] font-medium text-ink md:block">{fmtPrice(a.price)}</span>
        <span className="fig whitespace-nowrap text-right md:hidden">
          <span className="block text-[15px] font-medium leading-5 text-ink">{fmtPrice(a.price)}</span>
          {a.change24h != null && <span className={`block text-[12px] leading-4 ${chgTone(a.change24h)}`}>{fmtPct(a.change24h)}</span>}
        </span>
        <span className="hidden justify-self-center md:block"><PctPill v={a.change24h} /></span>
        <SparkCell data={a.spark} change7d={a.change7d} />
        <span className="num fig hidden whitespace-nowrap text-right text-[13px] font-medium text-ink md:block">{fmtUsdShort(a.volume24h)}</span>
        <span className="num fig hidden whitespace-nowrap text-right text-[13px] font-medium text-ink md:block">{fmtUsdShort(a.marketCap)}</span>
        <span className="hidden min-w-0 text-right text-[12px] md:block">
          {a.div?.payer ? (
            <span className="fig font-medium text-ink">{(a.div.yield * 100).toFixed(2)}% / yr</span>
          ) : (
            <span className="text-faint">None</span>
          )}
        </span>
        <span className="hidden justify-self-end md:block"><Star on={w.has(a.symbol)} onClick={() => w.toggle(a.symbol)} /></span>
      </Link>
    </motion.div>
  );
}

export function AssetTable({ rows, empty = "Nothing here yet.", showDiv = true, info }: { rows: Asset[]; empty?: string; showDiv?: boolean; info?: ReactNode }) {
  return (
    <div>
      <div className={`hidden ${MD_COLS} gap-x-3 border-b border-line px-4 py-2 text-[11px] font-medium text-faint md:grid`}>
        <span>Name</span>
        <span className="text-right">Price</span>
        <span className="text-center">24h</span>
        <span className="text-center">7d</span>
        <span className="text-right">24h volume</span>
        <span className="text-right">Market cap</span>
        <span className="text-right"><span className="relative inline-block">Dividends<span className="absolute right-full top-1/2 mr-0.5 -translate-y-1/2">{info}</span></span></span>
        <span />
      </div>
      <AnimatePresence initial={false}>
        {rows.length ? rows.map((a, i) => <AssetRow key={a.symbol} a={a} i={i} showDiv={showDiv} />) : <EmptyArt title={empty.replace(/\.$/, "")} line="Try another filter to see more markets." />}
      </AnimatePresence>
    </div>
  );
}

export const AI_NAMES = ["NVDAx", "MSFTx", "GOOGLx", "METAx", "AMZNx"];
