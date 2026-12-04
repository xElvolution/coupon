"use client";

import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { fmtDate } from "@/lib/dividends";
import type { StudioPredict } from "@/lib/studio/types";
import { useStudio } from "../useStudio";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { PredictGrid } from "@/components/predict/PredictCards";
import { statusOf } from "@/components/predict/format";
import { pct } from "../ui";
import { Coin, QCta, QEmpty, QError, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, RollNum, useEdge } from "./kit";

const underOf = (s: string) => s.replace(/x$/, "");

/** Signature visual: one yes or no split bar for the featured market. */
function SplitBar({ m }: { m: StudioPredict }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const yes = m.resolved ? (m.winner === "yes" ? 1 : 0) : m.yes;
  const has = yes != null;
  const y = has ? Math.round(yes * 100) : 50;
  return (
    <div className="rounded-[24px] bg-surface px-4 py-4">
      <div className="text-[15px] font-semibold leading-snug text-ink">{m.question}</div>
      <div className="mt-4 flex h-3 w-full gap-1 overflow-hidden rounded-full">
        {has ? (
          <>
            {y > 0 && <motion.div className="h-3 rounded-full bg-lime" initial={reduced ? false : { width: 0 }} animate={{ width: `${y}%` }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }} />}
            {y < 100 && <div className="h-3 flex-1 rounded-full bg-ink/25" />}
          </>
        ) : (
          <div className="h-3 flex-1 rounded-full border border-dashed border-line-2" />
        )}
      </div>
      <div className="mt-2 flex justify-between text-[13px]">
        <span className="text-ink">{t("Yes")} <span className="fig text-dim">{has ? `${y}¢` : "-"}</span></span>
        <span className="text-dim">{m.resolved ? `${t("Settled")} ${m.winner === "yes" ? t("Yes") : t("No")}` : has ? `${t("No")} ${100 - y}¢` : t("No trades yet")}</span>
      </div>
    </div>
  );
}

export function DivPredictPage() {
  const { t } = useI18n();
  const { data, error } = useStudio();
  const edge = useEdge();
  const { markets: pm } = usePredictMarkets();
  const cards = (pm ?? []).filter((m) => m.spec.kind === "dividend").sort((a, b) => Number(statusOf(a) !== "live") - Number(statusOf(b) !== "live") || a.endTs - b.endTs);
  const fromPm: StudioPredict[] = cards.map((m) => ({ market: m.spec.market, question: m.spec.question, symbol: m.spec.symbol, kind: "dividend", yes: m.price, endTs: m.endTs, resolved: !!m.resolved, winner: m.winner ?? null, volume: m.volume, href: `/app/predictions/${m.spec.market}` }));
  const live = edge === "empty" ? [] : data?.dividendMarkets ?? fromPm;
  const open = live.filter((m) => !m.resolved);
  const settled = live.filter((m) => m.resolved);
  const featured = open.find((m) => m.yes != null) ?? open[0] ?? settled[0] ?? null;
  const raises = (data?.markets ?? []).filter((m) => m.lastPct != null || m.priorPct != null);
  const isLoading = edge === "loading" || (!data && !error && edge !== "error" && !fromPm.length);
  const isError = edge === "error" || (!data && !!error);
  const soonest = open.length ? Math.min(...open.map((m) => m.endTs)) * 1000 : null;
  return (
    <QPage wide
      title="Dividend Predict"
      info={<p>{t("These markets settle against the real Token-2022 multiplier. A raise resolves YES if the next booked payout is larger than the last one.")}</p>}
      cta={isError ? <QCta onClick={() => window.location.reload()}>{t("Try again")}</QCta> : !isLoading ? <QCta href={featured && !featured.resolved ? featured.href : "/app/predictions"}>{featured && !featured.resolved ? t("Trade this market") : t("Open Predict")}</QCta> : undefined}
    >
      {isLoading && <QLoading label={t("Reading Predict markets")} />}
      {isError && <QError label={t("Dividend Predict")} title={t("Markets are unavailable")} message={t("Predict did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && (
        <>
          <div className="space-y-8 md:grid md:grid-cols-2 md:items-stretch md:gap-4 md:space-y-0">
          <QHero
            label={t("Open dividend markets")}
            figure={<RollNum value={open.length} prefix="" decimals={0} />}
            sentence={soonest ? <>{t("Next closes")} {fmtDate(soonest)} · {settled.length} {t("settled")}</> : t("No market is open right now")}
          />
          {featured ? <SplitBar m={featured} /> : <QEmpty title={t("No open dividend markets")} message={t("New markets open before each payout date.")} />}
          </div>
          {(cards.length > 0 || live.length > 0) && (
            <QSection title={t("Markets")} aside={`${cards.length || live.length}`}>
              {cards.length > 0 ? <PredictGrid list={cards} /> : (
                <QGroup>
                  {[...open, ...settled].map((m) => (
                    <QRow key={m.market} href={m.href} left={<Coin under={underOf(m.symbol)} />}
                      title={`${underOf(m.symbol)} ${t("pays by")} ${fmtDate(m.endTs * 1000)}`}
                      sub={m.resolved ? t("Settled") : t("Open")}
                      value={m.resolved ? (m.winner === "yes" ? t("Yes") : t("No")) : m.yes == null ? t("No price") : `${Math.round(m.yes * 100)}¢`}
                      valueSub={m.resolved ? t("Result") : t("Yes price")} />
                  ))}
                </QGroup>
              )}
            </QSection>
          )}
          {raises.length > 0 && (
            <QSection title={t("Raise questions")}>
              <QGroup>
                {raises.map((r) => {
                  const up = r.lastPct != null && r.priorPct != null ? r.lastPct > r.priorPct : null;
                  return (
                    <QRow key={r.x} left={<Coin under={r.under} />} title={t("Will {symbol} raise its dividend?").replace("{symbol}", r.under)}
                      sub={`${t("Last")} ${pct(r.lastPct)} · ${t("Prior")} ${pct(r.priorPct)}`}
                      value={up == null ? "-" : up ? t("Higher") : t("Lower")} valueSub={t("vs prior")} />
                  );
                })}
              </QGroup>
            </QSection>
          )}
          <QRisks>
            <p>{t("A ticket on the wrong side settles at zero.")}</p>
            <p>{t("Few trades so far, so prices can jump on small orders.")}</p>
          </QRisks>
        </>
      )}
    </QPage>
  );
}
