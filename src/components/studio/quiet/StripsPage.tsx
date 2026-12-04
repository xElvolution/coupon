"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { fmtDate } from "@/lib/dividends";
import type { StudioMarket } from "@/lib/studio/types";
import { useStudio } from "../useStudio";
import { pct, usd } from "../ui";
import { Coin, QCta, QEmpty, QError, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, RollNum, haptic, marketsWarming, useEdge } from "./kit";

type Strip = { m: StudioMarket; px: number; when: number | null };

const DAY = 86_400_000;

/** Signature visual: a payout calendar. One column per month, each coupon sits on the day it pays. */
function PayoutStrip({ rows, pick, onPick }: { rows: Strip[]; pick: string; onPick: (x: string) => void }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const now = Date.now();
  const dated = rows.filter((r) => r.when != null && r.when > now) as (Strip & { when: number })[];
  const cols: { key: string; label: string; items: (Strip & { when: number })[] }[] = [];
  const first = dated.length ? Math.min(...dated.map((r) => r.when)) : now;
  const d0 = new Date(first);
  const last = dated.length ? new Date(Math.max(...dated.map((r) => r.when))) : d0;
  const n = Math.min(6, Math.max(3, (last.getFullYear() - d0.getFullYear()) * 12 + last.getMonth() - d0.getMonth() + 1));
  for (let k = 0; k < n; k++) {
    const m = new Date(d0.getFullYear(), d0.getMonth() + k, 1);
    cols.push({
      key: `${m.getFullYear()}-${m.getMonth()}`,
      label: m.toLocaleDateString("en-US", { month: "short" }),
      items: dated.filter((r) => { const w = new Date(r.when); return w.getFullYear() === m.getFullYear() && w.getMonth() === m.getMonth(); }),
    });
  }
  return (
    <div className="rounded-[24px] bg-surface p-3">
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}>
        {cols.map((c, ci) => (
          <div key={c.key} className="min-w-0">
            <div className="pb-2 text-center text-[12px] text-dim">{c.label}</div>
            <div className="space-y-1.5">
              {c.items.length === 0 && <div className="h-11 rounded-xl border border-dashed border-line" />}
              {c.items.map((r, i) => {
                const on = r.m.x === pick;
                return (
                  <motion.button key={r.m.x} type="button" onClick={() => { haptic(10); onPick(r.m.x); }} aria-pressed={on} aria-label={`${r.m.under} ${fmtDate(r.when)}`}
                    initial={reduced ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: ci * 0.06 + i * 0.04 }}
                    className={`flex h-11 w-full flex-col items-center justify-center rounded-xl ${on ? "bg-ink text-bg" : "bg-surface-3 text-ink"}`}>
                    <span className="text-[12px] font-semibold leading-none">{r.m.under}</span>
                    <span className={`fig mt-1 text-[11px] leading-none ${on ? "text-bg/70" : "text-dim"}`}>{new Date(r.when).getDate()}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 text-[11px] text-faint">{t("Payout dates, tap one to see it")}</div>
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
