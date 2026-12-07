"use client";
import { chgTone, signedPct } from "@/lib/pct";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { useTotals } from "@/components/ui/useTotals";
import { useNow, useWatchlist } from "@/components/ui/kit";
import { upcoming } from "@/components/dividends/parts";
import { Logo } from "@/components/perps/parts";
import { untilText } from "@/lib/dividends";
import { HeroTicket } from "@/components/v3/Hero";
import { QuickActions } from "@/components/v3/QuickActions";
import { useI18n } from "@/lib/i18n";
import { Donut } from "@/components/ui/Donut";
import { usd } from "@/components/studio/ui";
import { fmtPrice } from "@/components/ui/MarketList";
import { AccountCard, ListCard, ListRow, ScrollCards, SectionHeader } from "@/components/ui/shell";

const PAPER_RING = ["#9945FF", "#110a26", "#8471A4", "#53456C", "#BEB0D2"];

function Payouts() {
  const { t, lang } = useI18n();
  const { assets } = useUniverse();
  const now = useNow(30_000);
  const up = upcoming(assets).slice(0, 8);
  return (
    <section>
      <SectionHeader title={t("Next payouts")} href="/app/dividends" link={t("See all")} />
      <ScrollCards label={t("Next payouts")}>
        {(up.length ? up : Array.from({ length: 3 }, () => null)).map((u, i) =>
          u ? (
            <motion.div key={u.a.symbol} initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.07, duration: 0.4 }} className="snap-start">
              <Link href={`/app/asset/${u.a.symbol}`} className="flex w-[168px] shrink-0 flex-col rounded-[22px] bg-surface p-4">
                <div className="flex items-center gap-2">
                  <Logo symbol={u.a.symbol} size={28} />
                  <div className="truncate text-[13px] font-semibold text-ink">{u.a.ticker}</div>
                </div>
                <div className="fig mt-3 text-[20px] font-semibold leading-none tracking-[-0.03em] text-ink">{untilText(u.next.at, now, lang)}</div>
                <div className="mt-1.5 text-[12px] text-dim">{(u.d.yield * 100).toFixed(2)}% {t("/ yr")}{u.next.kind === "estimated" ? ` · ${t("Est.")}` : ""}</div>
              </Link>
            </motion.div>
          ) : <div key={i} className="h-[108px] w-[168px] shrink-0 animate-pulse rounded-[22px] bg-surface" />,
        )}
      </ScrollCards>
    </section>
  );
}

function PositionCards() {
  const { t } = useI18n();
  const totals = useTotals();
  const { assets } = useUniverse();
  const held = totals.accounts.filter((a) => a.v > 0.005);
  if (!held.length) return null;
  return (
    <section>
      <SectionHeader title={t("Positions")} href="/app/portfolio" link={t("See all")} />
      <ScrollCards label={t("Positions")}>
        {held.map((a) => (
          <AccountCard key={a.k} href="/app/portfolio" name={a.k} amount={usd(a.v, 2)} change={<span className="text-dim">{a.sub}</span>} action="View" />
        ))}
      </ScrollCards>
    </section>
  );
}

function IncomeSplit() {
  const { t } = useI18n();
  const tot = useTotals();
  const segs = [
    { label: t("Cash"), value: tot.cash, color: PAPER_RING[0] },
    { label: t("Coupons"), value: tot.couponValue, color: PAPER_RING[1] },
    { label: t("Stocks"), value: Math.max(0, tot.vaultHold - tot.couponValue), color: PAPER_RING[2] },
    { label: t("Perps"), value: tot.perpEquity, color: PAPER_RING[3] },
    { label: t("Predict"), value: tot.predValue, color: PAPER_RING[4] },
  ].filter((s) => s.value > 0.005);
  const sum = segs.reduce((a, s) => a + s.value, 0);
  if (sum < 0.01) return null;
  return (
    <section>
      <SectionHeader title={t("Income split")} href="/app/autopilot" link={t("Autopilot")} />
      <div className="flex items-center gap-5 rounded-[22px] bg-surface p-4">
        <div className="relative h-[120px] w-[120px] shrink-0">
          <Donut size={120} stroke={14} total={sum} segments={segs} track="#E7DEF4" delay={0.15} />
          <div className="absolute inset-0 grid place-items-center text-center">
            <div>
              <div className="fig text-[13px] font-semibold text-ink">{usd(sum, 0)}</div>
              <div className="mt-0.5 text-[10px] text-dim">{t("Total")}</div>
            </div>
          </div>
        </div>
        <ul className="min-w-0 flex-1 space-y-2">
          {segs.map((s) => (
            <li key={s.label} className="flex items-center justify-between gap-2 text-[13px]">
              <span className="flex min-w-0 items-center gap-2 text-dim">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                <span className="truncate">{s.label}</span>
              </span>
              <span className="fig shrink-0 font-semibold text-ink">{usd(s.value, 0)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

type Stats = Record<string, { vol24: number; created: number | null }>;
/** 24h volume and token age for the Hot and New tabs; refreshed every 10 minutes */
function useMarketStats() {
  const [stats, setStats] = useState<Stats>({});
  useEffect(() => {
    let dead = false;
    const load = () => fetch("/api/market-stats").then((r) => r.json()).then((j) => { if (!dead && j?.stats) setStats(j.stats); }).catch(() => {});
    load();
    const id = setInterval(load, 600_000);
    return () => { dead = true; clearInterval(id); };
  }, []);
  return stats;
}

type Tab = "fav" | "hot" | "gainers" | "losers" | "new" | "div";
const compactUsd = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`);
const age = (ms: number) => { const d = Math.max(0, (Date.now() - ms) / 86_400_000); return d < 1 ? "Listed today" : d < 30 ? `Listed ${Math.floor(d)}d ago` : d < 365 ? `Listed ${Math.floor(d / 30)}mo ago` : `Listed ${Math.floor(d / 365)}y ago`; };

export default function Home() {
  const { t } = useI18n();
  const { assets } = useUniverse();
  const totals = useTotals();
  const reduced = useReducedMotion();
  const w = useWatchlist();
  const stats = useMarketStats();
  const [tab, setTab] = useState<Tab>("hot");
  const rows = useMemo(() => {
    const live = assets.filter((a) => a.price != null);
    const vol = (a: { symbol: string }) => stats[a.symbol]?.vol24 ?? 0;
    switch (tab) {
      case "fav": return live.filter((a) => w.has(a.symbol)).slice(0, 6);
      case "hot": return [...live].sort((a, b) => vol(b) - vol(a) || Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0)).slice(0, 6);
      case "gainers": return live.filter((a) => (a.change24h ?? 0) > 0).sort((a, b) => b.change24h! - a.change24h!).slice(0, 6);
      case "losers": return live.filter((a) => (a.change24h ?? 0) < 0).sort((a, b) => a.change24h! - b.change24h!).slice(0, 6);
      case "new": return live.filter((a) => stats[a.symbol]?.created != null).sort((a, b) => stats[b.symbol].created! - stats[a.symbol].created!).slice(0, 6);
      default: return live.filter((a) => a.div?.payer).sort((a, b) => b.div!.yield - a.div!.yield).slice(0, 6);
    }
  }, [assets, tab, w, stats]);
  const TABS: readonly (readonly [Tab, string])[] = [["fav", t("Favorites")], ["hot", t("Hot")], ["gainers", t("Gainers")], ["losers", t("Losers")], ["new", t("New")], ["div", t("Dividends")]];
  const empty = tab === "fav" ? t("Star an asset to see it here.") : tab === "new" && !Object.keys(stats).length ? t("Loading listings…") : t("Nothing here right now.");
  return (
    <div className="space-y-8">
      <motion.div initial={reduced ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}>
        <HeroTicket ready={totals.ready} total={totals.total} openPnl={totals.openPnl} projected={totals.projected} claimable={totals.claimable} assets={assets} />
      </motion.div>
      <QuickActions />
      <PositionCards />
      <IncomeSplit />
      <Payouts />
      <section>
        <SectionHeader title={t("Markets")} href="/app/markets" link={t("See all")} />
        <div role="tablist" aria-label={t("Market lists")} className="no-scrollbar row-c -mx-1 mb-2 flex gap-1 overflow-x-auto px-1">
          {TABS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`h-8 shrink-0 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition-colors ${tab === k ? "bg-ink text-bg" : "text-dim hover:text-ink"}`}>{l}</button>
          ))}
        </div>
        <ListCard>
          {rows.length === 0 && <div className="px-4 py-8 text-center text-[13px] text-dim">{empty}</div>}
          {rows.map((a) => {
            const up = (a.change24h ?? 0) >= 0;
            return (
              <ListRow
                key={a.symbol}
                href={`/app/asset/${a.symbol}`}
                logo={a.symbol}
                title={a.ticker || a.symbol.replace(/x$/, "")}
                sub={tab === "hot" && stats[a.symbol]?.vol24 ? `${a.name} · Vol ${compactUsd(stats[a.symbol].vol24)}` : tab === "new" && stats[a.symbol]?.created ? `${a.name} · ${age(stats[a.symbol].created!)}` : tab === "div" && a.div ? `${a.name} · ${(a.div.yield * 100).toFixed(2)}% yield` : a.name}
                value={fmtPrice(a.price)}
                hint={a.change24h == null ? undefined : signedPct(a.change24h)}
                tone={a.change24h == null ? undefined : up ? "up" : "down"}
              />
            );
          })}
        </ListCard>
      </section>
    </div>
  );
}
