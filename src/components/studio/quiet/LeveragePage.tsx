"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { cappedLeverage } from "@/lib/studio/math";
import { tradingOpen } from "@/lib/studio/band";
import { useVault } from "@/components/useVault";
import { useStudio } from "../useStudio";
import { buildCappedOpen } from "../buildTx";
import { usd } from "../ui";
import { Coin, QChips, QCta, QError, QFact, QGroup, QHero, QLoading, QPage, QRisks, RollNum, receipt, useEdge } from "./kit";

/** Signature visual: the payoff line. Profit rises with the price, the loss side goes flat at the margin you post. */
function Payoff({ margin, lev }: { margin: number; lev: number }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const W = 358, H = 150, R = 0.4;
  const notional = margin * lev;
  const top = notional * R, bottom = -margin;
  const span = top - bottom || 1;
  const y = (pnl: number) => 10 + (H - 20) * (1 - (pnl - bottom) / span);
  const x = (mv: number) => ((mv + R) / (2 * R)) * W;
  const knee = Math.max(-R, -1 / lev);
  const d = `M0 ${y(bottom).toFixed(1)} L${x(knee).toFixed(1)} ${y(bottom).toFixed(1)} L${W} ${y(top).toFixed(1)}`;
  return (
    <div className="rounded-[24px] bg-surface px-4 pb-3 pt-4">
      <div className="flex justify-between text-[12px] text-dim">
        <span>{t("Profit")}</span>
        <span className="fig">+{usd(top, 0)} {t("at")} +40%</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-2 block h-[150px] w-full overflow-visible">
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--color-line-2)" vectorEffect="non-scaling-stroke" />
        <line x1={x(0)} x2={x(0)} y1="0" y2={H} stroke="var(--color-line-2)" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
        <line x1="0" x2={W} y1={y(bottom)} y2={y(bottom)} stroke="var(--color-down)" strokeOpacity="0.6" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <motion.path key={`${margin}-${lev}`} d={d} fill="none" stroke="var(--color-lime)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }} />
      </svg>
      <div className="mt-1 flex justify-between text-[12px]">
        <span className="fig text-down">{t("Max loss")} {usd(margin, 0)}</span>
        <span className="text-dim">{t("Price move")} -40% {t("to")} +40%</span>
      </div>
    </div>
  );
}

export function LeveragePage() {
  const { t } = useI18n();
  const { data, error } = useStudio();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const edge = useEdge();
  const live = data?.perps.markets ?? [];
  const [sym, setSym] = useState(live[0]?.symbol ?? "SOL");
  const [margin, setMargin] = useState("100");
  const [lev, setLev] = useState(3);
  const listed = live.length ? live.map((x) => x.symbol) : ["SOL"];
  const m = data?.markets.find((x) => x.x === sym);
  const liveM = data?.perps.markets.find((x) => x.symbol === sym);
  const mid = m?.price ?? liveM?.price ?? 0;
  const conf = m?.conf ?? liveM?.conf ?? null;
  const status = m?.status ?? (mid > 0 ? "live" : "paused");
  const marginN = Number(margin);
  const q = Number.isFinite(marginN) ? cappedLeverage(marginN, lev, m?.yield ?? 0) : null;
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const connected = w.connected || edge === "connected";
  const [noMarket, setNoMarket] = useState(false);
  const open = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.owner || !q) return;
    const px = m?.price ?? 0;
    const ixs = buildCappedOpen(v.owner, sym, marginN, lev, px, conf);
    if (!ixs) { setNoMarket(true); return; }
    setNoMarket(false);
    await v.run(t("Open position"), ixs, (sig) => receipt("leverage", sym, t("Position opened"), sig, [[t("Max loss"), usd(q.maxLoss)], [t("Exposure"), usd(q.notional)]]));
  };
  const isLoading = edge === "loading" || (!data && !error && edge !== "error");
  const isError = edge === "error" || (!data && !!error);
  const under = sym.replace(/x$/, "");
  const ok = marginN > 0;
  return (
    <QPage
      title="Capped Leverage"
      info={<p>{t("One tap, up to 5x. Max loss equals the USDC you post. Coupon income on the same name can refill that margin over time.")}</p>}
      cta={isError ? <QCta onClick={() => window.location.reload()}>{t("Try again")}</QCta> : (
        <QCta onClick={open} disabled={isLoading || busy || (connected && (!ok || (mid > 0 && !tradingOpen(status))))} note={connected && !ok ? t("Enter a margin") : undefined}>
          {connected ? (busy ? t("Signing") : `${t("Open")} ${lev}x ${under}`) : t("Connect wallet")}
        </QCta>
      )}
    >
      {isLoading && <QLoading label={t("Reading perps")} />}
      {isError && <QError label={t("Capped Leverage")} title={t("Perps are unavailable")} message={t("The perps program did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && (
        <>
          <QHero
            label={<span className="flex items-center gap-2"><Coin under={under} size={24} /><span>{under} {t("exposure")}</span></span>}
            figure={<RollNum value={q && ok ? q.notional : 0} decimals={0} />}
            sentence={<>{t("Max loss")} {usd(ok ? marginN : 0)} · {lev}x</>}
          />
          <Payoff margin={ok ? marginN : 100} lev={lev} />
          <div className="space-y-1">
            <QChips value={lev} onPick={setLev} items={[1, 2, 3, 4, 5].map((n) => ({ id: n, label: `${n}x` }))} />
            {listed.length > 1 && <QChips scroll value={sym} onPick={setSym} items={listed.map((x) => ({ id: x, label: x.replace(/x$/, ""), icon: <Coin under={x.replace(/x$/, "")} size={20} /> }))} />}
          </div>
          <QGroup>
            <label className="flex min-h-[64px] items-center justify-between gap-4 border-b border-line px-4 py-2">
              <span className="text-[14px] text-dim">{t("Margin")}</span>
              <span className="flex items-baseline gap-1">
                <span className="fig text-[17px] text-dim">$</span>
                <input value={margin} onChange={(e) => setMargin(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" aria-label={t("Margin")} placeholder="0"
                  className="fig h-11 w-28 rounded-xl bg-surface-3 px-3 text-right text-[17px] font-medium text-ink outline-none" />
              </span>
            </label>
            <QFact k={t("Max loss")} v={usd(ok ? marginN : 0)} sub={t("The margin you post, no more")} />
            <QFact k={t("Months to refill 10%")} v={q && q.monthsToRefill10 != null ? q.monthsToRefill10.toFixed(1) : "-"} sub={t("From coupon income on the same name")} />
            <QFact k={`${under} ${t("on Pyth")}`} v={mid > 0 ? usd(mid) : "-"} sub={conf != null ? `± ${usd(conf, 4)}` : undefined} />
          </QGroup>
          {(noMarket || v.tx.state === "err") && <p className="text-[13px] text-down">{noMarket ? t("No live perp for this name") : v.tx.error}</p>}
          <QRisks>
              <p>{t("At")} {lev}x {t("a")} {(100 / lev).toFixed(0)}% {t("move against you closes the position and you lose the margin.")}</p>
              <p>{t("Funding is charged while the position is open.")}</p>
            </QRisks>
        </>
      )}
    </QPage>
  );
}
