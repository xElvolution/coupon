"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { PublicKey } from "@solana/web3.js";
import { Logo } from "@/components/perps/parts";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { dividendInfo, fmtDate } from "@/lib/dividends";
import type { MarketSnapshot } from "@/lib/types";
import { floorFeePerShare } from "@/lib/studio/math";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { useStudio } from "../useStudio";
import { buildFloorBuy } from "../buildTx";
import { pressSpring } from "../ui";
import {
  Coin, EditableFigure, QChips, QCta, QError, QFact, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, SessionNote,
  haptic, money, receipt, useClockSession, useEdge,
} from "./kit";

type Payout = { at: number; perShare: number };

/** Past dividends per xStock from the mainnet multiplier steps, newest last. */
function payoutsOf(m: MarketSnapshot | undefined, max = 6): Payout[] {
  if (!m) return [];
  return dividendInfo(m).events
    .filter((e) => e.perShare != null && Number.isFinite(e.perShare) && (e.perShare as number) > 0)
    .map((e) => ({ at: e.at, perShare: e.perShare as number }))
    .slice(-max);
}

function exact(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "-";
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Signature visual: past payouts as plain bars against the floor line. */
function FloorChart({ payouts, floor }: { payouts: Payout[]; floor: number }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const top = Math.max(floor, ...payouts.map((p) => p.perShare), 0.01) * 1.25;
  const fy = Math.min(1, floor / top) * 100;
  if (!payouts.length) return <div className="rounded-[24px] bg-surface px-4 py-6 text-[13px] text-dim">{t("No past payouts on record for this stock")}</div>;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <div className="text-[13px] text-dim">{t("Past payouts per share")}</div>
        <div className="flex items-center gap-1.5 text-[13px] text-dim"><span className="h-0 w-4 border-t-2 border-dashed border-lime" />{t("Floor")}</div>
      </div>
      <div className="relative mt-3 h-[150px]">
        <div className="absolute inset-x-0 z-10 border-t-2 border-dashed border-lime transition-[bottom] duration-300" style={{ bottom: `calc(${fy}% * 0.82 + 20px)` }} />
        <div className="absolute inset-0 flex items-end gap-3">
          {payouts.map((p, i) => {
            const h = Math.max(4, (p.perShare / top) * 100);
            const below = floor > 0 && p.perShare < floor;
            return (
              <div key={p.at} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                <div className={`fig mb-1 text-[11px] font-medium ${below ? "text-down" : "text-ink"}`}>{money(p.perShare)}</div>
                <motion.div
                  className={`w-full max-w-[40px] rounded-t-md ${below ? "bg-down/70" : "bg-ink/25"}`}
                  initial={reduced ? false : { height: 0 }}
                  animate={{ height: `calc(${h}% * 0.82)` }}
                  transition={{ type: "spring", stiffness: 260, damping: 26, delay: 0.04 * i }}
                />
                <div className="mt-1.5 h-[14px] text-[11px] text-dim">{new Date(p.at).toLocaleDateString("en-US", { month: "short" })}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Stepper({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const { t } = useI18n();
  const n = Number(value);
  const step = (d: number) => {
    haptic(10);
    const base = Number.isFinite(n) ? n : 0;
    onChange(String(Math.max(1, Math.round((base + d) * 1e6) / 1e6)));
  };
  const btn = "grid h-11 w-11 place-items-center rounded-full text-[20px] font-medium text-ink active:bg-surface-3";
  return (
    <span className="flex items-center">
      <motion.button type="button" whileTap={{ scale: 0.9 }} transition={pressSpring} onClick={() => step(-1)} disabled={!(n > 1)} aria-label={t("Fewer shares")} className={`${btn} disabled:opacity-35`}>−</motion.button>
      <input value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" aria-label={t("Shares to cover")} placeholder="1" className="fig w-12 bg-transparent text-center text-[15px] font-medium text-ink outline-none" />
      <motion.button type="button" whileTap={{ scale: 0.9 }} transition={pressSpring} onClick={() => step(1)} aria-label={t("More shares")} className={btn}>+</motion.button>
    </span>
  );
}

export function FloorPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  const { data: snap, loading: mLoading } = useMarkets();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const [sym, setSym] = useState("SPYx");
  const [floor, setFloor] = useState("0.20");
  const [shares, setShares] = useState("1");
  const m = snap?.markets.find((x) => x.x === sym);
  const floorN = Number(floor);
  const sharesN = Number(shares);
  const quote = m && Number.isFinite(floorN) && floorN > 0 ? floorFeePerShare(m, floorN) : null;
  const total = quote && Number.isFinite(sharesN) && sharesN > 0 ? quote.fee * sharesN : null;
  const reserves = data?.floor.reservesUsdc;
  const canPay = (reserves ?? 0) > 0 && total != null && total > 0 && (reserves ?? 0) >= total;
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const session = useClockSession();
  const edge = useEdge();
  const connected = w.connected || edge === "connected";
  const studioM = data?.markets.find((x) => x.x === sym);
  const under = studioM?.under ?? m?.under ?? sym.replace(/x$/, "");
  const payouts = useMemo(() => payoutsOf(m), [m]);
  const fN = Number.isFinite(floorN) && floorN > 0 ? floorN : 0;
  const sN = Number.isFinite(sharesN) && sharesN > 0 ? sharesN : 0;
  const nextInfo = m ? dividendInfo(m).next : null;
  const next = studioM?.nextAt ? { at: studioM.nextAt, kind: studioM.nextKind } : nextInfo ? { at: nextInfo.at, kind: nextInfo.kind } : null;
  const below = payouts.filter((p) => p.perShare < fN).length;
  const avg = payouts.length ? payouts.reduce((s, p) => s + p.perShare, 0) / payouts.length : null;
  const stockItems = (data?.markets.length ? data.markets : snap?.markets ?? []).map((x) => ({ id: x.x, label: x.under, icon: <Coin under={x.under} size={20} /> }));
  const disabled = busy || (connected && !canPay);
  const lock = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !quote || !canPay || !Number.isFinite(sharesN)) return;
    const usdc = new PublicKey(v.vault.dep.usdcMint);
    const maturity = (data?.markets.find((x) => x.x === sym)?.maturity) || Math.floor(Date.now() / 1000) + 90 * 86400;
    const ixs = buildFloorBuy(v.owner, usdc, sym, floorN, sharesN, total ?? quote.fee, maturity);
    await v.run(t("Lock floor"), ixs, (sig) => receipt("floor", sym, t("Floor locked"), sig, [[t("Fee"), money(total)], [t("Shares to cover"), String(sharesN)]]));
  };
  const showLoading = edge === "loading" || (((loading && !data) || (mLoading && !snap)) && edge !== "error");
  const showError = edge === "error" || (!loading && !!error && !data);
  const ready = !showLoading && !showError && !!data;
  const vaultShort = data?.floor.address ? `${data.floor.address.slice(0, 4)}…${data.floor.address.slice(-4)}` : null;
  return (
    <QPage
      title="Dividend Floor"
      info={
        <>
          <p>{t("Pay a fee, locked from an onchain USDC vault, to set a minimum dividend per share. If the next payout is below the floor, the vault pays the difference.")}</p>
          <p>{t("The fee is the historical shortfall of that floor, plus a 10% buffer. Past payouts come from the xStock multiplier steps, valued at today's price. The vault balance is read from the chain.")}</p>
        </>
      }
      cta={
        <QCta
          disabled={showError ? false : disabled || !ready}
          onClick={showError ? () => window.location.reload() : lock}
          note={connected && !busy && !canPay && ready ? (total == null ? t("Set a floor and shares") : t("Vault reserves too low")) : undefined}
        >
          {showError ? t("Try again") : connected ? (busy ? t("Signing") : t("Lock floor")) : t("Connect wallet")}
        </QCta>
      }
    >
      {showLoading && <QLoading label={t("Loading payouts")} />}
      {showError && <QError label={t("Payout floor")} title={t("Payouts are unavailable")} message={error || t("Markets did not respond. Try again in a moment.")} />}
      {ready && (
        <>
          <QHero
            label={t("Payout floor")}
            aside={<span className="flex items-center gap-1.5 text-[13px] font-medium text-ink"><Coin under={under} size={20} />{under}</span>}
            figure={<EditableFigure value={fN} typed={floor} onTyped={setFloor} label={t("Floor per share")} decimals={2} />}
            unit={`/${t("share")}`}
            sentence={total != null ? <>{t("Fee")} {money(total)} {t("for")} {sN} {sN === 1 ? t("share") : t("shares")} · {below} {t("of")} {payouts.length} {t("past payouts below")}</> : t("Tap the number to set a floor")}
          />
          <div>
            <FloorChart payouts={payouts} floor={fN} />
            <SessionNote session={session} />
          </div>
          <div className="-mt-4 space-y-1">
            <QChips value={floor} items={[0.1, 0.2, 0.5, 1].map((p) => ({ id: p.toFixed(2), label: `$${p.toFixed(2)}` }))} onPick={setFloor} />
            <QChips scroll value={sym} items={stockItems} onPick={setSym} />
          </div>
          <QGroup>
            <div className="flex min-h-[56px] items-center justify-between gap-4 border-b border-line pl-4 pr-1">
              <span className="text-[14px] text-dim">{t("Shares to cover")}</span>
              <Stepper value={shares} onChange={setShares} />
            </div>
            <QFact k={t("Fee per share")} v={quote ? money(quote.fee) : "-"} />
            <QFact k={t("Total fee")} v={money(total)} />
            <QFact k={t("Average payout")} v={avg != null ? money(avg) : "-"} />
            <QFact k={t("Next payout")} v={next ? fmtDate(next.at) : t("No date yet")} sub={next?.kind === "estimated" ? t("Estimated from past dates") : undefined} />
          </QGroup>
          <QSection title={t("Floor vault")}>
            <QGroup>
              <QRow
                left={<Logo symbol="USDC" size={40} />}
                title={t("USDC reserves")}
                sub={vaultShort ? `${vaultShort} · ${t("View on explorer")}` : t("Onchain vault")}
                href={data?.floor.href ?? undefined}
                external
                value={exact(reserves)}
                valueSub={(reserves ?? 0) > 0 ? ((reserves ?? 0) >= fN * sN ? t("Covers this floor") : t("Not enough")) : t("Empty")}
              />
            </QGroup>
          </QSection>
          <QRisks>
            <p>{t("The fee is spent up front. If every payout stays above the floor, you get nothing back. Today that fee is")} <span className="fig font-medium text-ink">{money(total)}</span>.</p>
            <p>{t("Top ups come only from the vault's")} <span className="fig font-medium text-ink">{exact(reserves)}</span> {t("of USDC.")}</p>
            {next?.kind === "estimated" && <p>{t("The next payout date is projected from past dates and can move.")}</p>}
          </QRisks>
          {v.tx.state === "err" && v.tx.error && <p className="text-[14px] text-down">{v.tx.error}</p>}
        </>
      )}
    </QPage>
  );
}
