"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n, localeOf } from "@/lib/i18n";
import { useStudio } from "../useStudio";
import { usd } from "../ui";
import { Coin, QError, QFact, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, RollNum, marketsWarming, useEdge } from "./kit";

function nyNow(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hour12: false }).formatToParts(d);
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? "";
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday"));
  const h = Number(get("hour")) % 24 + Number(get("minute")) / 60;
  return { day, h };
}

/** Signature visual: the trading week. Grey blocks are US cash hours, the lime tick is now. */
function WeekBand() {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [now, setNow] = useState(() => nyNow());
  useEffect(() => { const id = setInterval(() => setNow(nyNow()), 60_000); return () => clearInterval(id); }, []);
  const H = 132;
  const days = ["M", "T", "W", "T", "F", "S", "S"];
  return (
    <div className="rounded-[24px] bg-surface px-4 pb-3 pt-4">
      <div className="flex gap-2">
        {days.map((d, i) => {
          const weekday = i < 5;
          const today = i === now.day;
          return (
            <div key={i} className="flex-1">
              <div className="relative overflow-hidden rounded-lg bg-surface-3/60" style={{ height: H }}>
                {weekday && (
                  <motion.div className="absolute inset-x-0 rounded-md bg-ink/25" style={{ top: (9.5 / 24) * H, height: (6.5 / 24) * H }}
                    initial={reduced ? false : { scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: i * 0.05, duration: 0.4 }} />
                )}
                {today && <div className="absolute inset-x-0 h-[3px] rounded-full bg-lime" style={{ top: (now.h / 24) * H - 1 }} />}
              </div>
              <div className={`mt-1.5 text-center text-[12px] ${today ? "font-semibold text-ink" : "text-faint"}`}>{d}</div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[12px] text-dim">
        <span>{t("US cash hours, New York time")}</span>
        <span className="flex items-center gap-1.5"><span className="h-[3px] w-3 rounded-full bg-lime" />{t("Now")}</span>
      </div>
    </div>
  );
}

export function GuardPage() {
  const { t, lang } = useI18n();
  const { data, error } = useStudio();
  const edge = useEdge();
  const next = data?.nextChange ? new Date(data.nextChange) : null;
  const when = next ? next.toLocaleString(localeOf(lang), { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
  const pool = data?.perps.poolNav;
  const allowed = !!data?.guard.allowed;
  const isLoading = edge === "loading" || (edge !== "error" && ((!data && !error) || marketsWarming(data)));
  const isError = edge === "error" || (!data && !!error);
  return (
    <QPage
      title="Weekend Guard"
      info={<><p>{t("While the US cash market is closed, stock perp liquidations are paused. Crypto perps stay open.")}</p><p>{t("A wide Pyth confidence band is a second brake: liquidations already reject a print outside the program cap.")}</p></>}
    >
      {isLoading && <QLoading label={t("Reading the perps pool")} />}
      {isError && <QError label={t("Weekend Guard")} title={t("The guard is unavailable")} message={t("Perps did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && data && (
        <>
          <QHero
            label={t("Perps pool protected")}
            figure={pool != null && Number.isFinite(pool) ? <RollNum value={pool} decimals={0} /> : <span className="text-dim">-</span>}
            sentence={<>{allowed ? t("Stock liquidations on") : t("Stock liquidations paused")}{data.sessionLabel ? ` · ${t(data.sessionLabel)}` : ""}</>}
          />
          <WeekBand />
          <QGroup>
            <QFact k={t("Stock liquidations")} v={allowed ? t("On") : t("Paused")} sub={when ? `${t("Next change")} ${when}` : undefined} />
            <QFact k={t("Crypto perps")} v={t("Always on")} />
            <QFact k={t("Liquidations on record")} v={String(data.perps.liquidations ?? 0)} />
          </QGroup>
          <QSection title={t("Stocks")} aside={allowed ? t("Can liquidate") : t("Liq. paused")}>
            <QGroup>
              {data.markets.slice(0, 8).map((m) => (
                <QRow key={m.x} left={<Coin under={m.under} />} title={m.under}
                  sub={m.conf != null && m.price ? `± ${usd(m.conf)} · ${((m.conf / m.price) * 100).toFixed(2)}%` : t("No Pyth print")}
                  value={m.price != null ? usd(m.price) : "-"} valueSub={allowed ? t("Can liquidate") : t("Paused")} />
              ))}
            </QGroup>
          </QSection>
          <QRisks>
            <p>{t("Prices can gap when the market reopens. A position can reopen past its liquidation price.")}</p>
            <p>{t("The guard pauses liquidations, not losses. Your PnL still moves with the print.")}</p>
          </QRisks>
        </>
      )}
    </QPage>
  );
}
