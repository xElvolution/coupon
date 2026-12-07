"use client";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { usSession } from "@/lib/hours";
import { untilText } from "@/lib/dividends";

export type AssetKind = "stock" | "crypto";

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function AssetChip({ kind, className = "" }: { kind: AssetKind; className?: string }) {
  return (
    <span className={`inline-flex h-4 items-center rounded-full px-1.5 font-sans text-[10px] font-medium normal-case leading-none ${kind === "stock" ? "bg-stock/10 text-stock/80" : "bg-surface-3 text-dim"} ${className}`}>
      {kind === "stock" ? "Stock" : "Crypto"}
    </span>
  );
}

export function PerpStatusChip({ status, className = "" }: { status: "live" | "soon" | "loading"; className?: string }) {
  if (status === "loading") return null;
  const live = status === "live";
  return (
    <span className={`inline-flex h-4 shrink-0 items-center rounded-full px-1.5 font-sans text-[10px] font-medium normal-case leading-none ${live ? "bg-lime/12 text-lime" : "bg-surface-3 text-dim"} ${className}`}>
      {live ? "Live" : "Soon"}
    </span>
  );
}

export function DivChip({ yieldPct, className = "" }: { yieldPct: number; className?: string }) {
  return (
    <span className={`fig inline-flex h-[17px] items-center gap-1 rounded-[5px] bg-lime/12 px-1.5 text-[10.5px] font-semibold text-lime ${className}`}>
      <CouponGlyph size={9} /> {(yieldPct * 100).toFixed(2)}%
    </span>
  );
}

/** Stoq's mark for dividend income: three Strata bands, the widest at the base */
export function CouponGlyph({ size = 12, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden>
      <rect x="5.5" y="2.5" width="5" height="3" rx="1.5" />
      <rect x="3.5" y="6.5" width="9" height="3" rx="1.5" opacity=".75" />
      <rect x="1.5" y="10.5" width="13" height="3" rx="1.5" opacity=".5" />
    </svg>
  );
}

export function HoursChip({ kind, compact = false }: { kind: AssetKind; compact?: boolean }) {
  const now = useNow(30_000);
  if (kind === "crypto")
    return <span className="inline-flex items-center gap-1 text-[10px] text-crypto"><span className="h-1.5 w-1.5 rounded-full bg-crypto live-dot" />{compact ? "24/7" : "Crypto 24/7"}</span>;
  const s = usSession(new Date(now));
  const tone = s.session === "open" ? "text-up" : s.session === "closed" ? "text-faint" : "text-warn";
  const dot = s.session === "open" ? "bg-up live-dot" : s.session === "closed" ? "bg-faint" : "bg-warn";
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap text-[10px] ${tone}`} title="NYSE / Nasdaq regular session 9:30 to 16:00 New York. xStocks keep trading on chain 24/7.">
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {compact ? (s.session === "open" ? "Open" : s.session === "closed" ? "Closed" : s.session === "pre" ? "Pre" : "After") : s.label}
      {!compact && s.nextChange && <span className="text-faint">· {s.session === "open" ? "closes" : "opens"} in {untilText(s.nextChange, now)}</span>}
    </span>
  );
}

export function Spark({ data, w = 84, h = 28, up, fill = true }: { data: number[] | undefined; w?: number; h?: number; up?: boolean; fill?: boolean }) {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data);
  const rng = max - min || 1;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * w, h - 2 - ((v - min) / rng) * (h - 4)]);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const isUp = up ?? data[data.length - 1] >= data[0];
  const c = isUp ? "var(--color-up)" : "var(--color-down)";
  const id = `sg${Math.round(data[0] * 1000)}${data.length}${isUp ? 1 : 0}`;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 overflow-visible">
      {fill && (
        <>
          <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".28" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient></defs>
          <path d={`${d} L${w} ${h} L0 ${h} Z`} fill={`url(#${id})`} />
        </>
      )}
      <path d={d} fill="none" stroke={c} strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

const WKEY = "coupon.watchlist.v1";
const DEFAULT_WATCH = ["SPYx", "NVDAx", "SOL", "MSFTx"];
export function useWatchlist() {
  const [list, setList] = useState<string[]>(DEFAULT_WATCH);
  useEffect(() => {
    try { const v = localStorage.getItem(WKEY); if (v) setList(JSON.parse(v)); } catch { /* default */ }
    const on = (e: StorageEvent) => { if (e.key === WKEY && e.newValue) setList(JSON.parse(e.newValue)); };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);
  const toggle = useCallback((s: string) => {
    setList((cur) => {
      const n = cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s];
      try { localStorage.setItem(WKEY, JSON.stringify(n)); } catch { /* ignore */ }
      return n;
    });
  }, []);
  return { list, has: (s: string) => list.includes(s), toggle };
}

export function Star({ on, onClick, size = 16 }: { on: boolean; onClick: () => void; size?: number }) {
  return (
    <motion.button whileTap={{ scale: 0.8 }} onClick={(e) => { e.stopPropagation(); e.preventDefault(); onClick(); }} aria-label={on ? "Remove from watchlist" : "Add to watchlist"} className={`grid place-items-center rounded-md p-1 ${on ? "text-lime" : "text-faint hover:text-dim"}`}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" /></svg>
    </motion.button>
  );
}

export function Seg<T extends string>({ value, onChange, items, id, size = "md" }: { value: T; onChange: (v: T) => void; items: readonly (readonly [T, React.ReactNode])[]; id: string; size?: "sm" | "md" }) {
  return (
    <div className="no-scrollbar row-c flex gap-1 overflow-x-auto">
      {items.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} className={`relative whitespace-nowrap rounded-full px-3 ${size === "sm" ? "h-8 text-[12px]" : "h-9 text-[13px]"} font-semibold transition-colors ${value === k ? "text-bg" : "text-dim hover:text-ink border border-line-2"}`}>
          {value === k && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
          <span className="relative">{l}</span>
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, id }: { value: T; onChange: (v: T) => void; items: readonly (readonly [T, React.ReactNode])[]; id: string }) {
  return (
    <div className="no-scrollbar row-c flex gap-1.5 overflow-x-auto px-3 pt-3">
      {items.map(([k, l]) => (
        <button key={k} aria-pressed={value === k} onClick={() => onChange(k)} className={`relative h-10 whitespace-nowrap rounded-full px-4 text-[14px] font-semibold transition-colors ${value === k ? "text-bg" : "bg-surface-3 text-dim hover:text-ink"}`}>
          {value === k && <motion.span layoutId={`tab-${id}`} className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
          <span className="relative">{l}</span>
        </button>
      ))}
    </div>
  );
}

/** a label that says plainly where a number came from */
export function Src({ children, tone = "faint" }: { children: React.ReactNode; tone?: "faint" | "warn" | "lime" }) {
  return <span className={`text-[9.5px] ${tone === "warn" ? "text-warn" : tone === "lime" ? "text-lime/80" : "text-faint"}`}>{children}</span>;
}

export function useSparks() {
  const [d, setD] = useState<Record<string, { closes: number[]; change7d: number | null; last: number | null; change24h: number | null; volume24h?: number | null; marketCap?: number | null }>>({});
  useEffect(() => {
    let dead = false;
    const load = () => fetch("/api/sparks").then((r) => r.json()).then((j) => { if (!dead) setD(j.sparks ?? {}); }).catch(() => {});
    load();
    // poll quickly while the server is still filling sparklines, then every 5 minutes
    let n = 0;
    const fast = setInterval(() => { if (++n > 10) clearInterval(fast); load(); }, 4_000);
    const id = setInterval(load, 300_000);
    return () => { dead = true; clearInterval(id); clearInterval(fast); };
  }, []);
  return d;
}
