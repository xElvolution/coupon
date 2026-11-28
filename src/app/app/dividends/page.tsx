"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { useNow } from "@/components/ui/kit";
import { upcoming } from "@/components/dividends/parts";
import Icon3D from "@/components/v3/Icon3D";
import { Info, Segment } from "@/components/v3/ui";
import { Logo } from "@/components/perps/parts";
import { fmtDate, untilText } from "@/lib/dividends";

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

  const [view, setView] = useState<"upcoming" | "calendar" | "paid">("upcoming");

  return (
    <div className="mx-auto max-w-[760px]">
      <div className="flex flex-col items-center text-center">
        <Icon3D name="calendar" size={84} mode="auto" float />
        <div className="mt-3 flex items-center gap-1 text-[13px] font-medium text-dim">
          Next payout
          <Info title="Dividends">
            <p>Every stock on COUPON that pays a dividend, when it paid, and when it is likely to pay next.</p>
            <p>Collect them by holding a dividend coupon, splitting a stock, or going long a stock perp.</p>
            <p>xStocks pay as extra stock on the ex-date. Amounts per share use today&apos;s price. Est. dates follow each stock&apos;s past rhythm.</p>
          </Info>
        </div>
        {up[0] ? (
          <Link href={`/app/asset/${up[0].a.symbol}`} className="mt-1 flex flex-col items-center">
            <span className="fig text-[46px] font-semibold leading-none text-lime sm:text-[56px]">{untilText(up[0].next.at, now)}</span>
            <span className="mt-2 flex items-center gap-2 text-[14px] font-semibold text-ink"><Logo symbol={up[0].a.symbol} size={22} />{up[0].a.ticker}{up[0].next.kind === "estimated" && <span className="rounded-full bg-white/[0.07] px-1.5 text-[10px] font-bold text-dim">EST.</span>}</span>
          </Link>
        ) : <div className="mt-2 h-14 w-40 animate-pulse rounded-xl bg-white/[0.04]" />}
        <div className="mt-6 flex gap-8 text-center">
          <div><div className="fig text-[20px] font-semibold text-ink">{payers.length}</div><div className="text-[11.5px] text-faint">Paying</div></div>
          <div><div className="fig text-[20px] font-semibold text-lime">{(avg * 100).toFixed(2)}%</div><div className="text-[11.5px] text-faint">Avg. yield</div></div>
          <div><div className="fig text-[20px] font-semibold text-ink">{lastYear}</div><div className="text-[11.5px] text-faint">Paid 12 mo.</div></div>
        </div>
      </div>

      <Segment id="dv-view" value={view} onChange={setView} items={[["upcoming", "Upcoming"], ["calendar", "Calendar"], ["paid", "Paid"]] as const} className="mb-5 mt-8" />

      {view === "upcoming" && (
        <div className="glass rounded-[26px] p-1.5 sm:p-2">
          {up.slice(0, 12).map((u, i) => (
            <motion.div key={u.a.symbol} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
              <Link href={`/app/asset/${u.a.symbol}`} className="flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-white/[0.035]">
                <Logo symbol={u.a.symbol} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] font-semibold text-ink">{u.a.ticker}</span>
                  <span className="block text-[12px] text-faint">{fmtDate(u.next.at)}{u.next.kind === "estimated" ? " · Est." : ""}</span>
                </span>
                <span className="fig text-right">
                  <span className="block text-[15px] font-semibold text-lime">{untilText(u.next.at, now)}</span>
                  <span className="text-[11px] text-faint">{(u.d.yield * 100).toFixed(2)}% / yr</span>
                </span>
              </Link>
            </motion.div>
          ))}
        </div>
      )}

      {view === "calendar" && (
        <div className="glass overflow-hidden rounded-[26px]">
          <div className="flex items-center justify-between px-4 py-3">
            <button onClick={() => setOffset(offset - 1)} aria-label="Previous month" className="grid h-9 w-9 place-items-center rounded-full text-dim hover:bg-white/5 hover:text-ink">‹</button>
            <button onClick={() => setOffset(0)} className="text-[14px] font-semibold text-ink">{month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</button>
            <button onClick={() => setOffset(offset + 1)} aria-label="Next month" className="grid h-9 w-9 place-items-center rounded-full text-dim hover:bg-white/5 hover:text-ink">›</button>
          </div>
          <div className="grid grid-cols-7 px-2 text-center text-[10.5px] text-faint">{["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i} className="py-1">{d}</div>)}</div>
          <AnimatePresence mode="wait">
            <motion.div key={offset} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2 }} className="grid grid-cols-7 gap-1 px-2 pb-2">
              {cells.map((d, i) => {
                const evs = d ? byDay.get(key(d)) ?? [] : [];
                const today = d && key(d) === key(new Date(now));
                const sel = picked && d && key(d) === picked;
                return (
                  <button key={i} disabled={!d} onClick={() => d && setPicked(key(d))} className={`flex min-h-[54px] flex-col items-center rounded-xl p-1 sm:min-h-[70px] ${d ? "hover:bg-white/[0.04]" : ""} ${sel ? "bg-white/[0.07]" : ""}`}>
                    {d && <span className={`fig grid h-6 w-6 place-items-center rounded-full text-[11.5px] ${today ? "bg-lime font-bold text-bg" : "text-dim"}`}>{d.getDate()}</span>}
                    <span className="mt-1 flex flex-wrap justify-center gap-0.5">
                      {evs.slice(0, 3).map((e) => <span key={e.symbol + e.kind} className={`h-1.5 w-1.5 rounded-full ${e.kind === "paid" ? "bg-lime/40" : e.kind === "scheduled" ? "bg-lime" : "border border-lime"}`} />)}
                    </span>
                    {evs[0] && <span className="mt-0.5 hidden truncate text-[9.5px] font-semibold text-lime sm:block">{evs[0].ticker}</span>}
                  </button>
                );
              })}
            </motion.div>
          </AnimatePresence>
          <div className="flex justify-center gap-4 pb-3 text-[10.5px] text-faint">
            <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-lime/40" />Paid</span>
            <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-lime" />Scheduled</span>
            <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full border border-lime" />Est.</span>
          </div>
          {pickedEvents.length > 0 && (
            <div className="border-t border-white/[0.06] p-2">
              {pickedEvents.map((e) => (
                <Link key={e.symbol + e.kind} href={`/app/asset/${e.symbol}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/[0.04]">
                  <Logo symbol={e.symbol} size={26} />
                  <span className="flex-1 text-[13px] text-ink">{e.ticker} <span className="text-faint">{e.kind === "paid" ? "Paid" : e.kind === "scheduled" ? "Scheduled" : "Est."}</span></span>
                  <span className="fig text-[12.5px] text-lime">{e.usd ? `$${e.usd.toFixed(2)}` : ""}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {view === "paid" && (
        <div className="glass rounded-[26px] p-1.5 sm:p-2">
          {events.filter((e) => e.kind === "paid").slice(-14).reverse().map((e) => (
            <Link key={e.symbol + e.at} href={`/app/asset/${e.symbol}`} className="flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-white/[0.035]">
              <Logo symbol={e.symbol} size={34} />
              <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold text-ink">{e.ticker}</span><span className="block text-[12px] text-faint">{fmtDate(e.at, true)}</span></span>
              <span className="fig text-[13.5px] font-semibold text-lime">{e.usd ? `$${e.usd.toFixed(2)}` : "·"}<span className="text-[11px] font-normal text-faint"> / sh</span></span>
            </Link>
          ))}
        </div>
      )}

      {divMkts.length > 0 && (
        <section className="mt-10">
          <div className="mb-3 flex items-center justify-center gap-2"><Icon3D name="orb" size={28} /><h2 className="text-[16px] font-semibold text-ink">Predict a payout</h2></div>
          <div className="glass rounded-[26px] p-1.5 sm:p-2">
            {divMkts.slice(0, 5).map((m) => (
              <Link key={m.spec.market} href={`/app/predictions/${m.spec.market}`} className="flex items-center justify-between gap-3 rounded-2xl px-3 py-3 hover:bg-white/[0.035]">
                <span className="flex min-w-0 items-center gap-2.5"><Logo symbol={m.spec.symbol} size={26} /><span className="truncate text-[13px] text-ink">{m.spec.question}</span></span>
                {m.resolved ? <span className="shrink-0 text-[11.5px] text-dim">{m.winner?.toUpperCase()}</span> : <span className="fig shrink-0 rounded-full bg-up/12 px-2.5 py-1 text-[12px] font-semibold text-up">Yes {Math.round(m.price * 100)}¢</span>}
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
