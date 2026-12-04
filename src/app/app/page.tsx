"use client";
import Link from "next/link";
import { useMemo } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { useTotals } from "@/components/ui/useTotals";
import { useNow } from "@/components/ui/kit";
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

const PAPER_RING = ["#C8F560", "#161615", "#8E8E87", "#5B5B56", "#C4C4BE"];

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
          <Donut size={120} stroke={14} total={sum} segments={segs} track="#ECEBE6" delay={0.15} />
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

export default function Home() {
  const { t } = useI18n();
  const { assets } = useUniverse();
  const totals = useTotals();
  const reduced = useReducedMotion();
  const rows = useMemo(
    () => assets.filter((a) => a.price != null).sort((a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0)).slice(0, 6),
    [assets],
  );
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
        <ListCard>
          {rows.map((a) => {
            const up = (a.change24h ?? 0) >= 0;
            return (
              <ListRow
                key={a.symbol}
                href={`/app/asset/${a.symbol}`}
                logo={a.symbol}
                title={a.ticker || a.symbol.replace(/x$/, "")}
                sub={a.name}
                value={fmtPrice(a.price)}
                hint={a.change24h == null ? undefined : `${up ? "+" : ""}${(a.change24h * 100).toFixed(2)}%`}
                tone={a.change24h == null ? undefined : up ? "up" : "down"}
              />
            );
          })}
        </ListCard>
      </section>
    </div>
  );
}
