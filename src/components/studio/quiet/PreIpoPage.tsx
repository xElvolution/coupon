"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { Logo } from "@/components/perps/parts";
import type { StudioPreIpo } from "@/lib/studio/types";
import { useStudio } from "../useStudio";
import { pct, usd } from "../ui";
import { QCta, QError, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, QEmpty, RollNum, haptic, useEdge } from "./kit";

/** Signature visual: a price ladder. One bar per mint, longest is the highest Jupiter price. */
function PriceLadder({ rows, pick, onPick }: { rows: StudioPreIpo[]; pick: string | null; onPick: (mint: string) => void }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const max = Math.max(1, ...rows.map((r) => r.price ?? 0));
  return (
    <div className="space-y-1">
      {rows.map((r, i) => {
        const on = r.mint === pick;
        const w = r.price != null && r.price > 0 ? Math.max(4, (r.price / max) * 100) : 0;
        return (
          <button key={r.mint} type="button" onClick={() => { haptic(10); onPick(r.mint); }} aria-pressed={on} className="block min-h-11 w-full py-1.5 text-left">
            <div className="flex items-baseline justify-between text-[13px]">
              <span className={on ? "font-semibold text-ink" : "text-dim"}>{r.name}</span>
              <span className={`fig ${on ? "text-ink" : "text-dim"}`}>{r.price != null ? usd(r.price) : t("No price yet")}</span>
            </div>
            <div className="mt-1.5 h-2 w-full rounded-full bg-surface">
              {w > 0 ? (
                <motion.div className={`h-2 rounded-full ${on ? "bg-lime" : "bg-ink/25"}`} initial={reduced ? false : { width: 0 }} animate={{ width: `${w}%` }}
                  transition={{ duration: 0.7, delay: i * 0.06, ease: [0.16, 1, 0.3, 1] }} />
              ) : null}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function PreIpoPage() {
  const { t } = useI18n();
  const { data, error } = useStudio();
  const edge = useEdge();
  const rows = edge === "empty" ? [] : data?.preipo ?? [];
  const priced = [...rows].filter((p) => p.price != null && Number.isFinite(p.price));
  const [pick, setPick] = useState<string | null>(null);
  const sel = rows.find((r) => r.mint === pick) ?? priced[0] ?? rows[0] ?? null;
  const isLoading = edge === "loading" || (!data && !error && edge !== "error");
  const isError = edge === "error" || (!data && !!error);
  const booked = rows.filter((r) => r.multiplier != null).length;
  return (
    <QPage
      title="Pre-IPO coupons"
      info={<p>{t("Official PreStocks mints on Solana. Prices come from Jupiter. A coupon or floor only appears when the mint itself books a multiplier on chain.")}</p>}
      cta={!isLoading && !isError ? <QCta href="/app/floor">{t("Open a floor")}</QCta> : isError ? <QCta onClick={() => window.location.reload()}>{t("Try again")}</QCta> : undefined}
    >
      {isLoading && <QLoading label={t("Reading PreStocks mints")} />}
      {isError && <QError label={t("Pre-IPO coupons")} title={t("Prices are unavailable")} message={t("Jupiter did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && !sel && <QEmpty title={t("No Pre-IPO mints yet")} message={t("Mints show up here once PreStocks lists them.")} />}
      {!isLoading && !isError && sel && (
        <>
          <QHero
            label={<span className="flex items-center gap-2"><Logo symbol={sel.symbol} size={24} /><span className="text-ink">{sel.name}</span><span>· {t(sel.sector)}</span></span>}
            figure={sel.price != null ? <RollNum value={sel.price} decimals={2} /> : <span className="text-dim">-</span>}
            unit={t("per token")}
            sentence={sel.multiplier != null ? <>{t("Coupon booked")} · {t("Yield")} {pct(sel.yield)}</> : t("No coupon booked yet. Price from Jupiter.")}
          />
          <QSection title={t("Price ladder")} aside={`${priced.length} ${t("of")} ${rows.length} ${t("priced")}`}>
            <PriceLadder rows={rows} pick={sel.mint} onPick={setPick} />
          </QSection>
          <QSection title={t("Mints")} aside={`${booked} ${t("with a coupon")}`}>
            <QGroup>
              {rows.map((p) => (
                <QRow
                  key={p.mint}
                  href={`https://solscan.io/token/${p.mint}`}
                  external
                  left={<Logo symbol={p.symbol} size={40} />}
                  title={p.name}
                  sub={`${p.symbol} · ${p.mint.slice(0, 4)}…${p.mint.slice(-4)}`}
                  value={p.price != null ? usd(p.price) : "-"}
                  valueSub={p.multiplier != null ? `${t("Multiplier")} ${p.multiplier.toFixed(4)}` : t("No coupon")}
                />
              ))}
            </QGroup>
          </QSection>
          <QRisks>
            <p>{t("Pre-IPO tokens track private company value. Prices can move a lot and trade thinly.")}</p>
            <p>{t("No coupon exists until the mint books a multiplier on chain. Until then there is no dividend to sell.")}</p>
          </QRisks>
        </>
      )}
    </QPage>
  );
}
