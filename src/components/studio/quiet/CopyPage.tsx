"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { Portal } from "@/components/perps/parts";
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
import { pct, usd } from "../ui";
import {
  Coin, QChips, QCta, QEmpty, QError, QFact, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, RollNum, SessionNote, WalletAvatar,
  haptic, monthBuckets, nextPayout, receipt, useClockSession, useEdge, walletLabel,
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
        <div className={`fig text-[13px] font-medium ${up ? "text-up" : "text-down"}`}>{up ? "+" : ""}{pct(change, 1)}</div>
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
          <motion.div className="fixed inset-0 z-[80]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button type="button" aria-label={t("Close")} onClick={onClose} className="absolute inset-0 bg-black/70" />
            <motion.div
              role="dialog" aria-modal="true" aria-label={`${t("Copy")} ${leader.alias}`}
              className="absolute inset-x-0 bottom-0 mx-auto max-h-[92dvh] max-w-[520px] overflow-y-auto rounded-t-[24px] bg-bg-2 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2"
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

export function CopyPage() {
  const { t } = useI18n();
  const { data, error } = useStudio();
  const { data: snap } = useMarkets();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const sparks = useSparks();
  const session = useClockSession();
  const [pick, setPick] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [amount, setAmount] = useState("100");
  const edge = useEdge();
  const connected = w.connected || edge === "connected";
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";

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
        under: mk?.under ?? sm?.under ?? x.replace(/x$/, ""),
        name: mk?.name ?? sm?.name ?? x,
        price,
        yield: yld,
        cpx: mk?.poolPrice ?? mk?.ask ?? mk?.fair ?? sm?.ask ?? sm?.fair ?? 0,
        fair: mk?.fair ?? sm?.fair ?? null,
        nextAt: mk?.nextAt ?? info?.next?.at ?? null,
        cadenceDays: info?.cadenceDays ?? null,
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
        return {
          x: h.x, under: h.under, name: q?.name ?? h.under, weight: book > 0 ? h.cost / book : 0,
          notional: h.coupons * (q?.price ?? 0), couponCost: h.cost, monthly: h.monthly, yield: q?.yield ?? 0,
          nextAt: q?.nextAt ?? null, cadenceDays: q?.cadenceDays ?? null,
        };
      });
      // 7d line of what they hold: each stock's closes, weighted by the live value of their coupons and shares.
      const parts = row.symbols.map((s) => {
        const q = quote.get(s.x);
        const spx = q?.price != null && q.fair != null ? Math.max(0, q.price - q.fair) : 0;
        const closes = sparks[s.x]?.closes ?? [];
        return { value: s.coupons * (q?.cpx ?? 0) + s.shares * spx, closes };
      }).filter((p) => p.value > 0 && p.closes.length >= 2);
      let spark: number[] | undefined;
      let change7d: number | null = null;
      if (parts.length) {
        const n = Math.min(...parts.map((p) => p.closes.length));
        const total = parts.reduce((s, p) => s + p.value, 0);
        spark = Array.from({ length: n }, (_, k) => parts.reduce((s, p) => {
          const c = p.closes.slice(-n);
          return s + (p.value / total) * (c[k] / c[n - 1]);
        }, 0));
        change7d = spark[n - 1] / spark[0] - 1;
      }
      return { wallet: row.wallet, alias: walletLabel(row.wallet), handle: `${row.wallet.slice(0, 4)}…${row.wallet.slice(-4)}`, rank: i + 1, holdings: row.couponsUsd + row.sharesUsd, book, monthly, payout12: monthly * 12, holds, legs, spark, change7d };
    }).filter((l) => l.holds.length > 0);
  }, [data, priced, quote, sparks]);

  const shown = edge === "empty" ? [] : leaders;
  const isLoading = edge === "loading" || (edge !== "error" && !error && (!data || (!priced && data.holders.length > 0)));
  const isError = edge === "error" || (!isLoading && !!error && !data);
  const h = isLoading || isError ? null : shown.find((x) => x.wallet === pick) ?? shown[0] ?? null;

  const copy = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !h) return;
    const usdcIn = Number(amount);
    if (!(usdcIn > 0) || !(h.book > 0)) return;
    const scale = usdcIn / h.book;
    const legs = h.holds.flatMap((s) => {
      const out: { x: string; usdc: number; side: "d" | "p"; minOut: number }[] = [];
      if (s.coupons > 0 && s.cpx > 0) out.push({ x: s.x, usdc: s.coupons * s.cpx * scale, side: "d", minOut: s.coupons * scale * 0.99 });
      return out;
    });
    const ixs = buildCopyBuys(v.vault, v.owner, legs);
    if (!ixs.length) return;
    const sig = await v.run(t("Copy mix"), ixs, (s) => receipt("copy", h.holds[0]?.x ?? "", t("Copy submitted"), s, [[t("Copied"), h.alias], [t("Max loss"), usd(usdcIn)]]));
    if (sig) setSheet(false);
  };

  const nxt = h ? nextPayout(h.legs) : null;
  const edgePct = h && h.book > 0 ? h.payout12 / h.book - 1 : null;
  const months = useMemo(() => (h ? monthBuckets(h.legs) : []), [h]);
  const payMonths = months.filter((m) => m.total > 0).length;
  return (
    <QPage
      title="Copy a Portfolio"
      info={
        <>
          <p>{t("Leaders are the largest coupon and share holders, read live from the vault mints.")}</p>
          <p>{t("Copy buys the same coupon mix, scaled to your amount. Coupons can expire at zero if no dividend is paid.")}</p>
        </>
      }
      cta={
        !isLoading && !isError && !h ? (
          <QCta href="/app/autopilot">{t("Build your own mix")}</QCta>
        ) : (
          <QCta disabled={isLoading} onClick={() => { haptic(12); if (isError) window.location.reload(); else setSheet(true); }}>
            {isError ? t("Try again") : h ? `${t("Copy")} ${h.alias}` : t("Loading")}
          </QCta>
        )
      }
    >
      {isLoading && <QLoading label={t("Reading leader wallets")} />}
      {isError && <QError label={t("Copy a Portfolio")} title={t("Leaders are unavailable")} message={t("Leader wallets did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && !h && <QEmpty title={t("No leaders yet")} message={t("Wallets show up here once they hold coupons.")} />}
      {h && (
        <>
          <QHero
            label={<span className="flex items-center gap-2"><WalletAvatar addr={h.wallet} size={24} /><span className="text-ink">{h.alias}</span><span>· #{h.rank} {t("of")} {shown.length}</span></span>}
            aside={
              <a href={solscanAddrUrl(h.wallet)} target="_blank" rel="noreferrer" aria-label={t("View wallet on Solscan")} className="-mr-2 grid h-11 w-11 place-items-center rounded-full text-dim active:bg-surface-3">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
              </a>
            }
            figure={<RollNum value={h.monthly >= 10 ? Math.round(h.monthly) : Number(h.monthly.toFixed(2))} />}
            unit={`/${t("mo")}`}
            sentence={<>{t("Income from")} {usd(h.book, 0)} {t("in coupons")} · {usd(h.holdings, 0)} {t("held")}</>}
          />
          <div>
            <HoldingsLine spark={h.spark} change={h.change7d} />
            <SessionNote session={session} />
          </div>
          <QGroup>
            <QFact k={t("12 month payout")} v={usd(h.payout12, 0)} sub={`${payMonths} ${t("paying months")}`} />
            <QFact k={t("Return if paid")} v={edgePct != null ? `${edgePct >= 0 ? "+" : ""}${pct(edgePct, 0)}` : "-"} sub={t("Payout vs coupon cost")} />
            <QFact k={t("Next payout")} v={nxt ? `${nxt.under} · ${fmtDate(nxt.at)}` : t("No date yet")} />
          </QGroup>
          <QSection title={t("Leaders")} aside={`${shown.length} ${t("live")}`}>
            <QGroup>
              {shown.map((l) => (
                <QRow
                  key={l.wallet}
                  active={l.wallet === h.wallet}
                  onClick={() => { haptic(10); setPick(l.wallet); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  left={<WalletAvatar addr={l.wallet} />}
                  title={l.alias}
                  sub={l.holds.length > 2 ? `${l.holds.slice(0, 2).map((x) => x.under).join(", ")} +${l.holds.length - 2}` : l.holds.map((x) => x.under).join(", ")}
                  value={`${usd(l.monthly)}/${t("mo")}`}
                  valueSub={`${usd(l.holdings, 0)} ${t("held")}`}
                />
              ))}
            </QGroup>
          </QSection>
          <QRisks>
            <p>{t("If no dividend is paid this term, copied coupons expire at zero. You lose what you put in.")}</p>
            <p>{t("This is a one-time copy of today's mix. Later trades by")} {h.alias} {t("are not mirrored.")}</p>
            <p>{t("Each buy accepts at most 1% fewer coupons than quoted, or it fails.")}</p>
          </QRisks>
          <CopySheet leader={h} open={sheet} onClose={() => setSheet(false)} typed={amount} onTyped={setAmount} connected={connected} busy={busy}
            error={v.tx.state === "err" ? v.tx.error ?? null : null} onConfirm={copy} />
        </>
      )}
    </QPage>
  );
}
