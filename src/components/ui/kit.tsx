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

/** Stoq's mark for dividend income: a small rosette from the mesh */
export function CouponGlyph({ size = 12, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
      <path d="M15.70 8.00 L15.67 8.05 L15.58 8.10 L15.44 8.17 L15.24 8.25 L15.00 8.35 L14.71 8.48 L14.37 8.64 L14.01 8.82 L13.61 9.04 L13.20 9.30 L12.77 9.59 L12.33 9.91 L11.89 10.26 L11.46 10.64 L11.04 11.04 L10.64 11.46 L10.26 11.89 L9.91 12.33 L9.59 12.77 L9.30 13.20 L9.04 13.61 L8.82 14.01 L8.64 14.37 L8.48 14.71 L8.35 15.00 L8.25 15.24 L8.17 15.44 L8.10 15.58 L8.05 15.67 L8.00 15.70 L7.95 15.67 L7.90 15.58 L7.83 15.44 L7.75 15.24 L7.65 15.00 L7.52 14.71 L7.36 14.37 L7.18 14.01 L6.96 13.61 L6.70 13.20 L6.41 12.77 L6.09 12.33 L5.74 11.89 L5.36 11.46 L4.96 11.04 L4.54 10.64 L4.11 10.26 L3.67 9.91 L3.23 9.59 L2.80 9.30 L2.39 9.04 L1.99 8.82 L1.63 8.64 L1.29 8.48 L1.00 8.35 L0.76 8.25 L0.56 8.17 L0.42 8.10 L0.33 8.05 L0.30 8.00 L0.33 7.95 L0.42 7.90 L0.56 7.83 L0.76 7.75 L1.00 7.65 L1.29 7.52 L1.63 7.36 L1.99 7.18 L2.39 6.96 L2.80 6.70 L3.23 6.41 L3.67 6.09 L4.11 5.74 L4.54 5.36 L4.96 4.96 L5.36 4.54 L5.74 4.11 L6.09 3.67 L6.41 3.23 L6.70 2.80 L6.96 2.39 L7.18 1.99 L7.36 1.63 L7.52 1.29 L7.65 1.00 L7.75 0.76 L7.83 0.56 L7.90 0.42 L7.95 0.33 L8.00 0.30 L8.05 0.33 L8.10 0.42 L8.17 0.56 L8.25 0.76 L8.35 1.00 L8.48 1.29 L8.64 1.63 L8.82 1.99 L9.04 2.39 L9.30 2.80 L9.59 3.23 L9.91 3.67 L10.26 4.11 L10.64 4.54 L11.04 4.96 L11.46 5.36 L11.89 5.74 L12.33 6.09 L12.77 6.41 L13.20 6.70 L13.61 6.96 L14.01 7.18 L14.37 7.36 L14.71 7.52 L15.00 7.65 L15.24 7.75 L15.44 7.83 L15.58 7.90 L15.67 7.95 L15.70 8.00Z" />
      <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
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
    <div className="no-scrollbar flex gap-1 overflow-x-auto">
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
    <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 pt-3">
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
