"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { tradingOpen } from "@/lib/studio/band";
import { useVault } from "@/components/useVault";
import { X_DECIMALS } from "@/lib/vault/sdk";
import { useStudio } from "../useStudio";
import { buildSplitSell, depOf, livePerp } from "../buildTx";
import { usd } from "../ui";
import { Coin, QChips, QCta, QError, QFact, QGroup, QHero, QLoading, QPage, QRisks, QSection, RollNum, marketsWarming, receipt, useEdge } from "./kit";

/** Signature visual: the run as a vertical stepper. Each leg is one step, skipped legs are dimmed. */
function Stepper({ steps }: { steps: { title: string; sub: string; on: boolean }[] }) {
  const reduced = useReducedMotion();
  return (
    <ol className="rounded-[24px] bg-surface px-4 py-2">
      {steps.map((s, i) => (
        <motion.li key={s.title} className="relative flex gap-4 py-3" initial={reduced ? false : { opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}>
          {i < steps.length - 1 && <span className="absolute left-[15px] top-[44px] h-[calc(100%-32px)] w-px bg-line-2" aria-hidden />}
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] font-semibold ${s.on ? "bg-ink text-bg" : "border border-line-2 text-faint"}`}>{i + 1}</span>
          <div className="min-w-0 pt-1">
            <div className={`text-[15px] font-semibold ${s.on ? "text-ink" : "text-faint"}`}>{s.title}</div>
            <div className="mt-0.5 text-[13px] text-dim">{s.sub}</div>
          </div>
        </motion.li>
      ))}
    </ol>
  );
}

export function StrategiesPage() {
  const { t } = useI18n();
  const { data, error } = useStudio();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const edge = useEdge();
  const [sym, setSym] = useState("SPYx");
  const m = data?.markets.find((x) => x.x === sym);
  const hedge = livePerp(sym);
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const connected = w.connected || edge === "connected";
  const [need, setNeed] = useState(false);
  const run = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !m) return;
    const dep = depOf(v.vault, sym);
    const held = Number(v.positions[sym]?.x ?? 0n) / 10 ** X_DECIMALS;
    const use = Math.min(1, held);
    if (!dep || use <= 0) { setNeed(true); return; }
    setNeed(false);
    const couponUsd = m.poolPrice ?? m.bid ?? m.ask ?? m.fair ?? null;
    const ixs = buildSplitSell(v.vault, v.owner, dep, use, couponUsd);
    if (!ixs.length) { setNeed(true); return; }
    await v.run(t("Run strategy"), ixs, (sig) => receipt("strategy", sym, t("Strategy submitted"), sig));
  };
  const isLoading = edge === "loading" || (edge !== "error" && ((!data && !error) || marketsWarming(data)));
  const isError = edge === "error" || (!data && !!error);
  const sell = m ? m.poolPrice ?? (m.bid != null && m.bid > 0 ? m.bid : null) ?? m.ask ?? m.fair ?? null : null;
  const open = m ? tradingOpen(m.status) : false;
  const band = m?.price && m.conf != null ? m.conf / m.price : null;
  return (
    <QPage
      title="Strategy Blocks"
      info={<p>{t("Stack a split, a coupon sale and a short perp hedge into one run. Each leg uses the live vault or perps program. You sign once.")}</p>}
      cta={isError ? <QCta onClick={() => window.location.reload()}>{t("Try again")}</QCta> : (
        <QCta onClick={run} disabled={isLoading || busy || (connected && !!m && !open)} note={m && !open ? t("Trading paused until the Pyth band tightens.") : undefined}>
          {connected ? (busy ? t("Signing") : t("Run strategy")) : t("Connect wallet")}
        </QCta>
      )}
    >
      {isLoading && <QLoading label={t("Reading the vault")} />}
      {isError && <QError label={t("Strategy Blocks")} title={t("The vault is unavailable")} message={t("Markets did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && (
        <>
          <QHero
            label={<span className="flex items-center gap-2">{m && <Coin under={m.under} size={24} />}<span>{t("You sell 1 coupon for")}</span></span>}
            figure={sell != null ? <RollNum value={sell} decimals={3} /> : <span className="text-dim">-</span>}
            unit={m?.poolPrice != null ? t("pool") : t("quote")}
            sentence={<>{t("You keep the")} {m?.under ?? ""} {t("share. One signature.")}</>}
          />
          <QChips scroll value={sym} onPick={(x) => { setSym(x); setNeed(false); }} items={(data?.markets ?? []).map((x) => ({ id: x.x, label: x.under, icon: <Coin under={x.under} size={20} /> }))} />
          <QSection title={t("The run")}>
            <Stepper steps={[
              { title: `${t("Split")} 1 ${m?.x ?? sym}`, sub: t("Into one share and one dividend coupon"), on: true },
              { title: t("Sell the coupon"), sub: sell != null ? `${t("At about")} ${usd(sell, 3)}, ${t("at most 1% less")}` : t("No price yet"), on: sell != null },
              { title: t("Hedge on Perps"), sub: hedge ? t("Open a short on Perps after this run") : `${t("No live perp for")} ${m?.under ?? sym}. ${t("Skipped.")}`, on: !!hedge },
            ]} />
          </QSection>
          <QGroup>
            <QFact k={t("Pyth price")} v={m?.price != null ? usd(m.price) : "-"} sub={m?.conf != null ? `± ${usd(m.conf)}` : undefined} />
            <QFact k={t("Confidence band")} v={band != null ? `${(band * 100).toFixed(2)}%` : "-"} sub={open ? t("Trading open") : t("Trading paused")} />
            <QFact k={t("Uses")} v={`${t("Up to")} 1 ${m?.x ?? sym}`} sub={t("From your vault shares")} />
          </QGroup>
          {(need || v.tx.state === "err") && <p className="text-[13px] text-down">{need ? t("Need shares to run") : v.tx.error}</p>}
          <QRisks>
            <p>{t("Selling the coupon gives up that dividend. If the company raises its payout, you miss the raise.")}</p>
            <p>{t("The sale accepts at most 1% less than quoted, or the run fails and nothing moves.")}</p>
          </QRisks>
        </>
      )}
    </QPage>
  );
}
