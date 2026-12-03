"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { solscanAddrUrl } from "@/lib/network";
import { useStudio } from "../useStudio";
import { usd } from "../ui";
import { QChips, QCta, QEmpty, QError, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, RollNum, WalletAvatar, useEdge, walletLabel } from "./kit";

/** Signature visual: ranked bars. Each wallet's book against the top book. */
function RankBars({ rows, mine }: { rows: { wallet: string; v: number }[]; mine?: string }) {
  const reduced = useReducedMotion();
  const top = Math.max(1, ...rows.map((r) => r.v));
  return (
    <div className="space-y-3 rounded-[24px] bg-surface px-4 py-4">
      {rows.slice(0, 5).map((r, i) => {
        const on = i === 0 || r.wallet === mine;
        return (
          <div key={r.wallet}>
            <div className="flex items-baseline justify-between text-[13px]">
              <span className={on ? "font-semibold text-ink" : "text-dim"}><span className="fig mr-2 text-faint">{i + 1}</span>{walletLabel(r.wallet)}</span>
              <span className="fig text-dim">{usd(r.v, 0)}</span>
            </div>
            <div className="mt-1.5 h-2 w-full rounded-full bg-surface-3/60">
              <motion.div className={`h-2 rounded-full ${i === 0 ? "bg-lime" : r.wallet === mine ? "bg-ink/70" : "bg-ink/30"}`} initial={reduced ? false : { width: 0 }}
                animate={{ width: `${Math.max(2, (r.v / top) * 100)}%` }} transition={{ delay: i * 0.06, duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function LeaderboardPage() {
  const { t } = useI18n();
  const { data, error } = useStudio();
  const edge = useEdge();
  const [tab, setTab] = useState<"holders" | "predictors">("holders");
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const mine = w.publicKey?.toBase58();
  const holders = edge === "empty" ? [] : data?.holders ?? [];
  const predictors = edge === "empty" ? [] : data?.predictors ?? [];
  const myHolder = holders.find((h) => h.wallet === mine);
  const share = async () => {
    if (!myHolder) return;
    const c = document.createElement("canvas");
    c.width = 1080; c.height = 1080;
    const g = c.getContext("2d");
    if (!g) return;
    g.fillStyle = "#07090c"; g.fillRect(0, 0, 1080, 1080);
    g.fillStyle = "#c8f560"; g.font = "700 64px ui-sans-serif, system-ui";
    g.fillText("COUPON", 80, 160);
    g.fillStyle = "#f3f5ef"; g.font = "600 48px ui-sans-serif, system-ui";
    g.fillText(t("My book"), 80, 280);
    g.font = "500 96px ui-sans-serif, system-ui";
    g.fillText(usd(myHolder.couponsUsd + myHolder.sharesUsd), 80, 420);
    g.fillStyle = "#9aa195"; g.font = "400 32px ui-sans-serif, system-ui";
    g.fillText(walletLabel(myHolder.wallet), 80, 500);
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = "coupon-pnl.png";
    a.click();
  };
  const isLoading = edge === "loading" || (!data && !error && edge !== "error");
  const isError = edge === "error" || (!data && !!error);
  const ranked = holders.map((h) => ({ wallet: h.wallet, v: h.couponsUsd + h.sharesUsd })).sort((a, b) => b.v - a.v);
  const myRank = mine ? ranked.findIndex((r) => r.wallet === mine) : -1;
  const hero = myHolder ? myHolder.couponsUsd + myHolder.sharesUsd : ranked[0]?.v ?? null;
  return (
    <QPage
      title="Holder Leaderboard"
      info={<p>{t("Public ranking of coupon and share holders, plus predictors scored on resolved markets. Cards use only your own onchain book.")}</p>}
      cta={!isLoading && !isError ? (
        !w.connected ? <QCta onClick={() => setVisible(true)} note={t("Share a card of your own book")}>{t("Connect wallet")}</QCta>
          : <QCta disabled={!myHolder} onClick={share} note={myHolder ? undefined : t("Hold a coupon or share to get a card")}>{t("Share my card")}</QCta>
      ) : undefined}
    >
      {isLoading && <QLoading label={t("Ranking wallets")} />}
      {isError && <QError label={t("Holder Leaderboard")} title={t("Rankings are unavailable")} message={t("Wallet reads did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && (
        <>
          {tab === "holders" ? (
            <QHero
              label={myHolder ? `${t("My book")} · #${myRank + 1}` : `${t("Top book")}${ranked[0] ? ` · ${walletLabel(ranked[0].wallet)}` : ""}`}
              figure={hero != null ? <RollNum value={hero} decimals={0} /> : <span className="text-dim">-</span>}
              sentence={`${ranked.length} ${t("wallets ranked by coupons and shares held")}`}
            />
          ) : (
            <QHero label={t("Predictors scored")} figure={<RollNum value={predictors.length} prefix="" decimals={0} />} sentence={t("Ranked on resolved Predict markets")} />
          )}
          <QChips value={tab} onPick={setTab} items={[{ id: "holders", label: t("Holders") }, { id: "predictors", label: t("Predictors") }]} />
          {tab === "holders" && (ranked.length ? (
            <>
              <RankBars rows={ranked} mine={mine} />
              <QSection title={t("All holders")} aside={`${ranked.length}`}>
                <QGroup>
                  {holders.slice().sort((a, b) => b.couponsUsd + b.sharesUsd - (a.couponsUsd + a.sharesUsd)).map((h, i) => (
                    <QRow key={h.wallet} href={solscanAddrUrl(h.wallet)} external active={h.wallet === mine}
                      left={<span className="flex items-center gap-3"><span className="fig w-4 text-[13px] text-faint">{i + 1}</span><WalletAvatar addr={h.wallet} /></span>}
                      title={`${walletLabel(h.wallet)}${h.wallet === mine ? ` · ${t("You")}` : ""}`}
                      sub={`${usd(h.couponsUsd, 0)} ${t("in coupons")}`}
                      value={usd(h.couponsUsd + h.sharesUsd, 0)} valueSub={t("Book")} />
                  ))}
                </QGroup>
              </QSection>
            </>
          ) : <QEmpty title={t("No holders to rank yet")} message={t("Wallets show up here once they hold coupons or shares.")} />)}
          {tab === "predictors" && (predictors.length ? (
            <QGroup>
              {predictors.map((h, i) => (
                <QRow key={h.wallet} href={solscanAddrUrl(h.wallet)} external
                  left={<span className="flex items-center gap-3"><span className="fig w-4 text-[13px] text-faint">{i + 1}</span><WalletAvatar addr={h.wallet} /></span>}
                  title={walletLabel(h.wallet)} sub={`${h.correct} ${t("of")} ${h.resolved} ${t("correct")}`}
                  value={h.resolved > 0 ? `${Math.round((h.correct / h.resolved) * 100)}%` : "-"} valueSub={t("Hit rate")} />
              ))}
            </QGroup>
          ) : <QEmpty title={t("No settled Predict trades to rank yet")} message={t("Predictors show up once a market they traded resolves.")} />)}
          <QRisks>
            <p>{t("A big book is not advice. Past holdings say nothing about future payouts.")}</p>
            <p>{t("Rankings are public. Anyone can see a wallet's coupons and shares on chain.")}</p>
          </QRisks>
        </>
      )}
    </QPage>
  );
}
