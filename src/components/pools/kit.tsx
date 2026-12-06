"use client";
// Shared pieces for Pools, Farms and Earn: data hooks (server stats + the wallet's onchain state),
// formatting, a dialog sheet and the dense row / stat atoms.
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { useConnection } from "@/lib/wallet";
import { useVault } from "@/components/useVault";
import { TokenDot } from "@/components/app/ui";
import { MARKETS } from "@/lib/markets";
import { poolDefs, type PoolDef, type Reserves } from "@/lib/pools/core";
import { FarmClient } from "@/lib/farm/sdk";
import { FARM_DEPLOYMENT } from "@/lib/farm/deployment";
import type { PoolsData, PoolStat, FarmStat, VaultStat, Activity } from "@/lib/pools/server";
import type { MarketSnapshot } from "@/lib/types";
import { solscanTxUrl } from "@/lib/network";

export type { PoolsData, PoolStat, FarmStat, VaultStat, Activity };

// ---------- formatting ----------
export const DASH = "–";
export const usd = (n: number | null | undefined, d?: number) => {
  if (n == null || !isFinite(n)) return DASH;
  const a = Math.abs(n);
  // $0.00 and amounts >= $0.01 use 2 decimals, except whole-dollar totals (d === 0)
  // and sub-dollar prices that the caller quotes to 4 decimals. Sub-cent non-zero
  // amounts keep extra decimals so $0.0015 does not become $0.00.
  let dd: number;
  if (a === 0) dd = 2;
  else if (a < 0.01) dd = Math.max(d ?? 4, 4);
  else if (a >= 1e6) dd = 2;
  else if (d === 0 && a >= 1) dd = 0;
  else if (a >= 1) dd = 2;
  else dd = d ?? 2;
  if (a >= 1e6) return `${n < 0 ? "-" : ""}$${(a / 1e6).toFixed(2)}M`;
  return `${n < 0 ? "-" : ""}$${a.toLocaleString("en-US", { minimumFractionDigits: dd, maximumFractionDigits: dd })}`;
};
export const amt = (n: number | null | undefined, d = 4) => {
  if (n == null || !isFinite(n)) return DASH;
  if (n === 0) return "0";
  let s = n.toLocaleString("en-US", { maximumFractionDigits: d });
  if (Number(s.replace(/,/g, "")) !== 0) return s;
  let dd = Math.max(d, 1);
  while (dd < 8 && Number(n.toFixed(dd)) === 0) dd++;
  if (Number(n.toFixed(Math.min(dd, 8))) === 0) return n < 0 ? ">-0.00000001" : "<0.00000001";
  return n.toLocaleString("en-US", { maximumFractionDigits: dd });
};
export const spAmt = (n: number | null | undefined, d = 4) => {
  if (n == null || !isFinite(n)) return DASH;
  const s = n.toFixed(d);
  return s.endsWith("00") && d >= 2 ? n.toFixed(2) : s;
};
/** Share-price path for a harvest row: enough decimals to show the move, or a clear unchanged label. */
export function harvestLabel(before: number, after: number) {
  if (!(Math.abs(after - before) > 1e-12)) return "Harvest, share price unchanged";
  if (before.toFixed(2) !== after.toFixed(2)) return `Harvest ${spAmt(before, 2)} → ${spAmt(after, 2)}`;
  let d = 4;
  while (d < 6 && before.toFixed(d) === after.toFixed(d)) d++;
  if (before.toFixed(d) === after.toFixed(d)) return "Harvest, share price unchanged";
  return `Harvest ${before.toFixed(d)} → ${after.toFixed(d)}`;
};
export const pct = (n: number | null | undefined, d = 2) => (n == null || !isFinite(n) ? DASH : `${(n * 100).toFixed(d)}%`);
export const ago = (ts: number) => {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
};
export const short = (s: string, a = 4, b = 4) => (s.length > a + b + 1 ? `${s.slice(0, a)}…${s.slice(-b)}` : s);
export const txUrl = solscanTxUrl;
export const raw = (n: number, dec: number) => BigInt(Math.floor(n * 10 ** dec + 1e-9));

// ---------- data ----------
let shared: { at: number; data: PoolsData } | null = null;
let inflight: Promise<PoolsData | null> | null = null;
async function fetchPools(force = false): Promise<PoolsData | null> {
  if (!force && shared && Date.now() - shared.at < 30_000) return shared.data;
  inflight ??= fetch("/api/pools").then((r) => (r.ok ? r.json() : null)).then((d: PoolsData | null) => { if (d?.pools) shared = { at: Date.now(), data: d }; return d ?? shared?.data ?? null; }).catch(() => shared?.data ?? null).finally(() => { inflight = null; });
  return inflight;
}

export type UserPool = Awaited<ReturnType<FarmClient["readAll"]>>[string];

/** server stats + live reserves (from useVault) + the connected wallet's LP, stake and vault shares */
export function usePools() {
  const v = useVault();
  const { connection } = useConnection();
  const defs = useMemo(() => (v.vault ? poolDefs(v.vault) : []), [v.vault]);
  const fc = useMemo(() => (v.vault && FARM_DEPLOYMENT ? new FarmClient(v.vault, FARM_DEPLOYMENT) : null), [v.vault]);
  const [data, setData] = useState<PoolsData | null>(shared?.data ?? null);
  const [user, setUser] = useState<Record<string, UserPool> | null>(null);
  const reload = useCallback(async (force = false) => {
    const d = await fetchPools(force);
    if (d) setData(d);
    if (fc) try { setUser(await fc.readAll(connection, defs, v.owner)); } catch { /* keep last */ }
  }, [fc, connection, defs, v.owner]);
  useEffect(() => { reload(); const t = setInterval(() => reload(), 30_000); return () => clearInterval(t); }, [reload]);
  // live reserves from the vault provider's market reads (fresher than the server cache)
  const reserves = useCallback((p: PoolDef): Reserves | null => {
    const m = v.markets[p.symbol];
    const s = data?.pools.find((x) => x.id === p.id);
    const supply = s ? BigInt(s.reserves.supply) : 0n;
    if (m && m.exists) {
      const r = p.side === "d" ? { token: m.reserveD, usdc: m.reserveUsdc } : { token: m.reserveP, usdc: m.reservePUsdc };
      if (r.token > 0n) return { ...r, supply: p.side === "d" && m.lpSupply > 0n ? m.lpSupply : supply };
    }
    return s ? { token: BigInt(s.reserves.token), usdc: BigInt(s.reserves.usdc), supply } : null;
  }, [v.markets, data]);
  return { v, defs, fc, data, user, reserves, reload, stat: (id: string) => data?.pools.find((p) => p.id === id), farm: (id: string) => data?.farms.find((p) => p.id === id), vaultStat: (id: string) => data?.vaults.find((p) => p.id === id) };
}

export function usePoolActivity(id: string) {
  const [d, setD] = useState<Activity[] | null>(null);
  useEffect(() => {
    let on = true;
    const load = () => fetch(`/api/pools?pool=${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : null)).then((x) => { if (on) setD(Array.isArray(x) ? x : []); }).catch(() => { if (on) setD([]); });
    load();
    const t = setInterval(load, 60_000);
    return () => { on = false; clearInterval(t); };
  }, [id]);
  return d;
}

export function useOwnerLiquidity(owner: string | null) {
  const [d, setD] = useState<Record<string, { adds: Activity[]; removes: Activity[] }> | null>(null);
  useEffect(() => {
    if (!owner) return setD(null);
    let on = true;
    fetch(`/api/pools?owner=${owner}`).then((r) => (r.ok ? r.json() : null)).then((x) => on && setD(x)).catch(() => {});
    return () => { on = false; };
  }, [owner]);
  return d;
}

/** fees earned by an LP position: growth of sqrt(k) per LP since the deposits (fees are the only thing that grows it) */
export function feesEarned(p: { adds: Activity[] } | undefined, lpBal: number, r: Reserves | null) {
  if (!p || !p.adds.length || !r || lpBal <= 0 || r.supply === 0n) return null;
  const now = Math.sqrt((Number(r.token) / 1e8) * (Number(r.usdc) / 1e6)) / (Number(r.supply) / 1e8);
  let w = 0, g = 0;
  for (const a of p.adds) if (a.lp && a.token > 0 && a.usdc > 0) { const gi = Math.sqrt(a.token * a.usdc) / a.lp; g += gi * a.lp; w += a.lp; }
  if (!w) return null;
  const dep = g / w;
  if (!(now > dep)) return 0;
  const value = (2 * Number(r.usdc) / 1e6) * (lpBal / (Number(r.supply) / 1e8));
  return value * (1 - dep / now);
}

export const marketOf = (p: { symbol: string; under: string }) => MARKETS.find((m) => m.x === p.symbol) ?? { x: p.symbol, under: p.under, hue: "#333333" };

// ---------- atoms ----------
export function PairLogo({ p, size = 34 }: { p: PoolDef; size?: number }) {
  return (
    <span className="relative inline-flex shrink-0 items-center" style={{ width: size * 1.55, height: size }}>
      <TokenDot m={marketOf(p)} size={size} badge={p.side} />
      <span className="absolute right-0 top-0 inline-grid place-items-center rounded-full border-2 border-bg bg-[#2775CA] text-[10px] font-bold text-white" style={{ width: size * 0.62, height: size * 0.62 }} aria-hidden>$</span>
    </span>
  );
}

/** Base ticker stays whole; the quote asset is secondary and never ellipsized. */
export function PairName({ p, suffix, className }: { p: PoolDef; suffix?: string; className?: string }) {
  return (
    <span className={`inline-flex items-baseline gap-1 ${className ?? ""}`}>
      <span className="whitespace-nowrap font-semibold text-ink">{p.under}{p.side === "d" ? "-D" : "-P"}</span>
      <span className="whitespace-nowrap text-[11px] font-medium text-dim">/ USDC{suffix ?? ""}</span>
    </span>
  );
}

export const feeAprCls = (apr: number | null | undefined) => (apr ? "text-up" : "text-faint");
export const feeAprLabel = (apr: number | null | undefined) => (apr ? pct(apr) : "0.00%");

export function Stat({ k, v, sub, tone }: { k: string; v: React.ReactNode; sub?: React.ReactNode; tone?: "up" | "down" }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[11px] text-faint">{k}</div>
      <div className={`fig mt-0.5 truncate text-[15px] font-semibold leading-5 ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{v}</div>
      {sub && <div className="truncate text-[11px] text-dim">{sub}</div>}
    </div>
  );
}

export function KV({ k, v, accent }: { k: React.ReactNode; v: React.ReactNode; accent?: boolean }) {
  return <div className="flex items-center justify-between gap-3 py-2 text-[13px]"><span className="text-dim">{k}</span><span className={`fig text-right ${accent ? "font-semibold text-ink" : "text-ink"}`}>{v}</span></div>;
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button aria-pressed={on} onClick={onClick} className={`h-8 shrink-0 whitespace-nowrap rounded-full px-3 text-[12.5px] font-semibold transition-colors ${on ? "bg-ink text-bg" : "bg-surface-2 text-dim hover:text-ink"}`}>{children}</button>;
}

/** Pools | Farms | Earn switcher at the top of each list */
export function EarnNav() {
  const path = usePathname() ?? "";
  const items: [string, string][] = [["/app/pools", "Pools"], ["/app/farms", "Farms"], ["/app/earn", "Vaults"], ["/app/coupons", "Fixed yield"]];
  return (
    <nav className="no-scrollbar flex gap-5 overflow-x-auto border-b border-line px-3" aria-label="Earn sections">
      {items.map(([h, l]) => {
        const on = path === h || path.startsWith(`${h}/`);
        return <Link key={h} href={h} className={`relative flex h-11 items-center whitespace-nowrap text-[15px] font-semibold ${on ? "text-ink" : "text-dim hover:text-ink"}`}>{l}{on && <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-ink" />}</Link>;
      })}
    </nav>
  );
}

/** Bottom sheet dialog with Escape, a Close button and a drag handle */
export function PSheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.body), []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!el) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[120] flex items-end justify-center bg-black/55 backdrop-blur-[6px] md:items-center md:p-6" onClick={onClose}>
          <motion.div
            role="dialog" aria-modal="true" aria-label={title} data-sheet
            initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
            className="sheet-opaque coupon-sheet relative flex max-h-[88svh] w-full flex-col overflow-hidden rounded-t-[22px] pt-2 md:max-w-[440px] md:rounded-[24px]"
          >
            <div className="shrink-0 px-4">
              <div className="sheet-grip mx-auto mb-1 h-[4px] w-10 rounded-full bg-white/30 md:hidden" />
              <div className="flex h-11 items-center justify-between">
                <span className="text-[16px] font-semibold text-ink">{title}</span>
                <button onClick={onClose} aria-label="Close" className="-mr-2 grid h-11 w-11 place-items-center rounded-full text-dim hover:text-ink">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            </div>
            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-[max(20px,env(safe-area-inset-bottom))]">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    el,
  );
}


/** Live reference price for a share token: Jupiter xPrice when that is the feed, otherwise Pyth. */
export function oraclePrice(m: MarketSnapshot | undefined | null): number | null {
  if (!m) return null;
  const pyth = m.pythX ?? m.equity;
  const live = m.xPrice;
  if (m.priceSource === "pyth" || m.priceSource === "pyth-onchain") return pyth ?? live ?? null;
  return live ?? pyth ?? null;
}

/** Muted unless the pool mid is more than 2% from the oracle. Divergence uses a warning tone either way; it is not a gain or a loss. */
export function VsOracle({ price, oracle, className }: { price: number | null | undefined; oracle: number | null | undefined; className?: string }) {
  if (price == null || oracle == null || !(oracle > 0)) return null;
  const d = (price - oracle) / oracle;
  const label = `${d > 0 ? "+" : ""}${(d * 100).toFixed(1)}%`;
  const hot = Math.abs(d) > 0.02;
  const tone = hot ? "text-warn" : "text-faint";
  return <div className={`text-[11.5px] leading-4 ${tone} ${className ?? ""}`}>vs oracle {label}</div>;
}

export type SheetVariant = "sheet" | "panel";

/** Bottom sheet on mobile; inline form body for the desktop action column. */
export function SheetOrPanel({ variant = "sheet", open, onClose, title, children }: { variant?: SheetVariant; open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  if (variant === "panel") return <div>{children}</div>;
  return <PSheet open={open} onClose={onClose} title={title}>{children}</PSheet>;
}

export function PanelTabs({ items, value, onChange }: { items: readonly (readonly [string, string])[]; value: string; onChange: (v: string) => void }) {
  const cols = items.length === 3 ? "grid-cols-3" : "grid-cols-2";
  return (
    <div role="tablist" className={`grid ${cols} gap-1 rounded-[12px] bg-surface-3 p-1`}>
      {items.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)} className={`h-9 rounded-[10px] px-2 text-[13px] font-semibold ${value === k ? "bg-ink text-bg" : "text-dim hover:text-ink"}`}>{l}</button>
      ))}
    </div>
  );
}

/** Sticky right-hand action column on md+. Hidden on the approved mobile layout. */
export function ActionPanel({ children }: { children: React.ReactNode }) {
  return (
    <aside className="hidden md:sticky md:top-20 md:block md:self-start">
      <div className="space-y-3 rounded-[16px] border border-line bg-surface-2/40 p-3">{children}</div>
    </aside>
  );
}

export function AmountInput({ label, value, onChange, unit, balance, onMax, logo }: { label: string; value: string; onChange: (s: string) => void; unit: string; balance?: number | null; onMax?: () => void; logo?: React.ReactNode }) {
  return (
    <div className="rounded-[14px] bg-surface-2 px-3 py-2.5">
      <div className="flex items-center justify-between text-[11.5px] text-faint">
        <span>{label}</span>
        {balance != null && <span>Balance <span className="fig text-dim">{amt(balance)}</span>{onMax && <button onClick={onMax} className="ml-1.5 font-semibold text-lime">Max</button>}</span>}
      </div>
      <div className="mt-1 flex items-center gap-2">
        <input inputMode="decimal" aria-label={`${label} amount`} placeholder="0" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} className="fig min-w-0 flex-1 bg-transparent text-[22px] font-semibold text-ink outline-none placeholder:text-faint" />
        <span className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold text-ink">{logo}{unit}</span>
      </div>
    </div>
  );
}

/** honest empty / no history note */
export function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[12px] bg-surface-2 px-3 py-2.5 text-[12px] leading-relaxed text-dim">{children}</p>;
}

export function ActivityRow({ a, unit }: { a: Activity; unit: string }) {
  const label: Record<string, string> = { buy: "Buy", sell: "Sell", add: "Add", remove: "Remove", init: "Seed", sweep: "Sweep", harvest: "Harvest" };
  const tone = a.kind === "buy" || a.kind === "add" ? "text-up" : a.kind === "sell" || a.kind === "remove" ? "text-down" : "text-ink";
  return (
    <a href={txUrl(a.sig)} target="_blank" rel="noreferrer" className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-2 border-b border-line py-2 text-[12.5px] last:border-0 hover:bg-surface-2/60">
      <span className={`font-semibold ${tone}`}>{label[a.kind] ?? a.kind}</span>
      <span className="fig truncate text-ink">{amt(a.token)} {unit} · {usd(a.usdc)}</span>
      <span className="text-right text-[11.5px] text-faint">{a.ts ? ago(a.ts) : ""} ↗</span>
    </a>
  );
}
