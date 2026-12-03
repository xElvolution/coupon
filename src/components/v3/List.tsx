"use client";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Logo } from "@/components/perps/parts";
import { Spark, Star, useWatchlist } from "@/components/ui/kit";
import { assetHref } from "@/components/ui/links";
import type { Asset } from "@/components/ui/useUniverse";
import { pctS } from "./ui";

export const price = (n: number | null | undefined) => (n == null ? "" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n < 10 ? 4 : 2 })}`);

/** one asset: logo, name, a sparkline, price and a soft change pill */
export function AssetLine({ a, i = 0, right }: { a: Asset; i?: number; right?: "change" | "yield" }) {
  const w = useWatchlist();
  const ch = a.change24h;
  return (
    <motion.div layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: Math.min(i, 10) * 0.025, duration: 0.35 }}>
      <Link href={assetHref(a)} className="asset-row group flex items-center gap-3 rounded-2xl px-3 py-3 transition-colors hover:bg-white/[0.035]">
        <Logo symbol={a.symbol} size={40} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="text-[15px] font-semibold leading-5 tracking-[-0.015em] text-ink">{a.ticker}</span>
            {a.div?.payer && <span className="h-1.5 w-1.5 rounded-full bg-lime" title="Pays dividends" />}
          </span>
          <span className="mt-0.5 block truncate text-[13px] leading-4 text-dim">{a.name}</span>
        </span>
        <span className="hidden sm:block"><Spark data={a.spark} w={72} h={26} /></span>
        <span className="fig min-w-[88px] whitespace-nowrap text-right">
          <span className="block text-[15px] font-medium leading-5 text-ink">{price(a.price)}</span>
          {right === "yield" && a.div ? (
            <span className="text-[13px] font-medium text-up">{(a.div.yield * 100).toFixed(2)}%</span>
          ) : (
            ch != null && <span className={`text-[13px] font-medium ${ch >= 0 ? "text-up" : "text-down"}`}>{pctS(ch)}</span>
          )}
        </span>
        <span className="hidden md:block"><Star on={w.has(a.symbol)} onClick={() => w.toggle(a.symbol)} /></span>
      </Link>
    </motion.div>
  );
}

export function AssetList({ rows, empty = "Nothing here", right }: { rows: Asset[]; empty?: string; right?: "change" | "yield" }) {
  return (
    <div className="asset-card glass rounded-[24px] p-1 sm:p-2">
      <AnimatePresence initial={false} mode="popLayout">
        {rows.length ? rows.map((a, i) => <AssetLine key={a.symbol} a={a} i={i} right={right} />) : <div className="py-12 text-center text-[13px] text-faint">{empty}</div>}
      </AnimatePresence>
    </div>
  );
}
