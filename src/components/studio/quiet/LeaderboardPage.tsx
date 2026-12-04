"use client";
import Link from "next/link";

import { useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { solscanAddrUrl } from "@/lib/network";
import { useStudio } from "../useStudio";
import { usd } from "../ui";
import { QCta, QEmpty, QError, QLoading, QPage, QRisks, QSeg, WalletAvatar, useEdge, walletLabel } from "./kit";
import { HeroCard } from "@/components/ui/HeroCard";

type Ranked = { wallet: string; v: number; label: string };

const MEDAL = {
  1: { ring: "linear-gradient(145deg,#f7e08a,#c9a227 55%,#8a6a12)", ink: "#3a2a00", h: 104 },
  2: { ring: "linear-gradient(145deg,#f1f3f5,#b4bac2 55%,#6f767f)", ink: "#23272c", h: 78 },
  3: { ring: "linear-gradient(145deg,#f0c29a,#b8733f 55%,#6e3d19)", ink: "#2e1606", h: 62 },
} as const;

const MID = { 1: "#c9a227", 2: "#b4bac2", 3: "#b8733f" } as const;

function Trophy({ place }: { place: 1 | 2 | 3 }) {
  const m = MEDAL[place];
  return (
    <span className="relative grid h-7 w-7 place-items-center rounded-full text-[12px] font-extrabold" style={{ backgroundImage: m.ring, backgroundColor: MID[place], color: m.ink, boxShadow: "0 4px 10px -4px rgba(0,0,0,0.6)" }} aria-label={`Rank ${place}`}>
      {place}
    </span>
  );
}

/** The hero: a top-3 podium. Gold in the centre and tallest, silver left, bronze right. */
function Podium({ rows, mine, title, sub }: { rows: Ranked[]; mine?: string; title: string; sub: string }) {
  const reduced = useReducedMotion();
  const order: (1 | 2 | 3)[] = [2, 1, 3];
  return (
    <HeroCard pad="px-4 pb-0 pt-5" net="subtle">
      <div className="flex items-center justify-between gap-3 px-1">
        <span className="text-[14px] text-white/60">{title}</span>
        <span className="text-[12px] text-white/55">{sub}</span>
      </div>
      <div className="mt-5 grid grid-cols-3 items-end gap-2">
        {order.map((place) => {
          const r = rows[place - 1];
          const m = MEDAL[place];
          return (
            <div key={place} className="flex min-w-0 flex-col items-center">
              {r ? (
                <>
                  <div className="relative">
                    <span className="block rounded-full p-[2.5px]" style={{ background: m.ring }}>
                      <span className="block rounded-full bg-[#161615] p-[2px]"><WalletAvatar addr={r.wallet} size={place === 1 ? 60 : 48} /></span>
                    </span>
                    <span className="absolute -bottom-2 left-1/2 -translate-x-1/2"><Trophy place={place} /></span>
                  </div>
                  <div className="mt-4 w-full truncate text-center text-[13px] font-semibold text-white">{r.wallet === mine ? "You" : walletLabel(r.wallet)}</div>
                  <div className="fig mt-0.5 w-full truncate text-center text-[13px] text-white/70">{r.label}</div>
                </>
              ) : (
                <>
                  <span className="grid rounded-full border border-dashed border-white/20" style={{ width: place === 1 ? 64 : 52, height: place === 1 ? 64 : 52 }} aria-hidden />
                  <div className="mt-4 text-center text-[12px] text-white/50">Open spot</div>
                  <div className="mt-0.5 text-[12px] text-white/40">&nbsp;</div>
                </>
              )}
              <motion.div className="mt-3 w-full rounded-t-[14px]" style={{ background: place === 1 ? "rgba(200,245,96,0.16)" : "rgba(255,255,255,0.07)" }}
                initial={reduced ? false : { height: 0 }} animate={{ height: m.h }} transition={{ duration: 0.7, delay: place * 0.08, ease: [0.16, 1, 0.3, 1] }}>
                <div className="pt-2 text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-white/45">{place === 1 ? "1st" : place === 2 ? "2nd" : "3rd"}</div>
              </motion.div>
            </div>
          );
        })}
      </div>
    </HeroCard>
  );
}

/** Ranks 4 and below: rank, avatar, wallet, value, thin bar against the leader. */
function RankList({ rows, mine, href, sub }: { rows: Ranked[]; mine?: string; href: (w: string) => string; sub?: (r: Ranked) => string }) {
  const reduced = useReducedMotion();
  const top = Math.max(1e-9, rows[0]?.v ?? 1);
  const rest = rows.slice(3);
  if (!rest.length) return null;
  return (
    <div className="rounded-[24px] bg-surface">
      {rest.map((r, i) => (
        <a key={r.wallet} href={href(r.wallet)} target="_blank" rel="noreferrer" className={`flex min-h-[64px] items-center gap-3 border-b border-line px-4 py-3 last:border-0 ${r.wallet === mine ? "bg-surface-2" : ""}`}>
          <span className="fig w-6 shrink-0 text-center text-[13px] font-semibold text-dim">{i + 4}</span>
          <WalletAvatar addr={r.wallet} size={36} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[14.5px] font-semibold text-ink">{r.wallet === mine ? "You" : walletLabel(r.wallet)}</span>
              <span className="fig shrink-0 text-[14px] font-medium text-ink">{r.label}</span>
            </div>
            {sub && <div className="mt-0.5 truncate text-[12px] text-dim">{sub(r)}</div>}
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface-3">
              <motion.div className="h-full rounded-full bg-ink/35" initial={reduced ? false : { width: 0 }} animate={{ width: `${Math.max(2, (r.v / top) * 100)}%` }} transition={{ duration: 0.6, delay: Math.min(i * 0.04, 0.3), ease: [0.16, 1, 0.3, 1] }} />
            </div>
          </div>
        </a>
      ))}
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
  const ranked: Ranked[] = holders.map((h) => ({ wallet: h.wallet, v: h.couponsUsd + h.sharesUsd, label: usd(h.couponsUsd + h.sharesUsd, 0) })).sort((a, b) => b.v - a.v);
  const predRanked: Ranked[] = predictors.filter((h) => h.resolved > 0).map((h) => ({ wallet: h.wallet, v: h.correct / h.resolved, label: `${Math.round((h.correct / h.resolved) * 100)}%` })).sort((a, b) => b.v - a.v);
  const myRank = mine ? ranked.findIndex((r) => r.wallet === mine) : -1;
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
          <QSeg id="lb" value={tab} onPick={setTab} items={[{ id: "holders", label: t("Holders") }, { id: "predictors", label: t("Predictors") }]} />
          <Link href="/app/competitions" className="flex items-center justify-between gap-3 rounded-[20px] bg-surface px-4 py-3 text-[13px] hover:bg-surface-2">
            <span><span className="block font-semibold text-ink">{t("Trading competitions")}</span><span className="block text-[12px] text-dim">{t("Coming soon. Get notified when the first one opens.")}</span></span>
            <span className="shrink-0 text-lime">›</span>
          </Link>
          {tab === "holders" && (ranked.length ? (
            <>
              <Podium rows={ranked} mine={mine} title={myHolder ? `${t("You are")} #${myRank + 1}` : t("Top books")} sub={`${ranked.length} ${t("wallets")}`} />
              <RankList rows={ranked} mine={mine} href={solscanAddrUrl} sub={(r) => { const h = holders.find((x) => x.wallet === r.wallet); return h ? `${usd(h.couponsUsd, 0)} ${t("in coupons")}` : ""; }} />
            </>
          ) : <QEmpty title={t("No holders to rank yet")} message={t("Wallets show up here once they hold coupons or shares.")} />)}
          {tab === "predictors" && (predRanked.length ? (
            <>
              <Podium rows={predRanked} mine={mine} title={t("Best hit rate")} sub={`${predRanked.length} ${t("predictors")}`} />
              <RankList rows={predRanked} mine={mine} href={solscanAddrUrl} sub={(r) => { const h = predictors.find((x) => x.wallet === r.wallet); return h ? `${h.correct} ${t("of")} ${h.resolved} ${t("correct")}` : ""; }} />
            </>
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
