"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { mixForTarget, parseIncomeIntent, type MixLeg } from "@/lib/studio/math";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { buildAutopilot } from "../buildTx";
import { pct, usd } from "../ui";
import { Coin, QChips, QCta, QError, QFact, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, RollNum, receipt, useEdge } from "./kit";

const SHADES = ["var(--color-lime)", "color-mix(in srgb, var(--color-ink) 55%, transparent)", "color-mix(in srgb, var(--color-ink) 38%, transparent)", "color-mix(in srgb, var(--color-ink) 26%, transparent)", "color-mix(in srgb, var(--color-ink) 18%, transparent)", "color-mix(in srgb, var(--color-ink) 12%, transparent)", "color-mix(in srgb, var(--color-ink) 8%, transparent)"];

/** Signature visual: a donut of the mix by coupon cost. Largest slice in lime, the rest in greys. */
function MixDonut({ legs, cost }: { legs: MixLeg[]; cost: number }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const sorted = [...legs].sort((a, b) => b.couponCost - a.couponCost);
  const total = sorted.reduce((n, l) => n + l.couponCost, 0) || 1;
  const R = 70, C = 2 * Math.PI * R, gap = sorted.length > 1 ? 3 : 0;
  let acc = 0;
  return (
    <div className="flex items-center gap-5">
      <div className="relative h-[168px] w-[168px] shrink-0">
        <svg viewBox="0 0 168 168" className="h-full w-full -rotate-90">
          <circle cx="84" cy="84" r={R} fill="none" stroke="var(--color-surface)" strokeWidth="16" />
          {sorted.map((l, i) => {
            const len = Math.max(0, (l.couponCost / total) * C - gap);
            const off = acc;
            acc += (l.couponCost / total) * C;
            return (
              <motion.circle key={l.x} cx="84" cy="84" r={R} fill="none" stroke={SHADES[Math.min(i, SHADES.length - 1)]} strokeWidth="16"
                strokeDasharray={`${len} ${C}`} strokeDashoffset={-off}
                initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, delay: i * 0.08 }} />
            );
          })}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="fig text-[22px] font-medium text-ink">{usd(cost, 0)}</div>
            <div className="text-[12px] text-dim">{t("in coupons")}</div>
          </div>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-2">
        {sorted.slice(0, 5).map((l, i) => (
          <li key={l.x} className="flex items-center justify-between gap-2 text-[13px]">
            <span className="flex items-center gap-2 text-ink"><span className="h-2 w-2 rounded-full" style={{ background: SHADES[Math.min(i, SHADES.length - 1)] }} />{l.under}</span>
            <span className="fig text-dim">{pct(l.couponCost / total, 0)}</span>
          </li>
        ))}
        {sorted.length > 5 && <li className="text-[12px] text-faint">+{sorted.length - 5} {t("more")}</li>}
      </ul>
    </div>
  );
}

export function CopilotPage() {
  const { t } = useI18n();
  const { data: snap, loading, error } = useMarkets();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const edge = useEdge();
  const [q, setQ] = useState("I want $200 a month safely");
  const parsed = parseIncomeIntent(q);
  const mix = snap && parsed ? mixForTarget(parsed.monthly, snap.markets) : null;
  const [empty, setEmpty] = useState(false);
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const connected = w.connected || edge === "connected";
  const showLoading = edge === "loading" || (loading && !snap && edge !== "error");
  const showError = edge === "error" || (!loading && !!error && !snap);
  const run = async () => {
    if (!parsed) return;
    setEmpty(false);
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !snap) return;
    const m = mixForTarget(parsed.monthly, snap.markets);
    const legs = m.legs.map((l) => {
      const row = snap.markets.find((x) => x.x === l.x);
      const px = row?.xPrice;
      return { x: l.x, sharesUi: px && px > 0 ? l.notional / px : 0, couponUsd: row?.ask ?? row?.fair ?? null };
    });
    const { ixs, skipped } = buildAutopilot(v.vault, v.owner, legs, v.positions);
    if (!ixs.length) { setEmpty(true); return; }
    await v.run(t("Start mix"), ixs, (sig) => receipt("autopilot", legs[0]?.x ?? "", t("Mix submitted"), sig, skipped.length ? [[t("Skipped"), skipped.join(", ")]] : []));
  };
  const ideas = ["I want $100 a month", "I want $200 a month safely", "I want $500 a month"];
  const ready = !!(parsed && mix && mix.legs.length);
  return (
    <QPage
      title="COUPON Copilot"
      info={<><p>{t("Describe a monthly income. Copilot builds a coupon mix from live yields and shows the worst case before you sign.")}</p><p>{t("Worst case assumes no dividend is paid this term, so every coupon expires at zero.")}</p></>}
      cta={
        showError ? <QCta onClick={() => window.location.reload()}>{t("Try again")}</QCta> : (
          <QCta disabled={busy || showLoading || (connected && !ready)} onClick={run} note={!ready && !showLoading ? t("Add a dollar amount, for example $200 a month") : undefined}>
            {connected ? (busy ? t("Signing") : t("Review and sign")) : t("Connect wallet")}
          </QCta>
        )
      }
    >
      {showLoading && <QLoading label={t("Reading live yields")} />}
      {showError && <QError label={t("COUPON Copilot")} title={t("Yields are unavailable")} message={error || t("Markets did not respond. Try again in a moment.")} />}
      {!showLoading && !showError && (
        <>
          <QHero
            label={t("Monthly target")}
            figure={parsed ? <RollNum value={parsed.monthly} /> : <span className="text-dim">$0</span>}
            unit={`/${t("mo")}`}
            sentence={ready && mix ? <>{t("Costs")} {usd(mix.couponCost)} {t("in coupons")} · {t("Est.")} {usd(mix.monthly)}/{t("mo")}</> : t("Tell Copilot what you want to earn")}
          />
          <div>
            <label className="block rounded-[24px] bg-surface px-4 py-3">
              <span className="text-[13px] text-dim">{t("Ask Copilot")}</span>
              <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2} aria-label={t("Ask Copilot")}
                className="mt-1 block w-full resize-none bg-transparent text-[17px] leading-snug text-ink outline-none placeholder:text-faint" placeholder={t("I want $200 a month")} />
            </label>
            <div className="mt-2">
              <QChips scroll value={q} onPick={setQ} items={ideas.map((s) => ({ id: s, label: t(s).replace(/^I want /, "") }))} />
            </div>
          </div>
          {ready && mix && (
            <>
              <MixDonut legs={mix.legs} cost={mix.couponCost} />
              <QGroup>
                <QFact k={t("Estimated monthly")} v={usd(mix.monthly)} />
                <QFact k={t("Coupon cost")} v={usd(mix.couponCost)} />
                <QFact k={t("Worst case")} v={usd(mix.worstCase)} sub={t("If no dividend is paid")} />
              </QGroup>
              <QSection title={t("The mix")} aside={`${mix.legs.length} ${t("stocks")}`}>
                <QGroup>
                  {mix.legs.map((l) => (
                    <QRow key={l.x} left={<Coin under={l.under} />} title={l.under} sub={`${t("Yield")} ${pct(l.yield)}`} value={usd(l.couponCost)} valueSub={`${usd(l.monthly)}/${t("mo")}`} />
                  ))}
                </QGroup>
              </QSection>
            </>
          )}
          {parsed && mix && mix.legs.length === 0 && <p className="text-[13px] text-dim">{t("No live yields to build a mix")}</p>}
          {(empty || v.tx.state === "err") && <p className="text-[13px] text-down">{empty ? t("Need shares to run") : v.tx.error}</p>}
          <QRisks>
            <p>{t("Income is an estimate from trailing yields. Companies can cut or skip a dividend.")}</p>
            <p>{t("If no dividend is paid this term, every coupon expires at zero and you lose the coupon cost.")}</p>
          </QRisks>
        </>
      )}
    </QPage>
  );
}
