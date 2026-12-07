"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import FlatIcon, { type FlatName } from "@/components/v3/FlatIcon";
import type { MarketSnapshot } from "@/lib/types";
import { pressSpring } from "./ui";

/** Live numbers for the Products hub, read from the same endpoints each product page uses. Nothing is estimated here. */
export type HubStats = {
  poolsTvl: number | null; pools: number | null;
  farms: number | null; farmStaked: number | null;
  vaults: number | null; vaultTvl: number | null;
  fixedApy: number | null; fixedMarkets: number | null;
  perpNav: number | null; perpMarkets: number | null;
  preipoLive: number | null; leaders: number | null;
  divMarkets: number | null; predictVolume: number | null;
};
const EMPTY: HubStats = { poolsTvl: null, pools: null, farms: null, farmStaked: null, vaults: null, vaultTvl: null, fixedApy: null, fixedMarkets: null, perpNav: null, perpMarkets: null, preipoLive: null, leaders: null, divMarkets: null, predictVolume: null };

const get = (u: string) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const sum = (xs: number[]) => xs.reduce((s, x) => s + (Number.isFinite(x) ? x : 0), 0);

export function useHubStats(): HubStats {
  const [s, setS] = useState<HubStats>(EMPTY);
  useEffect(() => {
    let on = true;
    const merge = (p: Partial<HubStats>) => { if (on) setS((o) => ({ ...o, ...p })); };
    get("/api/pools").then((d) => {
      if (!d?.pools) return;
      merge({
        poolsTvl: sum(d.pools.map((p: { tvl: number }) => p.tvl)), pools: d.pools.length,
        farms: d.farms?.length ?? null, farmStaked: d.farms ? sum(d.farms.map((f: { stakedUsd: number }) => f.stakedUsd)) : null,
        vaults: d.vaults?.length ?? null, vaultTvl: d.vaults ? sum(d.vaults.map((v: { tvl: number }) => v.tvl)) : null,
      });
    });
    get("/api/term").then((d) => {
      if (!d?.markets) return;
      const apys = d.markets.map((m: { pool?: { lnRate?: number } }) => (m.pool?.lnRate != null ? Math.exp(m.pool.lnRate) - 1 : NaN)).filter((x: number) => Number.isFinite(x) && x > 0);
      merge({ fixedMarkets: d.markets.length, fixedApy: apys.length ? Math.max(...apys) : null });
    });
    get("/api/perps").then((d) => { if (d?.pool) merge({ perpNav: Number.isFinite(d.pool.nav) ? d.pool.nav : null, perpMarkets: Array.isArray(d.markets) ? d.markets.length : null }); });
    get("/api/preipo").then((d) => { if (d?.items) merge({ preipoLive: d.items.filter((i: { status: string }) => i.status === "live").length }); });
    get("/api/copy").then((d) => { if (d?.leaders) merge({ leaders: d.leaders.length }); });
    get("/api/predict").then((d) => {
      if (!d?.markets) return;
      const div = d.markets.filter((m: { spec: { kind: string }; resolved?: boolean }) => m.spec?.kind === "dividend" && !m.resolved);
      merge({ divMarkets: div.length, predictVolume: sum(d.markets.map((m: { volume?: number }) => Number(m.volume) || 0)) });
    });
    return () => { on = false; };
  }, []);
  return s;
}

export const usdShort = (n: number | null) => {
  if (n == null || !Number.isFinite(n)) return null;
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
};

export type ArtKind = "rings" | "wave" | "donut" | "bars" | "candles" | "pie" | "shield" | "spark" | "orbit" | "link" | "split" | "blocks" | "gauge" | "dial" | "ticket" | "grid" | "check" | "bell" | "people" | "podium" | "flag" | "pulse";

/** Small hairline drawing per product, in the mesh's purple. */
export function TileArt({ kind }: { kind: ArtKind }) {
  const c = "currentColor";
  const g: Record<ArtKind, React.ReactNode> = {
    rings: <>{[22, 16, 10].map((r) => <circle key={r} cx="40" cy="40" r={r} />)}<circle cx="40" cy="40" r="3" fill={c} /></>,
    wave: <>{[30, 38, 46].map((y, i) => <path key={y} d={`M8 ${y} C20 ${y - 10 + i * 2} 30 ${y + 10 - i * 2} 40 ${y} S60 ${y - 10 + i * 2} 72 ${y}`} />)}</>,
    donut: <><circle cx="40" cy="40" r="20" strokeDasharray="88 38" /><circle cx="40" cy="40" r="20" strokeDasharray="20 106" strokeDashoffset="-92" strokeWidth="5" /></>,
    bars: <><path d="M10 48h60" />{[18, 32, 46, 60].map((x, i) => <circle key={x} cx={x} cy="48" r="5" fill={i === 3 ? c : "none"} fillOpacity=".35" />)}<path d="M18 32h42" strokeDasharray="2 4" /></>,
    candles: <>{[[16, 30, 46], [28, 22, 40], [40, 28, 50], [52, 16, 34], [64, 20, 38]].map(([x, a, b]) => <g key={x}><path d={`M${x} ${a - 6}V${b + 6}`} /><rect x={x - 4} y={a} width="8" height={b - a} rx="2" /></g>)}</>,
    pie: <><circle cx="40" cy="40" r="20" /><path d="M40 40V20A20 20 0 0 1 58 48Z" fill={c} fillOpacity=".25" /><path d="M40 40l18 8" /></>,
    shield: <><path d="M40 16l20 7v14c0 13-9 22-20 26-11-4-20-13-20-26V23z" /><path d="M24 44h32" strokeDasharray="3 3" /></>,
    spark: <><path d="M40 14v52M14 40h52M22 22l36 36M58 22L22 58" strokeOpacity=".5" /><circle cx="40" cy="40" r="7" /></>,
    orbit: <><ellipse cx="40" cy="40" rx="26" ry="11" /><ellipse cx="40" cy="40" rx="26" ry="11" transform="rotate(60 40 40)" /><circle cx="40" cy="40" r="4" fill={c} /></>,
    link: <><rect x="12" y="32" width="30" height="16" rx="8" /><rect x="38" y="32" width="30" height="16" rx="8" /></>,
    split: <><path d="M12 40h22M34 40l18-14h16M34 40l18 14h16" /><circle cx="12" cy="40" r="3" fill={c} /></>,
    blocks: <>{[[16, 42], [34, 42], [52, 42], [25, 26], [43, 26]].map(([x, y]) => <rect key={`${x}${y}`} x={x} y={y} width="14" height="14" rx="3" />)}</>,
    gauge: <><path d="M16 52a24 24 0 0 1 48 0" /><path d="M40 52l12-16" strokeWidth="2.2" /><path d="M52 52h12" strokeDasharray="2 3" /></>,
    dial: <><circle cx="40" cy="40" r="22" /><path d="M40 40V22" strokeWidth="2.2" /><path d="M40 40l14 8" /><circle cx="40" cy="40" r="2.5" fill={c} /></>,
    ticket: <>{[24, 34, 44, 54].map((y) => <path key={y} d={`M18 ${y}h${y === 24 ? 44 : 30}`} />)}<circle cx="60" cy="50" r="5" /></>,
    grid: <>{[20, 34, 48].map((y) => [20, 34, 48].map((x) => <rect key={`${x}${y}`} x={x} y={y} width="10" height="10" rx="2" fillOpacity={x === 34 && y === 34 ? 0.3 : 0} fill={c} />))}</>,
    check: <><rect x="16" y="18" width="48" height="44" rx="8" /><path d="M28 40l8 8 16-16" strokeWidth="2.2" /></>,
    bell: <><path d="M26 50V36a14 14 0 0 1 28 0v14l4 4H22z" /><path d="M36 60a4 4 0 0 0 8 0" /><path d="M60 22a14 14 0 0 1 4 10M20 22a14 14 0 0 0-4 10" strokeOpacity=".6" /></>,
    people: <><circle cx="30" cy="32" r="7" /><circle cx="50" cy="32" r="7" /><path d="M16 58c2-9 8-13 14-13s12 4 14 13M36 58c2-9 8-13 14-13s12 4 14 13" /></>,
    podium: <><rect x="14" y="40" width="16" height="22" rx="2" /><rect x="32" y="28" width="16" height="34" rx="2" /><rect x="50" y="46" width="16" height="16" rx="2" /></>,
    flag: <><path d="M24 64V16" /><path d="M24 18h30l-6 9 6 9H24" /></>,
    pulse: <><path d="M8 42h16l6-14 10 26 8-18 5 6h19" strokeWidth="1.8" /></>,
  };
  return (
    <svg viewBox="0 0 80 80" width="72" height="72" fill="none" stroke={c} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="tile-art">
      {g[kind]}
    </svg>
  );
}

export type HubItem = { href: string; title: string; icon: FlatName; line: string; art: ArtKind; stat: (s: HubStats, m: MarketSnapshot[]) => { v: string | null; k: string } };

/** Lays a group out three across on desktop; a short last row stretches so it never looks broken. */
export function spanFor(i: number, n: number) {
  const sm = n % 2 === 1 && i === n - 1 ? "sm:col-span-2 " : "";
  const rem = n % 3;
  if (rem === 2 && i >= n - 2) return `${sm}lg:col-span-3`;
  if (rem === 1 && i === n - 1) return `${sm}lg:col-span-6`;
  return `${sm}lg:col-span-2`;
}

export function ProductTile({ it, s, m, t, i, n, delay }: { it: HubItem; s: HubStats; m: MarketSnapshot[]; t: (k: string) => string; i: number; n: number; delay: number }) {
  const st = it.stat(s, m);
  return (
    <motion.div className={spanFor(i, n)} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
      <Link href={it.href} className="group block h-full">
        <motion.div whileTap={{ scale: 0.98 }} transition={pressSpring} className="product-tile relative flex h-full flex-col sm:min-h-[132px] overflow-hidden rounded-[24px] bg-surface p-4 transition-colors group-hover:bg-surface-2 md:p-5">
          <span className="tile-art-wrap pointer-events-none absolute -bottom-2 -right-2 origin-bottom-right scale-[0.72] transition-transform sm:scale-100 duration-500 group-hover:scale-[1.06]"><TileArt kind={it.art} /></span>
          <div className="relative flex items-start gap-3">
            <span className="product-chip grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-[#110a26] text-white"><FlatIcon name={it.icon} size={19} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold leading-5 tracking-[-0.015em] text-ink">{t(it.title)}</span>
              <span className="mt-0.5 block text-[13px] leading-[18px] text-dim">{t(it.line)}</span>
            </span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-faint transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden><path d="M7 17 17 7M8 7h9v9" /></svg>
          </div>
          <div className="relative mt-auto flex items-baseline gap-2 pt-3 sm:pt-4">
            <span className={`num text-[20px] font-semibold leading-none tracking-[-0.02em] ${st.v ? "text-ink" : "text-faint"}`}>{st.v ?? "\u2013"}</span>
            <span className="text-[12px] text-dim">{t(st.k)}</span>
          </div>
        </motion.div>
      </Link>
    </motion.div>
  );
}
