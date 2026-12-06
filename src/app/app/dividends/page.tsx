"use client";
import { Info } from "@/components/v3/ui";
import Link from "next/link";
import { NetGrid } from "@/components/ui/NetGrid";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { CouponGlyph, Src, useNow } from "@/components/ui/kit";
import { NextPayouts, upcoming } from "@/components/dividends/parts";
import { Logo } from "@/components/perps/parts";
import { fmtDate, untilText } from "@/lib/dividends";
import { DividendAlerts } from "@/components/alerts/DividendAlerts";

type Ev = { at: number; symbol: string; ticker: string; kind: "paid" | "scheduled" | "estimated"; pct: number | null; usd: number | null };

export default function DividendsPage() {
  const { assets } = useUniverse();
  const { markets } = usePredictMarkets();
  const now = useNow(60_000);
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);

  const events = useMemo(() => {
    const out: Ev[] = [];
    for (const a of assets) {
      if (!a.div) continue;
      for (const e of a.div.events) out.push({ at: e.at, symbol: a.symbol, ticker: a.ticker, kind: "paid", pct: e.pct, usd: e.perShare });
      if (a.div.next) out.push({ at: a.div.next.at, symbol: a.symbol, ticker: a.ticker, kind: a.div.next.kind, pct: a.div.next.pct, usd: a.price && a.div.next.pct ? a.price * a.div.next.pct : null });
    }
    return out.sort((x, y) => x.at - y.at);
  }, [assets]);

  const base = new Date(now);
  const month = new Date(base.getFullYear(), base.getMonth() + offset, 1);
  const startDay = month.getDay();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const byDay = new Map<string, Ev[]>();
  for (const e of events) { const k = key(new Date(e.at)); byDay.set(k, [...(byDay.get(k) ?? []), e]); }
  const cells = Array.from({ length: Math.ceil((startDay + days) / 7) * 7 }, (_, i) => { const d = i - startDay + 1; return d >= 1 && d <= days ? new Date(month.getFullYear(), month.getMonth(), d) : null; });

  const payers = assets.filter((a) => a.div?.payer);
  const avg = payers.length ? payers.reduce((s, a) => s + a.div!.yield, 0) / payers.length : 0;
  const lastYear = events.filter((e) => e.kind === "paid" && now - e.at < 365 * 864e5).length;
  const up = upcoming(assets);
  const divMkts = (markets ?? []).filter((m) => m.spec.kind === "dividend");
  const pickedEvents = picked ? byDay.get(picked) ?? [] : [];

  return (
    <div className="space-y-3">
      <div className="stoq-hero on-dark relative overflow-hidden rounded-[28px] p-5">
        <NetGrid />
        <div className="relative">
        <div className="flex items-center gap-1.5 text-[14px] text-dim"><CouponGlyph size={13} className="text-lime" /> Dividends</div>
        <h1 className="mt-3 text-[30px] font-semibold leading-[1.08] tracking-[-0.04em] text-ink sm:text-[38px]">{up[0] ? <>Next payout in <span className="text-lime">{untilText(up[0].next.at, now)}</span> from {up[0].a.ticker}</> : "Get paid when your stocks pay"}</h1>
        <div className="mt-1.5 flex items-center gap-1 text-[13px] text-dim">Every dividend, past and next<Info title="Dividends" size={15}><p>Every stock on Stoq that pays a dividend, when it paid, and when it is likely to pay next.</p><p>Collect them by holding a dividend coupon, splitting a stock, or going long a stock perp.</p></Info></div>
        <div className="mt-5 grid max-w-xl grid-cols-3 gap-2">
          <div className="rounded-[16px] bg-white/[0.06] px-3 py-2.5"><div className="text-[11.5px] text-dim">Stocks paying</div><div className="num mt-1 text-[20px] font-semibold text-ink">{payers.length}</div></div>
          <div className="rounded-[16px] bg-white/[0.06] px-3 py-2.5"><div className="text-[11.5px] text-dim">Average yield</div><div className="num mt-1 text-[20px] font-semibold text-lime">{(avg * 100).toFixed(2)}%</div></div>
          <div className="rounded-[16px] bg-white/[0.06] px-3 py-2.5"><div className="text-[11.5px] text-dim">Payouts, 12m</div><div className="num mt-1 text-[20px] font-semibold text-ink">{lastYear}</div></div>
        </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="panel overflow-hidden">
          <div className="panel-h">
            <span className="text-[14px] font-semibold text-ink">{month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
            <span className="flex items-center gap-1">
              <button onClick={() => setOffset(offset - 1)} className="h-8 w-8 rounded-full bg-surface-3 text-ink">‹</button>
              <button onClick={() => setOffset(0)} className="h-8 rounded-full bg-ink px-3 text-[12px] font-semibold text-bg">Today</button>
              <button onClick={() => setOffset(offset + 1)} className="h-8 w-8 rounded-full bg-surface-3 text-ink">›</button>
            </span>
          </div>
          <div className="grid grid-cols-7 border-b border-line text-center text-[10.5px] text-faint">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="py-1.5">{d}</div>)}</div>
          <AnimatePresence mode="wait">
            <motion.div key={offset} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2 }} className="grid grid-cols-7">
              {cells.map((d, i) => {
                const evs = d ? byDay.get(key(d)) ?? [] : [];
                const today = d && key(d) === key(new Date(now));
                return (
                  <button key={i} disabled={!d} aria-pressed={!!(picked && d && key(d) === picked)} onClick={() => d && setPicked(key(d))} className={`min-h-[64px] border-b border-r border-line p-1 text-left align-top sm:min-h-[84px] ${d ? "hover:bg-surface-2/60" : "bg-bg/30"} ${picked && d && key(d) === picked ? "bg-surface-2" : ""}`}>
                    {d && <div className={`num text-[11px] ${today ? "inline-grid h-5 w-5 place-items-center rounded-full bg-lime font-bold text-white" : "text-dim"}`}>{d.getDate()}</div>}
                    <div className="mt-0.5 space-y-0.5">
                      {evs.slice(0, 3).map((e) => (
                        <div key={e.symbol + e.kind} className={`truncate rounded px-1 text-[9.5px] font-semibold sm:text-[10.5px] ${e.kind === "paid" ? "bg-lime/15 text-lime" : e.kind === "scheduled" ? "bg-lime text-white" : "border border-dashed border-lime/50 text-lime"}`}>{e.ticker}</div>
                      ))}
                      {evs.length > 3 && <div className="text-[9px] text-faint">+{evs.length - 3}</div>}
                    </div>
                  </button>
                );
              })}
            </motion.div>
          </AnimatePresence>
          <div className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-[10.5px] text-dim">
            <span className="flex items-center gap-1"><span className="h-2.5 w-4 rounded bg-lime/15" />Paid (on chain)</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-4 rounded bg-lime" />Scheduled on chain</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-4 rounded border border-dashed border-lime/50" />Estimate from past rhythm</span>
          </div>
          {pickedEvents.length > 0 && (
            <div className="border-t border-line p-3">
              {pickedEvents.map((e) => (
                <Link key={e.symbol + e.kind} href={`/app/asset/${e.symbol}`} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
                  <Logo symbol={e.symbol} size={26} />
                  <span className="flex-1 text-[13px] text-ink">{e.ticker} <span className="text-dim">· {e.kind === "paid" ? "paid" : e.kind === "scheduled" ? "scheduled" : "expected (estimate)"} {fmtDate(e.at, true)}</span></span>
                  <span className="num text-[12.5px] text-lime">{e.usd ? `≈ $${e.usd.toFixed(2)}/share` : ""}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-3">
          <NextPayouts assets={assets} limit={8} title="Coming up" />
          <DividendAlerts assets={assets} />
          {divMkts.length > 0 && (
            <div className="panel overflow-hidden">
              <div className="panel-h"><span className="text-[13px] font-semibold text-ink">Dividend markets</span><Link href="/app/predictions?f=dividend" className="text-[11px] text-dim hover:text-lime">All ›</Link></div>
              {divMkts.slice(0, 6).map((m) => (
                <Link key={m.spec.market} href={`/app/predictions/${m.spec.market}`} className="flex items-center justify-between gap-3 border-b border-line px-3 py-2.5 last:border-0 hover:bg-surface-2/60">
                  <span className="flex min-w-0 items-center gap-2"><Logo symbol={m.spec.symbol} size={22} /><span className="truncate text-[12.5px] text-ink">{m.spec.question}</span></span>
                  {m.resolved ? <span className="shrink-0 text-[11px] text-dim">Settled {m.winner?.toUpperCase()}</span> : <span className="num shrink-0 rounded-full bg-up/12 px-2.5 py-1 text-[12px] font-semibold text-up">Yes {Math.round(m.price * 100)}¢</span>}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="panel overflow-hidden">
        <div className="panel-h"><span className="text-[13px] font-semibold text-ink">Recent payouts</span><Src>On chain history, Solana mainnet</Src></div>
        {events.filter((e) => e.kind === "paid").slice(-12).reverse().map((e) => (
          <Link key={e.symbol + e.at} href={`/app/asset/${e.symbol}`} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 border-b border-line px-3 py-2.5 last:border-0 hover:bg-surface-2/60">
            <span className="flex items-center gap-2.5"><Logo symbol={e.symbol} size={36} /><span className="text-[15px] font-semibold text-ink">{e.ticker}</span></span>
            <span className="num text-[12px] text-dim">{fmtDate(e.at, true)}</span>
            <span className="num w-[110px] text-right text-[12.5px] text-lime">{e.usd ? `≈ $${e.usd.toFixed(2)}/share` : "·"}</span>
          </Link>
        ))}
        <div className="flex justify-end px-3 py-2"><Info title="About amounts" size={15}><p>Amounts per share use today’s price. xStocks pay dividends as extra stock on the ex-date, so there is no separate pay date.</p></Info></div>
      </div>
    </div>
  );
}
