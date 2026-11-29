"use client";

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useI18n } from "@/lib/i18n";
import { fmtDate } from "@/lib/dividends";
import type { StudioMarket } from "@/lib/studio/types";
import { useStudio } from "../useStudio";
import { pct, usd } from "../ui";
import { Coin, QCta, QEmpty, QError, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, RollNum, haptic, marketsWarming, useEdge } from "./kit";

type Strip = { m: StudioMarket; px: number; when: number | null };

const DAY = 86_400_000;

/** Signature visual: a payout calendar strip. Each coupon is a dot on the day it pays. */
function PayoutStrip({ rows, pick, onPick }: { rows: Strip[]; pick: string; onPick: (x: string) => void }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const now = Date.now();
  const dated = rows.filter((r) => r.when != null && r.when > now) as (Strip & { when: number })[];
  const end = Math.max(now + 90 * DAY, ...dated.map((r) => r.when)) + 7 * DAY;
  const span = end - now;
  const months: { at: number; label: string }[] = [];
  const d = new Date(now); d.setDate(1); d.setHours(0, 0, 0, 0);
  for (let k = 1; k < 12; k++) {
    const m = new Date(d.getFullYear(), d.getMonth() + k, 1).getTime();
    if (m >= end) break;
    months.push({ at: m, label: new Date(m).toLocaleDateString("en-US", { month: "short" }) });
  }
  const x = (at: number) => `${((at - now) / span) * 100}%`;
  return (
    <div className="rounded-2xl bg-surface px-4 pb-4 pt-5">
      <div className="relative h-[92px]">
        <div className="absolute inset-x-0 top-[46px] h-px bg-line-2" />
        {months.map((m) => (
          <div key={m.at} className="absolute top-[40px] -translate-x-1/2 text-center" style={{ left: x(m.at) }}>
            <div className="mx-auto h-3 w-px bg-line-2" />
            <div className="mt-[30px] text-[11px] text-faint">{m.label}</div>
          </div>
        ))}
        <div className="absolute left-0 top-[38px] h-4 w-px bg-ink/50" />
        {dated.map((r, i) => {
          const on = r.m.x === pick;
          const up = i % 2 === 0;
          return (
            <motion.button key={r.m.x} type="button" onClick={() => { haptic(10); onPick(r.m.x); }} aria-label={`${r.m.under} ${fmtDate(r.when)}`}
              className={`absolute -translate-x-1/2 flex flex-col items-center ${up ? "top-0" : "top-[40px] flex-col-reverse"}`} style={{ left: x(r.when) }}
              initial={reduced ? false : { opacity: 0, y: up ? -6 : 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
              <span className={`text-[11px] font-medium ${on ? "text-ink" : "text-dim"}`}>{r.m.under}</span>
              <span className={`my-1 h-[22px] w-px ${on ? "bg-lime" : "bg-line-2"}`} />
              <span className={`h-3 w-3 rounded-full ${on ? "bg-lime" : "bg-ink/40"}`} />
            </motion.button>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-faint">
        <span>{t("Today")}</span>
        <span>{t("Payout dates")}</span>
      </div>
    </div>
  );
}

export function StripsPage() {
  const { t } = useI18n();
  const { data, error } = useStudio();
  const edge = useEdge();
  const rows = useMemo<Strip[]>(() => {
    if (edge === "empty") return [];
    return [...(data?.markets ?? [])]
      .map((m) => ({ m, px: m.poolPrice ?? m.ask ?? m.fair ?? m.bid ?? 0, when: m.nextAt ?? (m.maturity ? m.maturity * 1000 : null) }))
      .filter((r) => r.px > 0)
      .sort((a, b) => (a.when ?? Infinity) - (b.when ?? Infinity));
  }, [data, edge]);
  const [pick, setPick] = useState<string | null>(null);
  const sel = rows.find((r) => r.m.x === pick) ?? rows[0] ?? null;
  const isLoading = edge === "loading" || (edge !== "error" && ((!data && !error) || marketsWarming(data)));
  const isError = edge === "error" || (!data && !!error);
  const days = sel?.when ? Math.max(0, Math.ceil((sel.when - Date.now()) / DAY)) : null;
  return (
    <QPage
      title="Coupon Strips"
      info={<p>{t("Split-off dividend coupons, sorted by payout date, with the live pool price where a pool exists.")}</p>}
      cta={isError ? <QCta onClick={() => window.location.reload()}>{t("Try again")}</QCta> : !isLoading ? (
        <QCta href={sel ? `/app/trade?x=${sel.m.x}&side=buy&kind=d` : "/app/trade"}>{sel ? `${t("Buy")} ${sel.m.under} ${t("coupon")}` : t("Trade a coupon")}</QCta>
      ) : undefined}
    >
      {isLoading && <QLoading label={t("Reading coupon pools")} />}
      {isError && <QError label={t("Coupon Strips")} title={t("Coupons are unavailable")} message={t("The vault did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && !sel && <QEmpty title={t("No coupon markets to show")} message={t("Coupons appear here once a stock is split.")} />}
      {!isLoading && !isError && sel && (
        <>
          <QHero
            label={<span className="flex items-center gap-2"><Coin under={sel.m.under} size={24} /><span className="text-ink">{sel.m.under} {t("coupon")}</span></span>}
            figure={<RollNum value={sel.px} decimals={3} />}
            unit={sel.m.hasPool ? t("pool") : t("fair")}
            sentence={sel.when ? <>{t("Pays")} {fmtDate(sel.when)}{days != null ? ` · ${t("in")} ${days} ${t("days")}` : ""} · {t("Yield")} {pct(sel.m.yield)}</> : t("Date from chain")}
          />
          <PayoutStrip rows={rows} pick={sel.m.x} onPick={setPick} />
          <QSection title={t("Strips")} aside={`${rows.length} ${t("coupons")}`}>
            <QGroup>
              {rows.map((r) => (
                <QRow key={r.m.x} href={`/app/trade?x=${r.m.x}&side=buy&kind=d`} left={<Coin under={r.m.under} />} title={r.m.under}
                  sub={`${r.when ? fmtDate(r.when) : t("Date from chain")} · ${t("Yield")} ${pct(r.m.yield)}`}
                  value={usd(r.px, 3)} valueSub={r.m.hasPool ? t("Pool") : t("Fair")} />
              ))}
            </QGroup>
          </QSection>
          <QRisks>
            <p>{t("A coupon pays only if the company pays its dividend. If it does not, the coupon expires at zero.")}</p>
            <p>{t("Pool prices move with demand and can sit below fair value.")}</p>
          </QRisks>
        </>
      )}
    </QPage>
  );
}
