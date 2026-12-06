"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { BottomSheet, Portal } from "@/components/perps/parts";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { dividendInfo, fmtDate } from "@/lib/dividends";
import { solscanAddrUrl } from "@/lib/network";
import type { MixLeg } from "@/lib/studio/math";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { useSparks } from "@/components/ui/kit";
import { useStudio } from "../useStudio";
import { buildCopyBuys } from "../buildTx";
import { PerpsCopy } from "@/components/copy/PerpsCopy";
import { pct, usd } from "../ui";
import {
  Coin, QChips, QCta, QEmpty, QError, QFact, QGroup, QLoading, QPage, QRisks, QRow, QSection, QSeg, WalletAvatar,
  haptic, nextPayout, receipt, useEdge, walletLabel,
} from "./kit";

type LeaderHolding = { x: string; under: string; coupons: number; shares: number; cpx: number; cost: number; monthly: number };
type Leader = {
  wallet: string; alias: string; handle: string; rank: number; holdings: number; book: number; monthly: number; payout12: number;
  holds: LeaderHolding[]; legs: MixLeg[]; spark?: number[]; change7d: number | null;
};

/** Signature visual: the leader's holdings over 7 days, one stroke in the up or down color. */
function HoldingsLine({ spark, change }: { spark?: number[]; change: number | null }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  if (!spark || spark.length < 2 || change == null) {
    return <div className="flex h-[150px] items-center justify-center rounded-[24px] bg-surface text-[13px] text-dim">{t("Price history is loading")}</div>;
  }
  const W = 358, H = 130;
  const min = Math.min(...spark), max = Math.max(...spark), rng = max - min || 1;
  const pts = spark.map((v, i) => [(i / (spark.length - 1)) * W, 8 + (H - 16) * (1 - (v - min) / rng)]);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const up = change >= 0;
  const color = up ? "var(--color-up)" : "var(--color-down)";
  return (
    <div className="-mx-3 sm:mx-0">
      <div className="flex items-baseline justify-between px-3 sm:px-0">
        <div className="text-[13px] text-dim">{t("Holdings, 7 days")}</div>
        <div className={`fig text-[13px] font-medium ${up ? "text-up" : "text-down"}`}>{up ? "\u25B2\u2009" : ""}{pct(change, 1)}</div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-1 block h-[130px] w-full">
        <line x1="0" x2={W} y1={pts[0][1]} y2={pts[0][1]} stroke="var(--color-line-2)" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
        <motion.path d={d} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }} />
      </svg>
    </div>
  );
}

function CopySheet({ leader, open, onClose, typed, onTyped, connected, busy, error, onConfirm }: {
  leader: Leader; open: boolean; onClose: () => void; typed: string; onTyped: (s: string) => void; connected: boolean; busy: boolean; error: string | null; onConfirm: () => void;
}) {
  const { t } = useI18n();
  const amount = Number(typed);
  const ok = Number.isFinite(amount) && amount > 0;
  const scale = ok && leader.book > 0 ? amount / leader.book : 0;
  const match = String(Math.round(leader.book * 100) / 100);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-[80] lg:flex lg:items-center lg:justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button type="button" aria-label={t("Close")} onClick={onClose} className="absolute inset-0 bg-black/70" />
            <motion.div
              role="dialog" aria-modal="true" aria-label={`${t("Copy")} ${leader.alias}`}
              className="absolute inset-x-0 bottom-0 mx-auto max-h-[92dvh] max-w-[520px] overflow-y-auto rounded-t-[24px] bg-bg-2 px-4 lg:relative lg:inset-auto lg:mx-0 lg:w-[480px] lg:rounded-[24px] lg:px-5 lg:pb-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2"
              initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", stiffness: 380, damping: 36 }}
            >
              <div className="mx-auto h-1 w-9 rounded-full bg-white/20" />
              <div className="mt-3 flex items-center gap-3">
                <WalletAvatar addr={leader.wallet} size={36} />
                <div className="min-w-0 flex-1 text-[15px] font-semibold text-ink">{t("Copy")} {leader.alias}</div>
                <button type="button" onClick={onClose} aria-label={t("Close")} className="grid h-11 w-11 place-items-center rounded-full text-dim active:bg-surface-3">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
              <div className="mt-6 text-[15px] text-dim">{t("You put in")}</div>
              <label className="mt-2 flex items-baseline gap-2">
                <span className="display tab-num text-[56px] leading-none text-ink">
                  <span className="fig">$</span>
                  <input value={typed} onChange={(e) => onTyped(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="0" aria-label={t("You put in")}
                    style={{ width: `${Math.max(1, typed.length) * 0.62 + 0.1}em` }} className="fig bg-transparent leading-none tracking-[-0.04em] text-ink outline-none placeholder:text-faint" />
                </span>
                <span className="text-[20px] font-medium text-dim">USDC</span>
              </label>
              <div className="mt-3">
                <QChips value={typed} items={[{ id: "50", label: "$50" }, { id: "100", label: "$100" }, { id: "250", label: "$250" }, { id: match, label: t("Match") }]} onPick={onTyped} />
              </div>
              <div className="mt-4">
                <QGroup>
                  <QFact k={t("Monthly income")} v={usd(leader.monthly * scale)} />
                  <QFact k={t("12 month payout")} v={usd(leader.payout12 * scale)} />
                  <QFact k={t("Max loss")} v={usd(ok ? amount : 0)} sub={t("If no dividend is paid")} />
                </QGroup>
              </div>
              <div className="mt-6 text-[15px] font-semibold text-ink">{t("You buy")}</div>
              <div className="mt-2">
                <QGroup>
                  {leader.holds.map((h) => (
                    <QRow key={h.x} left={<Coin under={h.under} size={32} />} title={h.under}
                      sub={`${(h.coupons * scale).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${t("coupons")}`}
                      value={usd(h.cost * scale)} valueSub={`${pct(leader.book > 0 ? h.cost / leader.book : 0, 0)}`} />
                  ))}
                </QGroup>
              </div>
              {error && <p className="mt-3 text-[13px] text-down">{error}</p>}
              <div className="mt-5">
                <QCta disabled={busy || !ok} onClick={onConfirm}>
                  {!ok ? t("Enter an amount") : connected ? (busy ? t("Signing") : `${t("Copy")} ${usd(amount)}`) : t("Connect wallet")}
                </QCta>
              </div>
              <div className="mt-2 text-center text-[12px] text-dim">{t("One signature. Settles on Solana.")}</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

/** Live leaders: the largest coupon and share holders, priced from the studio read and the market snapshot. */
export function useLeaders() {
  const { data, error } = useStudio();
  const { data: snap } = useMarkets();
  const sparks = useSparks();
  const edge = useEdge();
  // Live quote per token: the studio read first, the market snapshot as a fallback while the studio warms up.
  const quote = useMemo(() => {
    const out = new Map<string, { under: string; name: string; price: number | null; yield: number; cpx: number; fair: number | null; nextAt: number | null; cadenceDays: number | null }>();
    const xs = new Set<string>([...(data?.markets ?? []).map((m) => m.x), ...(snap?.markets ?? []).map((m) => m.x)]);
    for (const x of xs) {
      const mk = data?.markets.find((m) => m.x === x);
      const sm = snap?.markets.find((m) => m.x === x);
      const info = sm ? dividendInfo(sm) : null;
      const price = mk?.price ?? sm?.xPrice ?? null;
      const yld = mk && mk.yield > 0 ? mk.yield : info?.yield ?? 0;
      out.set(x, {
        under: mk?.under ?? sm?.under ?? x.replace(/x$/, ""), name: mk?.name ?? sm?.name ?? x, price, yield: yld,
        cpx: mk?.poolPrice ?? mk?.ask ?? mk?.fair ?? sm?.ask ?? sm?.fair ?? 0, fair: mk?.fair ?? sm?.fair ?? null,
        nextAt: mk?.nextAt ?? info?.next?.at ?? null, cadenceDays: info?.cadenceDays ?? null,
      });
    }
    return out;
  }, [data, snap]);
  const priced = [...quote.values()].some((q) => q.price != null && q.cpx > 0);
  const leaders = useMemo<Leader[]>(() => {
    if (!data || !priced) return [];
    return data.holders.map((row, i) => {
      const holds: LeaderHolding[] = [];
      for (const s of row.symbols) {
        const q = quote.get(s.x);
        if (!(s.coupons > 0) || !q || !(q.cpx > 0)) continue;
        const perShareYear = q.price != null && q.yield > 0 ? q.price * q.yield : 0;
        holds.push({ x: s.x, under: q.under, coupons: s.coupons, shares: s.shares, cpx: q.cpx, cost: s.coupons * q.cpx, monthly: (s.coupons * perShareYear) / 12 });
      }
      holds.sort((a, b) => b.cost - a.cost);
      const book = holds.reduce((n, h) => n + h.cost, 0);
      const monthly = holds.reduce((n, h) => n + h.monthly, 0);
      const legs: MixLeg[] = holds.map((h) => {
        const q = quote.get(h.x);
        return { x: h.x, under: h.under, name: q?.name ?? h.under, weight: book > 0 ? h.cost / book : 0, notional: h.coupons * (q?.price ?? 0), couponCost: h.cost, monthly: h.monthly, yield: q?.yield ?? 0, nextAt: q?.nextAt ?? null, cadenceDays: q?.cadenceDays ?? null };
      });
      // 7d line of what they hold: each stock's closes, weighted by the live value of their coupons and shares.
      const parts = row.symbols.map((s) => {
        const q = quote.get(s.x);
        const spx = q?.price != null && q.fair != null ? Math.max(0, q.price - q.fair) : 0;
        return { value: s.coupons * (q?.cpx ?? 0) + s.shares * spx, closes: sparks[s.x]?.closes ?? [] };
      }).filter((p) => p.value > 0 && p.closes.length >= 2);
      let spark: number[] | undefined;
      let change7d: number | null = null;
      if (parts.length) {
        const n = Math.min(...parts.map((p) => p.closes.length));
        const total = parts.reduce((s, p) => s + p.value, 0);
        spark = Array.from({ length: n }, (_, k) => parts.reduce((s, p) => { const c = p.closes.slice(-n); return s + (p.value / total) * (c[k] / c[n - 1]); }, 0));
        change7d = spark[n - 1] / spark[0] - 1;
      }
      return { wallet: row.wallet, alias: walletLabel(row.wallet), handle: `${row.wallet.slice(0, 4)}…${row.wallet.slice(-4)}`, rank: i + 1, holdings: row.couponsUsd + row.sharesUsd, book, monthly, payout12: monthly * 12, holds, legs, spark, change7d };
    }).filter((l) => l.holds.length > 0);
  }, [data, priced, quote, sparks]);
  const shown = edge === "empty" ? [] : leaders;
  const isLoading = edge === "loading" || (edge !== "error" && !error && (!data || (!priced && data.holders.length > 0)));
  const isError = edge === "error" || (!isLoading && !!error && !data);
  return { leaders: isLoading || isError ? [] : shown, isLoading, isError };
}

/** Follow is a local list on this device: no server profile exists yet. */
const FOLLOW_KEY = "coupon:follows";
function useFollows() {
  const [set, setSet] = useState<Set<string>>(new Set());
  useEffect(() => { try { setSet(new Set(JSON.parse(localStorage.getItem(FOLLOW_KEY) ?? "[]"))); } catch {} }, []);
  const toggle = (w: string) => setSet((s) => { const n = new Set(s); if (n.has(w)) n.delete(w); else n.add(w); try { localStorage.setItem(FOLLOW_KEY, JSON.stringify([...n])); } catch {} return n; });
  return { has: (w: string) => set.has(w), toggle };
}

function Spark({ data, up, h = 34 }: { data?: number[]; up: boolean; h?: number }) {
  if (!data || data.length < 2) return <div className="cp-skel w-full rounded-md" style={{ height: h }} />;
  const W = 120, min = Math.min(...data), max = Math.max(...data), r = max - min || 1;
  const d = data.map((v, i) => `${i ? "L" : "M"}${((i / (data.length - 1)) * W).toFixed(1)} ${(3 + (h - 6) * (1 - (v - min) / r)).toFixed(1)}`).join(" ");
  return <svg viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" className="block w-full" style={{ height: h }} aria-hidden><path d={d} fill="none" strokeWidth="1.6" vectorEffect="non-scaling-stroke" className={up ? "cp-line-up" : "cp-line-dn"} /></svg>;
}

function TraderCard({ l, onOpen, idx }: { l: Leader; onOpen: () => void; idx: number }) {
  const { t } = useI18n();
  const flat = l.change7d != null && Math.abs(l.change7d) < 0.0005;
  const up = (l.change7d ?? 0) >= 0 || flat;
  return (
    <motion.button type="button" onClick={onOpen} aria-label={`${l.alias} profile`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(idx * 0.03, 0.3), duration: 0.25 }} whileTap={{ scale: 0.97 }}
      className="pm-card flex h-full min-w-0 flex-col rounded-[20px] p-3.5 text-left">
      <div className="flex min-w-0 items-center gap-2">
        <WalletAvatar addr={l.wallet} size={28} />
        <div className="min-w-0"><div className="pm-t truncate text-[13.5px] font-semibold">{l.alias}</div><div className="pm-s num truncate text-[11px]">{`#${l.rank} · ${l.handle}`}</div></div>
      </div>
      <div className="mt-3"><Spark data={l.spark} up={up} /></div>
      <div className="mt-auto pt-2.5">
        <div className={`num text-[20px] font-semibold leading-none tracking-[-0.03em] ${l.change7d == null || flat ? "pm-s" : up ? "pm-pct" : "cp-dn"}`}>{l.change7d == null ? "-" : flat ? "0.0%" : `${up ? "\u25B2\u2009" : ""}${pct(l.change7d, 1)}`}<span className="pm-s ml-1 text-[11px] font-normal tracking-normal">7d</span></div>
        <div className="pm-s num mt-2 flex justify-between gap-2 text-[11px]"><span>{usd(l.holdings, 0)} {t("held")}</span><span>{usd(l.monthly)}/{t("mo")}</span></div>
      </div>
    </motion.button>
  );
}

/** Full profile body: used in the bottom sheet and on /app/copy/[id]. */
export function TraderProfile({ l, onCopy, compact = false }: { l: Leader; onCopy: () => void; compact?: boolean }) {
  const { t } = useI18n();
  const f = useFollows();
  const [tf, setTf] = useState<"1D" | "7D">("7D");
  const spark = l.spark ? (tf === "1D" ? l.spark.slice(-Math.max(2, Math.ceil(l.spark.length / 7))) : l.spark) : undefined;
  const ch = spark && spark.length > 1 ? spark[spark.length - 1] / spark[0] - 1 : null;
  const nxt = nextPayout(l.legs);
  const edgePct = l.book > 0 ? l.payout12 / l.book - 1 : null;
  const following = f.has(l.wallet);
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <WalletAvatar addr={l.wallet} size={56} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[19px] font-semibold text-ink">{l.alias}</div>
          <div className="num truncate text-[12.5px] text-dim">{l.handle} · #{l.rank} by holdings</div>
          <div className="mt-1.5 flex gap-1.5">
            <a href={solscanAddrUrl(l.wallet)} target="_blank" rel="noreferrer" className="cp-chip inline-flex h-8 items-center rounded-full px-3 text-[11.5px] font-semibold">Solscan ↗</a>
            <span className="cp-chip inline-flex h-8 items-center rounded-full px-3 text-[11.5px] text-dim">{t("No X linked")}</span>
          </div>
        </div>
        <button type="button" onClick={() => { haptic(8); f.toggle(l.wallet); }} aria-pressed={following} className={`h-11 shrink-0 rounded-full px-4 text-[13px] font-semibold ${following ? "cp-chip" : "cp-follow"}`}>{following ? t("Following") : t("Follow")}</button>
      </div>
      <div>
        <div className="flex items-center justify-between">
          <div><div className="text-[12px] text-dim">{t("Holdings value")}, {tf === "1D" ? "24h" : "7 days"}</div><div className={`num text-[22px] font-semibold ${ch == null ? "text-dim" : ch >= 0 ? "text-up" : "text-down"}`}>{ch == null ? "-" : `${ch >= 0 ? "\u25B2\u2009" : ""}${pct(ch, 2)}`}</div></div>
          <div className="cp-chip relative grid grid-cols-2 rounded-full p-1">{(["1D", "7D"] as const).map((x) => <button key={x} type="button" aria-pressed={tf === x} onClick={() => setTf(x)} className={`relative z-[1] h-9 min-w-[48px] rounded-full px-3 text-[12.5px] font-semibold ${tf === x ? "cp-tf-on" : "cp-tf-off"}`}>{x}</button>)}</div>
        </div>
        <div className="mt-2"><Spark data={spark} up={(ch ?? 0) >= 0} h={compact ? 90 : 130} /></div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[["Held", usd(l.holdings, 0)], ["Income", `${usd(l.monthly)}/mo`], ["If paid", edgePct != null ? `${edgePct >= 0 ? "+" : ""}${pct(edgePct, 0)}` : "-"], ["Rank", `#${l.rank}`], ["Positions", String(l.holds.length)], ["Next payout", nxt ? `${nxt.under} ${fmtDate(nxt.at)}` : "-"]].map(([k, v]) => (
          <div key={k} className="rounded-[16px] bg-surface px-3 py-2.5"><div className="text-[11px] text-dim">{t(k)}</div><div className="num mt-0.5 truncate text-[14px] font-semibold text-ink">{v}</div></div>
        ))}
      </div>
      <QSection title={t("Holdings mix")}>
        <QGroup>
          {l.holds.map((h) => <QRow key={h.x} left={<Coin under={h.under} size={32} />} title={h.under} sub={`${h.coupons.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${t("coupons")}`} value={usd(h.cost)} valueSub={pct(l.book > 0 ? h.cost / l.book : 0, 0)} />)}
        </QGroup>
      </QSection>
      <QSection title={t("Recent trades")}>
        <div className="rounded-[20px] bg-surface px-4 py-4 text-[13px] text-dim">{t("Trade history for this wallet is not indexed yet. Open it on Solscan to see every transaction.")}</div>
      </QSection>
      <p className="text-[11.5px] text-dim">{t("Copiers and win rate appear once copy trades are indexed. Numbers above are read live from the vault mints.")}</p>
      <QCta onClick={() => { haptic(12); onCopy(); }}>{t("Copy this trader")}</QCta>
    </div>
  );
}

export function CopyPage({ initial }: { initial?: string } = {}) {
  const { t } = useI18n();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const { leaders: shown, isLoading, isError } = useLeaders();
  const [pick, setPick] = useState<string | null>(initial ?? null);
  const [profile, setProfile] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [sort, setSort] = useState<"held" | "income" | "7d">("held");
  const [amount, setAmount] = useState("100");
  const edge = useEdge();
  const connected = w.connected || edge === "connected";
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const [tab, setTab] = useState<"portfolio" | "perps">("portfolio");
  useEffect(() => { if (new URLSearchParams(window.location.search).get("tab") === "perps") setTab("perps"); }, []);
  const pickTab = (x: "portfolio" | "perps") => { setTab(x); const u = new URL(window.location.href); if (x === "perps") u.searchParams.set("tab", "perps"); else u.searchParams.delete("tab"); window.history.replaceState(null, "", u.toString()); };
  const h = shown.find((x) => x.wallet === pick) ?? null;
  const list = useMemo(() => [...shown].sort((a, b) => sort === "held" ? b.holdings - a.holdings : sort === "income" ? b.monthly - a.monthly : (b.change7d ?? -9) - (a.change7d ?? -9)), [shown, sort]);

  const copy = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !h) return;
    const usdcIn = Number(amount);
    if (!(usdcIn > 0) || !(h.book > 0)) return;
    const scale = usdcIn / h.book;
    const legs = h.holds.flatMap((s) => (s.coupons > 0 && s.cpx > 0 ? [{ x: s.x, usdc: s.coupons * s.cpx * scale, side: "d" as const, minOut: s.coupons * scale * 0.99 }] : []));
    const ixs = buildCopyBuys(v.vault, v.owner, legs);
    if (!ixs.length) return;
    const sig = await v.run(t("Copy mix"), ixs, (s) => receipt("copy", h.holds[0]?.x ?? "", t("Copy submitted"), s, [[t("Copied"), h.alias], [t("Max loss"), usd(usdcIn)]]));
    if (sig) setSheet(false);
  };

  return (
    <QPage
      title="Copy a Portfolio"
      info={<><p>{t("Leaders are the largest coupon and share holders, read live from the vault mints.")}</p><p>{t("Copy buys the same coupon mix, scaled to your amount. Coupons can expire at zero if no dividend is paid.")}</p></>}
      cta={tab === "perps" ? undefined : !isLoading && !isError && !shown.length ? <QCta href="/app/autopilot">{t("Build your own mix")}</QCta> : isError ? <QCta onClick={() => window.location.reload()}>{t("Try again")}</QCta> : undefined}
    >
      <QSeg id="cp-tab" value={tab} onPick={pickTab} items={[{ id: "portfolio", label: t("Coupon portfolios") }, { id: "perps", label: t("Perps traders") }]} />
      {tab === "perps" && <PerpsCopy />}
      {tab === "portfolio" && <>
      {isLoading && <QLoading label={t("Reading leader wallets")} />}
      {isError && <QError label={t("Copy a Portfolio")} title={t("Leaders are unavailable")} message={t("Leader wallets did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && !shown.length && <QEmpty title={t("No leaders yet")} message={t("Wallets show up here once they hold coupons.")} />}
      {shown.length > 0 && (
        <>
          <div className="flex items-end justify-between gap-3">
            <div><div className="text-[13px] text-dim">{shown.length} {t("live leaders")}</div><div className="text-[22px] font-semibold tracking-[-0.02em] text-ink">{t("Copy a real wallet")}</div></div>
          </div>
          <QSeg id="cp-sort" value={sort} onPick={setSort} items={[{ id: "held", label: t("Top held") }, { id: "income", label: t("Income") }, { id: "7d", label: t("7d return") }]} />
          <div className="grid grid-cols-2 gap-2.5">
            {list.map((l, i) => <TraderCard key={l.wallet} l={l} idx={i} onOpen={() => { haptic(10); setPick(l.wallet); setProfile(true); }} />)}
          </div>
          <QRisks>
            <p>{t("If no dividend is paid this term, copied coupons expire at zero. You lose what you put in.")}</p>
            <p>{t("This is a one-time copy of today's mix. Later trades by the leader are not mirrored.")}</p>
            <p>{t("Each buy accepts at most 1% fewer coupons than quoted, or it fails.")}</p>
          </QRisks>
        </>
      )}
      </>}
      {h && (
        <BottomSheet always open={profile} onClose={() => setProfile(false)}>
          <TraderProfile compact l={h} onCopy={() => { setProfile(false); setSheet(true); }} />
          <Link href={`/app/copy/${h.wallet}`} className="mt-3 flex h-12 items-center justify-center rounded-full text-[14px] font-semibold text-ink">{t("View profile")} ›</Link>
        </BottomSheet>
      )}
      {h && <CopySheet leader={h} open={sheet} onClose={() => setSheet(false)} typed={amount} onTyped={setAmount} connected={connected} busy={busy} error={v.tx.state === "err" ? v.tx.error ?? null : null} onConfirm={copy} />}
    </QPage>
  );
}

/** Shareable profile route body. */
export function CopyProfilePage({ id }: { id: string }) {
  const { t } = useI18n();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const { leaders, isLoading, isError } = useLeaders();
  const [sheet, setSheet] = useState(false);
  const [amount, setAmount] = useState("100");
  const edge = useEdge();
  const connected = w.connected || edge === "connected";
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const l = leaders.find((x) => x.wallet === id) ?? null;
  const copy = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !l) return;
    const usdcIn = Number(amount);
    if (!(usdcIn > 0) || !(l.book > 0)) return;
    const scale = usdcIn / l.book;
    const ixs = buildCopyBuys(v.vault, v.owner, l.holds.flatMap((s) => (s.coupons > 0 && s.cpx > 0 ? [{ x: s.x, usdc: s.coupons * s.cpx * scale, side: "d" as const, minOut: s.coupons * scale * 0.99 }] : [])));
    if (!ixs.length) return;
    const sig = await v.run(t("Copy mix"), ixs, (s) => receipt("copy", l.holds[0]?.x ?? "", t("Copy submitted"), s, [[t("Copied"), l.alias], [t("Max loss"), usd(usdcIn)]]));
    if (sig) setSheet(false);
  };
  return (
    <QPage title="Trader" info={<p>{t("A public, read-only view of this wallet's coupon holdings. Share the link to send it to anyone.")}</p>}>
      <Link href="/app/copy" className="inline-flex min-h-[44px] items-center text-[13px] text-dim">‹ {t("All leaders")}</Link>
      {isLoading && <QLoading label={t("Reading leader wallets")} />}
      {isError && <QError label="Trader" title={t("Profile unavailable")} message={t("Leader wallets did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && !l && <QEmpty title={t("Not a leader right now")} message={t("This wallet holds no coupons today, so there is nothing to copy.")} />}
      {l && <TraderProfile l={l} onCopy={() => setSheet(true)} />}
      {l && <CopySheet leader={l} open={sheet} onClose={() => setSheet(false)} typed={amount} onTyped={setAmount} connected={connected} busy={busy} error={v.tx.state === "err" ? v.tx.error ?? null : null} onConfirm={copy} />}
    </QPage>
  );
}
