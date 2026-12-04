"use client";
/** Account health, funding history and the market status strip for the perps terminal. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import type { PerpFunding, PerpMarketLive, PerpsState } from "@/lib/perps/server";
import { perpsTx } from "@/lib/perps/config";
import { CouponGlyph } from "@/components/ui/kit";
import { Portal, fmtUsd, timeAgo } from "./parts";
import type { usePerpsAccount } from "./usePerps";
import { positionView } from "./view";

type Account = ReturnType<typeof usePerpsAccount>;

/** every position is isolated; the block sums them the way Drift's account box does */
export function accountSummary(s: PerpsState, acct: Account) {
  const views = acct.positions.map((p) => positionView(p, s.markets.find((m) => m.market === p.market.toBase58()), s)).filter(Boolean) as NonNullable<ReturnType<typeof positionView>>[];
  const free = acct.balance ?? 0;
  const posEq = views.reduce((a, v) => a + v.equity, 0);
  const used = views.reduce((a, v) => a + v.coll, 0);
  const notional = views.reduce((a, v) => a + v.size, 0);
  const maint = views.reduce((a, v) => a + (v.size * (s.params?.maintBps ?? 0)) / 10_000, 0);
  const upnl = views.reduce((a, v) => a + v.pnl + v.funding, 0);
  // health: how far equity in positions sits above what maintenance needs (100% with no positions)
  const health = views.length ? Math.max(0, Math.min(1, 1 - maint / Math.max(posEq, 1e-9))) : 1;
  const worst = views.length ? Math.min(...views.map((v) => Math.max(0, 1 - (v.size * (s.params?.maintBps ?? 0)) / 10_000 / Math.max(v.equity, 1e-9)))) : 1;
  return { free, posEq, equity: free + posEq, used, notional, maint, upnl, health, worst, lev: free + posEq > 0 ? notional / (free + posEq) : 0, count: views.length };
}

export function AccountHealth({ s, acct }: { s: PerpsState; acct: Account }) {
  const a = accountSummary(s, acct);
  const tone = (h: number) => (h < 0.25 ? "text-down" : h < 0.5 ? "text-warn" : "text-ink");
  return (
    <div className="panel p-3 text-[11.5px]">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] font-semibold text-ink">Account</span>
        <span className="text-[10.5px] text-faint">Isolated per position</span>
      </div>
      <div className="mb-2">
        <div className="flex items-center justify-between"><span className="text-dim">Account health</span><span className={`num text-[13px] font-semibold ${tone(a.health)}`}>{(a.health * 100).toFixed(0)}%</span></div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className={`h-full rounded-full ${a.health < 0.25 ? "bg-down" : a.health < 0.5 ? "bg-warn" : "bg-up"}`} style={{ width: `${a.health * 100}%` }} /></div>
      </div>
      <div className="num space-y-1.5">
        {([
          ["Equity", fmtUsd(a.equity)],
          ["Available to trade", fmtUsd(a.free)],
          ["Margin used", fmtUsd(a.used)],
          ["Maintenance margin", fmtUsd(a.maint)],
          ["Unrealized PnL", <span key="u" className={a.upnl >= 0 ? "text-up" : "text-down"}>{fmtUsd(a.upnl)}</span>],
          ["Account leverage", `${a.lev.toFixed(2)}x`],
          ...(a.count > 1 ? [["Weakest position health", <span key="w" className={tone(a.worst)}>{(a.worst * 100).toFixed(0)}%</span>]] : []),
        ] as [string, React.ReactNode][]).map(([k, v]) => <div key={k} className="flex items-center justify-between gap-3"><span className="text-dim">{k}</span><span className="text-right text-ink">{v}</span></div>)}
      </div>
    </div>
  );
}

/** settlements of funding and dividend carry on your positions, plus each market's accruals and dividend bookings */
export function FundingHistory({ s, acct }: { s: PerpsState; acct: Account }) {
  const [view, setView] = useState<"mine" | "market">("mine");
  const owner = acct.owner?.toBase58();
  const rows = (s.funding ?? []) as PerpFunding[];
  const mine = rows.filter((r) => r.kind === "settled" && r.owner === owner);
  const market = rows.filter((r) => r.kind !== "settled");
  const open = acct.positions.map((p) => ({ p, m: s.markets.find((x) => x.market === p.market.toBase58()) })).filter((x): x is { p: typeof x.p; m: PerpMarketLive } => !!x.m);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between px-1 text-[11px]">
        <div className="flex rounded-md border border-line-2 p-0.5">
          <button onClick={() => setView("mine")} className={`rounded px-2 py-0.5 ${view === "mine" ? "bg-surface-3 text-ink" : "text-dim"}`}>Your positions</button>
          <button onClick={() => setView("market")} className={`rounded px-2 py-0.5 ${view === "market" ? "bg-surface-3 text-ink" : "text-dim"}`}>Markets</button>
        </div>
        <span className="text-faint">Recent program transactions</span>
      </div>
      {view === "mine" ? (
        <div className="space-y-1">
          {open.map(({ p, m }) => {
            const v = positionView(p, m, s);
            if (!v) return null;
            const rate = p.side === 0 ? m.fundingLongHour : m.fundingShortHour;
            return (
              <div key={p.address.toBase58()} className="num grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-lg bg-surface-2 px-2 py-1.5 text-[11px]">
                <span className="text-ink">{m.symbol} {p.side === 0 ? "long" : "short"} <span className="text-faint">accruing, settles on the next change</span></span>
                <span className={rate >= 0 ? "text-up" : "text-down"}>{(rate * 100).toFixed(4)}%/h</span>
                <span className={`w-20 text-right ${v.funding >= 0 ? "text-up" : "text-down"}`}>{v.funding >= 0 ? "+" : "-"}{fmtUsd(Math.abs(v.funding), 4)}</span>
              </div>
            );
          })}
          {mine.map((r) => (
            <a key={`${r.sig}:${r.side}:${r.amount}`} href={perpsTx(r.sig)} target="_blank" rel="noreferrer" className="num grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-[11px] hover:bg-surface-2">
              <span className="text-ink">{r.symbol} {r.side} <span className="text-faint">settled</span></span>
              <span className={(r.amount ?? 0) >= 0 ? "text-up" : "text-down"}>{(r.amount ?? 0) >= 0 ? "received" : "paid"} {fmtUsd(Math.abs(r.amount ?? 0), 4)}</span>
              <span className="w-12 text-right text-faint">{timeAgo(r.ts)}</span>
            </a>
          ))}
          {!open.length && !mine.length && <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-line text-xs text-dim">No funding yet. It accrues on open positions and settles when you add, reduce or close.</div>}
        </div>
      ) : (
        <div className="space-y-1">
          {market.slice(0, 60).map((r) => (
            <a key={`${r.sig}:${r.kind}`} href={perpsTx(r.sig)} target="_blank" rel="noreferrer" className="num grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-[11px] hover:bg-surface-2">
              <span className="flex items-center gap-1.5 text-ink">{r.kind === "dividend" && <CouponGlyph size={12} />}{r.symbol} {r.kind === "dividend" ? "dividend booked" : "funding accrued"}</span>
              <span className="text-dim">per $1k: long <span className={(r.longPer1k ?? 0) >= 0 ? "text-up" : "text-down"}>{fmtUsd(r.longPer1k ?? 0, 4)}</span> · short <span className={(r.shortPer1k ?? 0) >= 0 ? "text-up" : "text-down"}>{fmtUsd(r.shortPer1k ?? 0, 4)}</span></span>
              <span className="w-12 text-right text-faint">{timeAgo(r.ts)}</span>
            </a>
          ))}
          {!market.length && <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-line text-xs text-dim">No funding accruals in the recent transactions.</div>}
        </div>
      )}
    </div>
  );
}

/** oracle freshness, keeper activity and the RPC read, so a stale screen is obvious */
export function MarketStatus({ s, m }: { s: PerpsState; m: PerpMarketLive }) {
  const age = Math.max(0, Math.floor(Date.now() / 1000 - m.publishTime));
  const maxAge = s.params?.maxAge ?? 60;
  const keeperTs = Math.max(0, ...[...(s.funding ?? []).filter((f) => f.kind === "accrued").map((f) => f.ts), ...s.trades.filter((t) => t.signer === s.keeper).map((t) => t.ts)]);
  const keeperAge = keeperTs ? Math.floor(Date.now() / 1000 - keeperTs) : null;
  const dot = (ok: boolean) => <span className={`inline-block h-1.5 w-1.5 rounded-full ${ok ? "bg-up" : "bg-warn"}`} />;
  return (
    <div className="num flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[10.5px] text-dim">
      <span className="flex items-center gap-1.5">{dot(age <= maxAge)}Pyth {age}s ago{age > maxAge ? ", trading paused until it updates" : ""}</span>
      <span className="flex items-center gap-1.5">{dot(keeperAge != null && keeperAge < 1800)}Keeper {keeperAge == null ? "no recent activity" : `active ${timeAgo(keeperTs)} ago`}</span>
      <span className="flex items-center gap-1.5">{dot(s.live)}RPC {s.live ? `live, ${s.cluster}` : "reconnecting"}</span>
      <Link href="/app/whats-new" className="ml-auto text-lime hover:underline">What&apos;s new</Link>
    </div>
  );
}

const NEWS_KEY = "coupon.whatsnew.seen";
export const NEWS_VERSION = "2026-12-orders";
/** one toast per release, linking to the release notes */
export function WhatsNewToast() {
  const [show, setShow] = useState(false);
  useEffect(() => { try { if (localStorage.getItem(NEWS_KEY) !== NEWS_VERSION) setShow(true); } catch { /* none */ } }, []);
  const done = () => { setShow(false); try { localStorage.setItem(NEWS_KEY, NEWS_VERSION); } catch { /* none */ } };
  return (
    <Portal>
      <AnimatePresence>
        {show && (
          <motion.div initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 16, opacity: 0 }} className="fixed inset-x-0 bottom-[calc(140px+env(safe-area-inset-bottom))] z-[94] mx-auto max-w-[420px] px-3 lg:bottom-6 lg:left-auto lg:right-6 lg:mx-0">
            <div className="flex items-start gap-2.5 rounded-2xl border border-line-2 bg-surface p-3 shadow-lg">
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-lime" />
              <span className="min-w-0 flex-1 text-[12px] leading-snug text-dim"><span className="block text-[13px] font-semibold text-ink">New order types</span>Partial and trailing stops, close by limit, reverse, scaled limits and a max slippage setting.</span>
              <Link href="/app/whats-new" onClick={done} className="shrink-0 text-[12px] font-semibold text-lime">See</Link>
              <button onClick={done} aria-label="Dismiss what's new" className="text-faint hover:text-ink">✕</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

