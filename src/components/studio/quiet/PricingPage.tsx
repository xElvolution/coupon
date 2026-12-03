"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n, localeOf } from "@/lib/i18n";
import { tradingOpen, updatedAt } from "@/lib/studio/band";
import type { StudioMarket } from "@/lib/studio/types";
import { useStudio } from "../useStudio";
import { usd } from "../ui";
import { Coin, QEmpty, QError, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, RollNum, haptic, marketsWarming, useEdge } from "./kit";

const MAX = 0.02;
const bandOf = (m: StudioMarket) => (m.price && m.conf != null ? m.conf / m.price : null);

/** Signature visual: confidence band per market against the 0.5% widen and 1.5% pause lines. */
function BandBars({ rows, pick, onPick }: { rows: StudioMarket[]; pick: string; onPick: (x: string) => void }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const at = (b: number) => `${Math.min(100, (b / MAX) * 100)}%`;
  return (
    <div className="rounded-[24px] bg-surface px-4 pb-3 pt-4">
      <div className="relative">
        <div className="pointer-events-none absolute inset-y-0 border-l border-dashed border-warn/60" style={{ left: at(0.005) }} />
        <div className="pointer-events-none absolute inset-y-0 border-l border-dashed border-down/60" style={{ left: at(0.015) }} />
        {rows.map((m, i) => {
          const b = bandOf(m);
          const on = m.x === pick;
          return (
            <button key={m.x} type="button" onClick={() => { haptic(10); onPick(m.x); }} aria-pressed={on} className="flex min-h-11 w-full items-center gap-3">
              <span className={`w-12 shrink-0 text-left text-[12px] ${on ? "font-semibold text-ink" : "text-dim"}`}>{m.under}</span>
              <span className="relative h-2 flex-1 rounded-full bg-surface-3/60">
                {b != null && (
                  <motion.span className={`absolute left-0 top-0 h-2 rounded-full ${on ? "bg-lime" : "bg-ink/30"}`} initial={reduced ? false : { width: 0 }}
                    animate={{ width: `max(6px, ${at(b)})` }} transition={{ delay: i * 0.04, duration: 0.5 }} />
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between pl-[60px] text-[11px] text-faint">
        <span>0%</span>
        <span className="text-warn">0.5% {t("wider")}</span>
        <span className="text-down">1.5% {t("pause")}</span>
        <span>2%</span>
      </div>
    </div>
  );
}

export function PricingPage() {
  const { t, lang } = useI18n();
  const { data, error } = useStudio();
  const edge = useEdge();
  const rows = data?.markets ?? [];
  const [pick, setPick] = useState<string | null>(null);
  const sel = rows.find((m) => m.x === pick) ?? rows.find((m) => m.price != null && Number.isFinite(m.price)) ?? null;
  const wide = rows.filter((m) => m.status === "wide" || m.status === "paused").length;
  const isLoading = edge === "loading" || (edge !== "error" && ((!data && !error) || marketsWarming(data)));
  const isError = edge === "error" || (!data && !!error);
  const b = sel ? bandOf(sel) : null;
  const statusText = (m: StudioMarket) => (m.status === "wide" ? t("Wide band") : m.status === "paused" ? t("Paused") : m.status === "stale" ? t("Last print") : t("Live"));
  return (
    <QPage
      title="Pyth Pricing"
      info={<p>{t("Every ticket reads the Pyth price, its confidence band and the last publish time. Trading widens when the band is above 0.5%, and pauses above 1.5% or when the print is too old.")}</p>}
    >
      {isLoading && <QLoading label={t("Reading Pyth")} />}
      {isError && <QError label={t("Pyth Pricing")} title={t("Prices are unavailable")} message={t("Pyth did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && !sel && <QEmpty title={t("No Pyth prints yet")} message={t("Feeds show up here once Pyth publishes a price.")} />}
      {!isLoading && !isError && sel && (
        <>
          <QHero
            label={<span className="flex items-center gap-2"><Coin under={sel.under} size={24} /><span>{sel.under} {t("on Pyth")}</span></span>}
            figure={<RollNum value={sel.price ?? 0} decimals={2} />}
            sentence={<>{sel.conf != null ? `± ${usd(sel.conf)}` : ""}{b != null ? ` · ${(b * 100).toFixed(2)}% ${t("band")}` : ""} · {tradingOpen(sel.status) ? t("Trading open") : t("Trading paused")}</>}
          />
          <BandBars rows={rows} pick={sel.x} onPick={setPick} />
          <QSection title={t("Feeds")} aside={wide > 0 ? `${wide} ${t("wide")}` : t("All tight")}>
            <QGroup>
              {rows.map((m) => (
                <QRow key={m.x} active={m.x === sel.x} onClick={() => { haptic(10); setPick(m.x); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  left={<Coin under={m.under} />} title={m.under} sub={`${statusText(m)} · ${updatedAt(m.publish, localeOf(lang))}`}
                  value={m.price != null ? usd(m.price) : "-"} valueSub={bandOf(m) != null ? `± ${((bandOf(m) ?? 0) * 100).toFixed(2)}%` : "-"} />
              ))}
            </QGroup>
          </QSection>
          <QRisks>
            <p>{t("An oracle print can lag the real market, most of all when the US market is closed.")}</p>
            <p>{t("When the band is wide your quote is wider too, so you pay more to trade.")}</p>
          </QRisks>
        </>
      )}
    </QPage>
  );
}
