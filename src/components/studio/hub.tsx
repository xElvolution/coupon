"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { type FlatName } from "@/components/v3/FlatIcon";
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

/** Small hairline drawing per product, in the mesh's purple. Parts are tagged so each can idle and lift on hover. */
export function TileArt({ kind }: { kind: ArtKind }) {
  const c = "currentColor";
  const g: Record<ArtKind, React.ReactNode> = {
    rings: <>{[22, 16, 10].map((r, i) => <circle key={r} className={`ta-ring ta-d${i}`} cx="40" cy="40" r={r} />)}<circle cx="40" cy="40" r="3" fill={c} className="ta-core" /></>,
    wave: <>{[30, 38, 46].map((y, i) => <path key={y} className={`ta-wave ta-d${i}`} d={`M8 ${y} C20 ${y - 10 + i * 2} 30 ${y + 10 - i * 2} 40 ${y} S60 ${y - 10 + i * 2} 72 ${y}`} />)}</>,
    donut: <><circle className="ta-donut" cx="40" cy="40" r="20" strokeDasharray="88 38" /><circle className="ta-donut ta-donut-b" cx="40" cy="40" r="20" strokeDasharray="20 106" strokeDashoffset="-92" strokeWidth="5" /></>,
    bars: <><path d="M10 48h60" />{[18, 32, 46, 60].map((x, i) => <circle key={x} className={`ta-dot ta-d${i}`} cx={x} cy="48" r="5" fill={i === 3 ? c : "none"} fillOpacity=".35" />)}<path d="M18 32h42" strokeDasharray="2 4" /></>,
    candles: <>{[[16, 30, 46], [28, 22, 40], [40, 28, 50], [52, 16, 34], [64, 20, 38]].map(([x, a, b], i) => <g key={x} className={`ta-candle ta-d${i}`}><path d={`M${x} ${a - 6}V${b + 6}`} /><rect x={x - 4} y={a} width="8" height={b - a} rx="2" /></g>)}</>,
    pie: <><circle cx="40" cy="40" r="20" /><g className="ta-pie"><path d="M40 40V20A20 20 0 0 1 58 48Z" fill={c} fillOpacity=".25" /><path d="M40 40l18 8" /></g></>,
    shield: <><path className="ta-shield" d="M40 16l20 7v14c0 13-9 22-20 26-11-4-20-13-20-26V23z" /><path d="M24 44h32" strokeDasharray="3 3" /></>,
    spark: <><g className="ta-rays"><path d="M40 14v52M14 40h52M22 22l36 36M58 22L22 58" strokeOpacity=".5" /></g><circle className="ta-core" cx="40" cy="40" r="7" /></>,
    orbit: <><g className="ta-orbit"><ellipse cx="40" cy="40" rx="26" ry="11" /><ellipse cx="40" cy="40" rx="26" ry="11" transform="rotate(60 40 40)" /></g><circle cx="40" cy="40" r="4" fill={c} /></>,
    link: <><rect className="ta-link ta-link-a" x="12" y="32" width="30" height="16" rx="8" /><rect className="ta-link ta-link-b" x="38" y="32" width="30" height="16" rx="8" /></>,
    split: <><path d="M12 40h22" /><g className="ta-fork-up"><path d="M34 40l18-14h16" /></g><g className="ta-fork-dn"><path d="M34 40l18 14h16" /></g><circle className="ta-core" cx="12" cy="40" r="3" fill={c} /></>,
    blocks: <>{[[16, 42], [34, 42], [52, 42], [25, 26], [43, 26]].map(([x, y], i) => <rect key={`${x}${y}`} className={`ta-block ta-d${i}`} x={x} y={y} width="14" height="14" rx="3" />)}</>,
    gauge: <><path d="M16 52a24 24 0 0 1 48 0" /><path className="ta-needle" d="M40 52l12-16" strokeWidth="2.2" /><path d="M52 52h12" strokeDasharray="2 3" /></>,
    dial: <><circle cx="40" cy="40" r="22" /><path className="ta-hand-min" d="M40 40V22" strokeWidth="2.2" /><path className="ta-hand-hr" d="M40 40l14 8" /><circle cx="40" cy="40" r="2.5" fill={c} /></>,
    ticket: <>{[24, 34, 44, 54].map((y, i) => <path key={y} className={`ta-line ta-d${i}`} d={`M18 ${y}h${y === 24 ? 44 : 30}`} />)}<circle className="ta-dot ta-d3" cx="60" cy="50" r="5" /></>,
    grid: <>{[20, 34, 48].map((y, yi) => [20, 34, 48].map((x, xi) => <rect key={`${x}${y}`} className={`ta-cell ta-d${(yi * 3 + xi) % 5}`} x={x} y={y} width="10" height="10" rx="2" fillOpacity={x === 34 && y === 34 ? 0.3 : 0} fill={c} />))}</>,
    check: <><rect x="16" y="18" width="48" height="44" rx="8" /><path className="ta-check" d="M28 40l8 8 16-16" strokeWidth="2.2" /></>,
    bell: <><g className="ta-bell"><path d="M26 50V36a14 14 0 0 1 28 0v14l4 4H22z" /><path d="M36 60a4 4 0 0 0 8 0" /></g><path d="M60 22a14 14 0 0 1 4 10M20 22a14 14 0 0 0-4 10" strokeOpacity=".6" /></>,
    people: <><g className="ta-person ta-d0"><circle cx="30" cy="32" r="7" /><path d="M16 58c2-9 8-13 14-13s12 4 14 13" /></g><g className="ta-person ta-d2"><circle cx="50" cy="32" r="7" /><path d="M36 58c2-9 8-13 14-13s12 4 14 13" /></g></>,
    podium: <><rect className="ta-podium ta-d1" x="14" y="40" width="16" height="22" rx="2" /><rect className="ta-podium ta-d0" x="32" y="28" width="16" height="34" rx="2" /><rect className="ta-podium ta-d2" x="50" y="46" width="16" height="16" rx="2" /></>,
    flag: <><path d="M24 64V16" /><path className="ta-flag" d="M24 18h30l-6 9 6 9H24" /></>,
    pulse: <><path className="ta-pulse" d="M8 42h16l6-14 10 26 8-18 5 6h19" strokeWidth="1.8" /></>,
  };
  return (
    <svg viewBox="0 0 80 80" width="72" height="72" fill="none" stroke={c} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`tile-art tile-art-${kind}`}>
      {g[kind]}
    </svg>
  );
}

const ICO: Record<FlatName, React.ReactNode> = {
  deposit: <><path d="M12 3.5v10M7.5 9.5 12 14l4.5-4.5" className="ti-arrow" /><path d="M4 14.5v3A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5v-3" /><path d="M4 14.5h16v3a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z" fill="currentColor" fillOpacity={0.16} stroke="none" /></>,
  convert: <path d="M4.5 10a7.5 7.5 0 0 1 13.2-3.6L19.5 8.5M19.5 4v4.5H15M19.5 14a7.5 7.5 0 0 1-13.2 3.6L4.5 15.5M4.5 20v-4.5H9" className="ti-spin" />,
  split: <><path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 9V6A1.5 1.5 0 0 1 5 4.5z" className="ti-split-a" /><g className="ti-split-b"><path d="M5 14h14a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-3A1.5 1.5 0 0 1 5 14z" fill="currentColor" fillOpacity={0.16} stroke="none" /><path d="M5 14h14a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-3A1.5 1.5 0 0 1 5 14z" /></g></>,
  perps: <><rect className="ti-bar" x="5.5" y="8" width="3" height="7" fill="currentColor" fillOpacity={0.16} stroke="currentColor" /><path d="M7 4.5v15M3 20.5h18" /><path className="ti-trend" d="M12 13.5l3-3 2 2 4-4.5" /></>,
  more: <>{[[4.5, 4.5, "ti-d0"], [13.5, 4.5, "ti-d1"], [4.5, 13.5, "ti-d2"], [13.5, 13.5, "ti-d3"]].map(([x, y, d], i) => <rect key={i} className={`ti-cell ${d}`} x={x} y={y} width="6" height="6" fill={i === 1 ? "currentColor" : "none"} fillOpacity={i === 1 ? 0.16 : 0} />)}</>,
  calendar: <><path d="M4 6.5a1.5 1.5 0 0 1 1.5-1.5h13A1.5 1.5 0 0 1 20 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z" /><path d="M4 10h16M8.5 3v4M15.5 3v4" /><path className="ti-mark" d="M8 14h3" /></>,
  predict: <><circle cx="12" cy="12" r="8.5" /><circle className="ti-target" cx="12" cy="12" r="4" fill="currentColor" fillOpacity={0.16} /><circle cx="12" cy="12" r="4" /><circle cx="12.01" cy="12" r="0.6" fill="currentColor" stroke="none" /></>,
  gift: <><g className="ti-lid"><path d="M4 9.5h16v3H4z" fill="currentColor" fillOpacity={0.16} stroke="none" /><path d="M4 9.5h16v3H4zM12 9.5S10.5 4 8 5.2 9 9.5 12 9.5zM12 9.5s1.5-5.5 4-4.3-1 4.3-4 4.3z" /></g><path d="M5.5 12.5V20h13v-7.5M12 9.5V20" /></>,
  earn: <g className="ti-plant"><path d="M12 11c0-4 3-6.5 7-6.5 0 4-3 6.5-7 6.5z" fill="currentColor" fillOpacity={0.16} stroke="none" /><path d="M12 20.5V11M12 11c0-4 3-6.5 7-6.5 0 4-3 6.5-7 6.5zM12 14c0-3-2.3-5-5.5-5 0 3 2.3 5 5.5 5z" /></g>,
  share: <path d="M12 15V3.5M8 7.5l4-4 4 4M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12" className="ti-arrow" />,
  shield: <g className="ti-shield"><path d="M12 3.5 19 6v5.5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z" fill="currentColor" fillOpacity={0.16} stroke="none" /><path d="M12 3.5 19 6v5.5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6zM9 12l2 2 4-4" /></g>,
  bell: <g className="ti-bell"><path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></g>,
  withdraw: <><path d="M12 14.5v-10M7.5 8.5 12 4l4.5 4.5" className="ti-arrow" /><path d="M4 14.5v3A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5v-3" /></>,
  transfer: <path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" className="ti-swap" />,
  lock: <><path className="ti-shackle" d="M8 11V8a4 4 0 1 1 8 0v3" /><g className="ti-body"><path d="M7 11h10a1.5 1.5 0 0 1 1.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19v-6.5A1.5 1.5 0 0 1 7 11z" fill="currentColor" fillOpacity={0.16} stroke="none" /><path d="M7 11h10a1.5 1.5 0 0 1 1.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19v-6.5A1.5 1.5 0 0 1 7 11z" /></g></>,
  list: <><path className="ti-row ti-d0" d="M8 7h12" /><path className="ti-row ti-d1" d="M8 12h12" /><path className="ti-row ti-d2" d="M8 17h12" /><path d="M5 7h.01M5 12h.01M5 17h.01" /></>,
  pulse: <path className="ti-pulse" d="M3 12h4l2.5-6 5 12 2.5-6H21" />,
  spark: <><g className="ti-star"><path d="M12 3.5 13.2 9 18.5 10.2 13.2 11.5 12 17 10.8 11.5 5.5 10.2 10.8 9z" fill="currentColor" fillOpacity={0.16} stroke="none" /><path d="M12 3.5 13.2 9 18.5 10.2 13.2 11.5 12 17 10.8 11.5 5.5 10.2 10.8 9z" /></g><path className="ti-sparkle" d="M18 15.5l.6 2.2 2.2.6-2.2.6L18 21l-.6-2.1-2.2-.6 2.2-.6z" /></>,
  layers: <><g className="ti-layer-top"><path d="M12 4.5 20 9l-8 4.5L4 9z" fill="currentColor" fillOpacity={0.16} stroke="none" /><path d="M12 4.5 20 9l-8 4.5L4 9z" /></g><path className="ti-layer-bot" d="M20 15l-8 4.5L4 15" /></>,
  trophy: <g className="ti-cup"><path d="M8 5h8v3a4 4 0 0 1-8 0V5z" fill="currentColor" fillOpacity={0.16} stroke="none" /><path d="M8 5h8v3a4 4 0 0 1-8 0V5zM8 5H5.5v2.5A2.5 2.5 0 0 0 8 10M16 5h2.5v2.5A2.5 2.5 0 0 1 16 10M10 16.5h4M12 12v4.5M8.5 20h7" /></g>,
  copy: <><path className="ti-back" d="M9 9.5H6.5A1.5 1.5 0 0 0 5 11v7.5A1.5 1.5 0 0 0 6.5 20H14a1.5 1.5 0 0 0 1.5-1.5V17" /><g className="ti-front"><path d="M9 7.5A1.5 1.5 0 0 1 10.5 6H18A1.5 1.5 0 0 1 19.5 7.5V15A1.5 1.5 0 0 1 18 16.5h-7.5A1.5 1.5 0 0 1 9 15z" fill="currentColor" fillOpacity={0.16} stroke="none" /><path d="M9 7.5A1.5 1.5 0 0 1 10.5 6H18A1.5 1.5 0 0 1 19.5 7.5V15A1.5 1.5 0 0 1 18 16.5h-7.5A1.5 1.5 0 0 1 9 15z" /></g></>,
  grid: <>{[[5, 5, "ti-d0"], [13, 5, "ti-d1"], [5, 13, "ti-d2"], [13, 13, "ti-d3"]].map(([x, y, d], i) => <rect key={i} className={`ti-cell ${d}`} x={x} y={y} width="6" height="6" fill={i === 1 ? "currentColor" : "none"} fillOpacity={i === 1 ? 0.16 : 0} />)}</>,
};

/** Same marks as FlatIcon, with a quiet idle on the products tiles only. */
export function TileIcon({ name, size = 19 }: { name: FlatName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="tile-ico shrink-0" aria-hidden>
      {ICO[name]}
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
        <motion.div whileTap={{ scale: 0.98 }} transition={pressSpring} style={{ "--ta-d": `${(i % 6) * 0.28}s` } as React.CSSProperties} className="product-tile relative flex h-full flex-col sm:min-h-[132px] overflow-hidden rounded-[24px] bg-surface p-4 transition-colors group-hover:bg-surface-2 md:p-5">
          <span className="tile-art-wrap pointer-events-none absolute -bottom-2 -right-2 origin-bottom-right scale-[0.72] transition-transform sm:scale-100 duration-500 group-hover:scale-[1.06]"><TileArt kind={it.art} /></span>
          <div className="relative flex items-start gap-3">
            <span className="product-chip grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-[#110a26] text-white"><TileIcon name={it.icon} size={19} /></span>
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
