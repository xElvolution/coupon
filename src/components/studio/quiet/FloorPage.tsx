"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { PublicKey } from "@solana/web3.js";
import { Logo } from "@/components/perps/parts";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { dividendInfo, fmtDate } from "@/lib/dividends";
import type { MarketSnapshot } from "@/lib/types";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { useStudio } from "../useStudio";
import { buildFloorBuy, buildFloorSettle } from "../buildTx";
import { BottomSheet } from "@/components/perps/parts";
import { useFloor } from "@/components/floor/useFloor";
import { CoverCard, HowItWorksSheet, NOT_INSURANCE, ReserveMeter, ReserveSheet } from "@/components/floor/Cover";
import { FLOOR_ERRORS, earliestMaturity, maxPayoutMicro, onchainMinFeeMicro, seriesOpen } from "@/lib/floor/sdk";
import { DEPLOYMENT } from "@/lib/vault/deployment";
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

function floorError(e: string | undefined) {
  if (!e) return null;
  const m = /"Custom":(\d+)/.exec(e) ?? /Custom\((\d+)\)/.exec(e);
  return m && FLOOR_ERRORS[Number(m[1])] ? FLOOR_ERRORS[Number(m[1])] : e;
}

const cents = (n: number) => Math.floor(n * 100) / 100;

export function FloorPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  const { data: snap, loading: mLoading } = useMarkets();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const floorLive = useFloor(v.owner ?? null);
  const live = floorLive.data;
  const [sym, setSym] = useState("SPYx");
  const [floor, setFloor] = useState("");
  const [shares, setShares] = useState("1");
  const [how, setHow] = useState(false);
  const [reserveSheet, setReserveSheet] = useState(false);
  const [summary, setSummary] = useState(false);
  const [settling, setSettling] = useState<string | null>(null);
  const session = useClockSession();
  const edge = useEdge();
  const connected = w.connected || edge === "connected";
  const now = Math.floor(Date.now() / 1000);

  const xMintOf = (s: string) => DEPLOYMENT?.markets.find((m) => m.symbol === s)?.xMint ?? null;
  const series = live.series.find((x) => x.xMint.toBase58() === xMintOf(sym));
  const state = series && live.config ? seriesOpen(series, live.config, now) : { open: false, reason: live.config ? FLOOR_ERRORS[30] : undefined };
  const maxFloor = series ? Number(series.maxFloorMicro) / 1e6 : 0;
  // default the floor to half the cap the first time a stock's terms load
  useEffect(() => { if (maxFloor > 0) setFloor((f) => (f === "" || Number(f) > maxFloor ? cents(maxFloor / 2).toFixed(2) : f)); }, [maxFloor, sym]);

  const m = snap?.markets.find((x) => x.x === sym);
  const studioM = data?.markets.find((x) => x.x === sym);
  const under = studioM?.under ?? m?.under ?? sym.replace(/x$/, "");
  const payouts = useMemo(() => payoutsOf(m), [m]);
  const floorN = Number(floor);
  const sharesN = Number(shares);
  const fN = Number.isFinite(floorN) && floorN > 0 ? floorN : 0;
  const sN = Number.isFinite(sharesN) && sharesN > 0 ? sharesN : 0;
  const floorMicro = BigInt(Math.round(fN * 1e6));
  const sharesRaw = BigInt(Math.round(sN * 1e8));
  const max = Number(maxPayoutMicro(floorMicro, sharesRaw)) / 1e6;
  const fee = series && fN > 0 && sN > 0 ? Number(onchainMinFeeMicro(floorMicro, sharesRaw, series.feeBps)) / 1e6 : null;
  const costPct = fee != null && max > 0 ? fee / max : null;
  const maturity = series && live.config ? earliestMaturity(series, live.config, now) + 3_600 : null;
  const capacity = live.reserve != null && live.outstanding != null ? live.reserve - live.outstanding : null;
  const fits = capacity != null && fee != null && capacity + fee >= max;
  const overCap = fN > maxFloor && maxFloor > 0;
  const usdcBal = v.loaded ? Number(v.usdc) / 1e6 : null;
  const enoughUsdc = usdcBal == null || fee == null || usdcBal >= fee;
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const ready = !!data && !floorLive.loading;
  const canBuy = ready && state.open && fN > 0 && sN > 0 && !overCap && fits && enoughUsdc && !busy;
  const below = payouts.filter((p) => p.perShare < fN).length;
  const avg = payouts.length ? payouts.reduce((s2, p) => s2 + p.perShare, 0) / payouts.length : null;
  const openSyms = new Set(live.series.filter((x) => live.config && seriesOpen(x, live.config, now).open).map((x) => x.symbol));
  const stockItems = (data?.markets.length ? data.markets : snap?.markets ?? [])
    .filter((x) => !!xMintOf(x.x))
    .map((x) => ({ id: x.x, label: <span className={openSyms.has(x.x) ? "" : "opacity-50"}>{x.under}</span>, icon: <Coin under={x.under} size={20} /> }));
  const note =
    !ready ? undefined :
    !state.open ? state.reason :
    overCap ? `${t("The most this stock allows is")} ${money(maxFloor)} ${t("per share")}` :
    !(fN > 0 && sN > 0) ? t("Set a floor and shares") :
    !fits ? t("Cover is full right now: the reserve cannot back this size") :
    connected && !enoughUsdc ? t("Not enough USDC for the fee") : undefined;

  const lock = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.owner || !series || !live.config || !maturity || !canBuy) return;
    setSummary(false);
    const ixs = buildFloorBuy(v.owner, live.config.usdc, series.xMint, fN, sN, series.feeBps, maturity);
    await v.run(t("Lock floor"), ixs, (sig) => receipt("floor", sym, t("Cover active"), sig, [[t("Fee"), money(fee)], [t("Most you can receive"), money(max)], [t("Cover ends"), fmtDate(maturity * 1000, true)]]));
    floorLive.refresh();
  };
  const settle = async (c: (typeof live.covers)[number]) => {
    const s2 = live.series.find((x) => x.address.equals(c.series));
    if (!v.owner || !live.config || !s2) return;
    setSettling(c.address.toBase58());
    await v.run(t("Settle cover"), buildFloorSettle(v.owner, live.config.usdc, c.owner, c.address, s2.xMint), (sig) => receipt("floor", c.symbol, t("Cover settled"), sig, []));
    setSettling(null);
    floorLive.refresh();
  };

  const showLoading = edge === "loading" || (((loading && !data) || (mLoading && !snap) || (floorLive.loading && !live.at)) && edge !== "error");
  const showError = edge === "error" || (!loading && !!error && !data);
  const shown = !showLoading && !showError && !!data;
  const vaultAddr = data?.floor.address ?? null;
  const myCovers = live.covers;
  const underOf = (s2: string) => data?.markets.find((x) => x.x === s2)?.under ?? s2.replace(/x$/, "");

  return (
    <QPage
      title="Dividend Floor"
      info={
        <>
          <p>{t("Pay one fee to be covered for at least a set amount per share on the next dividend. If the dividend is lower, a USDC reserve on Solana pays you the difference.")}</p>
          <p>{t("The dividend is read from the token's own multiplier. The limit per stock and the fee rate are set on chain from past payouts. Anyone can trigger a payout, and it can only go to you.")}</p>
          <p>{t(NOT_INSURANCE)}</p>
        </>
      }
      cta={
        <QCta disabled={showError ? false : !shown || (connected && !canBuy)} onClick={showError ? () => window.location.reload() : () => (connected ? setSummary(true) : setVisible(true))} note={note}>
          {showError ? t("Try again") : connected ? (busy ? t("Signing") : fee != null ? `${t("Review cover")} · ${money(fee)}` : t("Review cover")) : t("Connect wallet")}
        </QCta>
      }
    >
      {showLoading && <QLoading label={t("Loading cover")} />}
      {showError && <QError label={t("Dividend Floor")} title={t("Cover is unavailable")} message={error || t("Markets did not respond. Try again in a moment.")} />}
      {shown && (
        <>
          <QHero
            label={t("Your floor")}
            aside={<span className="flex items-center gap-1.5 text-[13px] font-medium text-ink"><Coin under={under} size={20} />{under}</span>}
            figure={<EditableFigure value={fN} typed={floor} onTyped={setFloor} label={t("Floor per share")} decimals={2} />}
            unit={`/${t("share")}`}
            sentence={
              state.open && fee != null && maturity
                ? <>{t("Covers")} {sN} {under} {sN === 1 ? t("share") : t("shares")} {t("for the next dividend, ends")} {fmtDate(maturity * 1000, true)}{series?.nextExTs && m && dividendInfo(m).next?.kind === "estimated" ? ` (${t("estimated date")})` : ""}</>
                : state.reason ?? t("Tap the number to set a floor")
            }
          />
          <div>
            <FloorChart payouts={payouts} floor={fN} />
            <SessionNote session={session} />
          </div>
          <div className="-mt-4 space-y-1">
            {maxFloor > 0 && <QChips value={floor} items={[0.25, 0.5, 0.75, 1].map((p) => { const x = cents(maxFloor * p).toFixed(2); return { id: x, label: `$${x}` }; })} onPick={setFloor} />}
            <QChips scroll value={sym} items={stockItems} onPick={(s2) => { setSym(s2); setFloor(""); }} />
          </div>
          <QGroup>
            <div className="flex min-h-[56px] items-center justify-between gap-4 border-b border-line pl-4 pr-1">
              <span className="text-[14px] text-dim">{t("Shares to cover")}</span>
              <Stepper value={shares} onChange={setShares} />
            </div>
            <QFact k={t("Most you can receive")} v={money(max)} />
            <QFact k={t("Fee")} v={money(fee)} sub={costPct != null ? `${t("Cover cost")} ${(costPct * 100).toFixed(1)}% ${t("of the most you can receive")}` : undefined} />
            <QFact k={t("Most this stock allows")} v={maxFloor > 0 ? `${money(maxFloor)} ${t("per share")}` : "-"} sub={t("80% of the smallest of the last four payouts")} />
            <QFact k={t("Average payout")} v={avg != null ? money(avg) : "-"} sub={payouts.length ? `${below} ${t("of")} ${payouts.length} ${t("past payouts below this floor")}` : undefined} />
            <QFact k={t("Expected dividend")} v={series?.nextExTs ? fmtDate(series.nextExTs * 1000, true) : t("No date yet")} />
          </QGroup>
          <QSection title={t("Reserve")}>
            <div className="rounded-[24px] bg-surface p-4"><ReserveMeter live={live} onOpen={() => setReserveSheet(true)} /></div>
          </QSection>
          {connected && (
            <QSection title={t("Your covers")}>
              {myCovers.length ? (
                <div className="space-y-2">
                  {myCovers.map((c) => (
                    <CoverCard key={c.address.toBase58()} cover={c} live={live} symbol={c.symbol} under={underOf(c.symbol)} onHow={() => setHow(true)} onSettle={() => settle(c)} busy={settling === c.address.toBase58() && busy} />
                  ))}
                </div>
              ) : (
                <div className="rounded-[24px] bg-surface px-4 py-5 text-[14px] text-dim">{t("No covers yet. Your covers show here with their status, from the chain.")}</div>
              )}
            </QSection>
          )}
          <button type="button" onClick={() => setHow(true)} className="flex min-h-[48px] w-full items-center justify-between rounded-[24px] bg-surface px-4 text-[14px] font-medium text-ink">
            {t("How your floor works")}<span aria-hidden className="text-dim">›</span>
          </button>
          <QRisks>
            <p>{t("The fee is spent up front. If the dividend is at or above your floor, you get nothing back. Today that fee is")} <span className="fig font-medium text-ink">{money(fee)}</span>.</p>
            <p>{t("Payouts come only from the reserve, today")} <span className="fig font-medium text-ink">{money(live.reserve)}</span>. {t("The program refuses covers it cannot back.")}</p>
            <p>{t("The share price used to value the dividend is posted by COUPON's keeper, within limits the program enforces.")}</p>
            <p>{t(NOT_INSURANCE)}</p>
          </QRisks>
          {v.tx.state === "err" && v.tx.error && <p className="text-[14px] text-down">{floorError(v.tx.error)}</p>}
          <HowItWorksSheet open={how} onClose={() => setHow(false)} example={fee != null ? { floor: fN, shares: sN, fee } : null} live={live} />
          {vaultAddr && <ReserveSheet open={reserveSheet} onClose={() => setReserveSheet(false)} live={live} vault={vaultAddr} />}
          <BottomSheet always open={summary} onClose={() => setSummary(false)} title={t("Check your cover")}>
            <div className="space-y-3 pb-2">
              <QGroup>
                <QFact k={t("Stock")} v={under} />
                <QFact k={t("Floor")} v={`${money(fN)} ${t("per share")}`} />
                <QFact k={t("Shares")} v={String(sN)} />
                <QFact k={t("Most you can receive")} v={money(max)} />
                <QFact k={t("Fee")} v={money(fee)} sub={t("Not refundable")} />
                <QFact k={t("Cover ends")} v={maturity ? fmtDate(maturity * 1000, true) : "-"} />
                <QFact k={t("Reserve capacity left")} v={money(capacity)} />
              </QGroup>
              <p className="text-[12px] leading-relaxed text-dim">{t(NOT_INSURANCE)}</p>
              <button type="button" disabled={!canBuy} onClick={lock} className="flex h-[52px] w-full items-center justify-center rounded-full bg-lime text-[16px] font-semibold text-[#121a02] disabled:opacity-40">
                {t("Lock floor, pay")} {money(fee)}
              </button>
            </div>
          </BottomSheet>
        </>
      )}
    </QPage>
  );
}
