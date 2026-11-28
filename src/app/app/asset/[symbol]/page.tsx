"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { useMarkets } from "@/components/useMarkets";
import { Star, useNow, useWatchlist } from "@/components/ui/kit";
import { fmtPct, fmtPrice } from "@/components/ui/MarketList";
import { Logo, Portal } from "@/components/perps/parts";
import Icon3D, { type Icon3DName } from "@/components/v3/Icon3D";
import { Fact, Info, Sheet } from "@/components/v3/ui";
import { CandleChart } from "@/components/perps/CandleChart";
import { TFS, useCandles, type Tf } from "@/components/perps/useCandles";
import { fmtDate, untilText, type DivInfo } from "@/lib/dividends";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";

function DividendHero({ d, ticker }: { d: DivInfo; ticker: string }) {
  const now = useNow(30_000);
  const { get } = useMarkets();
  const m = get(d.x);
  if (!d.payer)
    return (
      <div className="glass flex flex-col items-center rounded-[26px] px-5 py-6 text-center">
        <Icon3D name="calendar" size={44} />
        <div className="mt-2 text-[14px] font-semibold text-ink">No dividend yet</div>
        <div className="mt-1 text-[12.5px] text-faint">Booked automatically if {ticker} starts paying</div>
      </div>
    );
  const max = Math.max(...d.events.map((e) => e.pct), 1e-9);
  return (
    <div className="glass lime-glow overflow-hidden rounded-[26px]">
      <div className="flex flex-col items-center px-5 pt-5 text-center">
        <div className="flex items-center gap-1 text-[12.5px] font-semibold text-lime">
          <Icon3D name="calendar" size={22} mode="still" />Next dividend
          <Info title={`${ticker} dividends`} size={14}>
            <p>{d.next?.kind === "scheduled" ? "Scheduled on chain." : `Estimated: ${ticker} usually pays every ${d.cadenceDays ?? "·"} days.`} xStocks pay as more stock per token on the ex-date.</p>
            <div className="text-[12.5px]">
              <Fact k="Multiplier (mainnet)" v={d.multiplier?.toFixed(6) ?? "·"} />
              <Fact k="Source" v={d.source === "xstocks-api" ? "xStocks API + mint" : "Chain"} />
              {m?.mint && <Fact k="Mint" v={`${m.mint.slice(0, 4)}…${m.mint.slice(-4)}`} />}
              {d.events.slice().reverse().slice(0, 6).map((e) => <Fact key={e.at} k={fmtDate(e.at, true)} v={`+${(e.pct * 100).toFixed(3)}%`} />)}
            </div>
            <Link href={`/app/replay?x=${d.x}`} className="inline-block text-lime">Replay on chain</Link>
          </Info>
        </div>
        {d.next ? (
          <>
            <div className="fig mt-1 text-[38px] font-semibold leading-none text-lime">{untilText(d.next.at, now)}</div>
            <div className="mt-1.5 text-[12px] text-faint">{fmtDate(d.next.at, true)}{d.next.kind === "estimated" ? " · Est." : ""}</div>
          </>
        ) : <div className="mt-2 text-[18px] font-semibold text-ink">Pays dividends</div>}
      </div>
      <div className="mt-4 grid grid-cols-3 border-y border-dashed border-white/10 py-3 text-center">
        <div><div className="fig text-[15px] font-semibold text-ink">{d.last?.perShare ? `$${d.last.perShare.toFixed(2)}` : "·"}</div><div className="text-[10.5px] text-faint">Last</div></div>
        <div><div className="fig text-[15px] font-semibold text-lime">{(d.yield * 100).toFixed(2)}%</div><div className="text-[10.5px] text-faint">Yield</div></div>
        <div><div className="fig text-[15px] font-semibold text-ink">{d.cadenceDays ? (d.cadenceDays < 45 ? "Monthly" : d.cadenceDays < 120 ? "Quarterly" : "Yearly") : "·"}</div><div className="text-[10.5px] text-faint">Rhythm</div></div>
      </div>
      <div className="px-5 py-4">
        <div className="flex h-14 items-end gap-1.5">
          {d.events.map((e, i) => (
            <div key={e.at} className="group flex h-full flex-1 flex-col items-center justify-end" title={`${fmtDate(e.at, true)} · +${(e.pct * 100).toFixed(3)}%`}>
              <motion.div initial={{ height: 0 }} animate={{ height: `${Math.max(8, (e.pct / max) * 100)}%` }} transition={{ delay: i * 0.05, type: "spring", stiffness: 220, damping: 24 }} className="w-full max-w-[24px] rounded-t-[6px] bg-lime/60 group-hover:bg-lime" />
            </div>
          ))}
          {d.next && <div className="flex h-full flex-1 flex-col items-center justify-end"><div className="h-[60%] w-full max-w-[24px] rounded-t-[6px] border border-dashed border-lime/60" /></div>}
        </div>
      </div>
    </div>
  );
}

export default function AssetPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = use(params);
  const router = useRouter();
  const { assets } = useUniverse();
  const { markets } = usePredictMarkets();
  const w = useWatchlist();
  const a = assets.find((x) => x.symbol === symbol);
  const [tf, setTf] = useState<Tf>("1h");
  const { rows, source } = useCandles(symbol, tf);
  const [sheet, setSheet] = useState<null | "buy" | "sell">(null);
  if (!a) return <div className="space-y-4">{[160, 320, 200].map((h, i) => <div key={i} className="glass animate-pulse rounded-[26px]" style={{ height: h }} />)}</div>;
  const stock = a.kind === "stock";
  const divMkts = (markets ?? []).filter((m) => m.spec.symbol === a.symbol && m.spec.kind === "dividend" && !m.resolved);
  const ch = a.change24h;

  const actions = stock ? (
    <div className="grid grid-cols-2 gap-2">
      <motion.button whileTap={{ scale: 0.96 }} onClick={() => setSheet("buy")} className="h-12 rounded-2xl bg-up text-[15px] font-bold text-bg shadow-[0_12px_30px_-10px_rgba(43,217,160,0.7)]">Buy</motion.button>
      <motion.button whileTap={{ scale: 0.96 }} onClick={() => setSheet("sell")} className="h-12 rounded-2xl bg-down text-[15px] font-bold text-white shadow-[0_12px_30px_-10px_rgba(255,90,110,0.7)]">Sell</motion.button>
    </div>
  ) : (
    <div className="grid grid-cols-2 gap-2">
      <button disabled={!a.perpLive} onClick={() => router.push(`/app/perps?m=${a.symbol}`)} className="h-12 rounded-2xl bg-up text-[15px] font-bold text-bg disabled:bg-white/[0.06] disabled:text-faint">Long</button>
      <button disabled={!a.perpLive} onClick={() => router.push(`/app/perps?m=${a.symbol}`)} className="h-12 rounded-2xl bg-down text-[15px] font-bold text-white disabled:bg-white/[0.06] disabled:text-faint">Short</button>
    </div>
  );

  return (
    <div className="pb-24 md:pb-0">
      <div className="relative flex flex-col items-center text-center">
        <button onClick={() => router.back()} aria-label="Back" className="glass absolute left-0 top-0 grid h-11 w-11 place-items-center rounded-full text-dim hover:text-ink">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <span className="absolute right-0 top-0 glass grid h-11 w-11 place-items-center rounded-full"><Star on={w.has(a.symbol)} onClick={() => w.toggle(a.symbol)} size={18} /></span>
        <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}><Logo symbol={a.symbol} size={56} /></motion.div>
        <div className="mt-2 flex items-center gap-1 text-[15px] font-semibold text-ink">
          {a.ticker}
          <Info title={a.name} size={14}><p>Price from {a.priceSource}.</p><p>{stock ? "US stock hours apply; the token trades on chain around the clock." : "Crypto trades 24/7."}</p></Info>
        </div>
        <div className="text-[12px] text-faint">{a.name}</div>
        <div className="fig mt-3 text-[42px] font-semibold leading-none text-ink sm:text-[50px]">{fmtPrice(a.price)}</div>
        <span className={`fig mt-2 rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold ${ch == null ? "bg-white/5 text-faint" : ch >= 0 ? "bg-up/12 text-up" : "bg-down/12 text-down"}`}>{fmtPct(ch)}</span>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <div className="glass overflow-hidden rounded-[28px]">
            <div className="flex justify-center gap-1 pt-3">{TFS.map((t) => <button key={t} onClick={() => setTf(t)} className={`fig h-8 rounded-full px-3 text-[12px] font-semibold ${tf === t ? "bg-white/10 text-ink" : "text-faint hover:text-ink"}`}>{t}</button>)}</div>
            <div className="px-3 pb-2">{rows && rows.length > 1 ? <CandleChart candles={rows} symbol={a.symbol} source={source} /> : <div className="flex h-[300px] items-center justify-center text-xs text-dim">{rows ? "No chart data" : "Loading"}</div>}</div>
          </div>
          {!stock && !a.perpLive && <div className="mt-3 text-center text-[12.5px] text-faint">Perp opens soon</div>}
        </div>
        <div className="space-y-4">
          {a.div && <DividendHero d={a.div} ticker={a.ticker} />}
          {divMkts.length > 0 && (
            <div className="glass rounded-[26px] p-1.5">
              <div className="flex items-center justify-center gap-1.5 py-2 text-[13px] font-semibold text-ink"><Icon3D name="orb" size={22} mode="still" />Will {a.ticker} pay?</div>
              {divMkts.map((m) => (
                <Link key={m.spec.market} href={`/app/predictions/${m.spec.market}`} className="flex items-center justify-between gap-3 rounded-2xl px-3 py-2.5 hover:bg-white/[0.035]">
                  <span className="text-[12.5px] text-ink">{m.spec.question}</span>
                  <span className="fig shrink-0 rounded-full bg-up/12 px-2.5 py-1 text-[12px] font-semibold text-up">Yes {Math.round(m.price * 100)}¢</span>
                </Link>
              ))}
            </div>
          )}
          <div className="hidden md:block">{actions}</div>
        </div>
      </div>

      <Portal><div className="above-dock fixed inset-x-4 z-40 mx-auto max-w-[440px] md:hidden">{actions}</div></Portal>

      <Sheet open={!!sheet} onClose={() => setSheet(null)} title={sheet === "buy" ? `Buy ${a.ticker}` : `Sell ${a.ticker}`}>
        <div className="space-y-2">
          {(sheet === "buy"
            ? [
                ["Dividend coupon", "Every dividend, 12 months", `/app/trade?x=${a.symbol}&side=buy&kind=d`, "ticket"],
                ["Price share", "Price only, cheaper", `/app/trade?x=${a.symbol}&side=buy&kind=p`, "chart"],
                ["Long perp", "Up to 20x · Soon", `/app/perps?m=${a.symbol}`, "bolt"],
              ]
            : [
                ["Sell coupon", "Cash out dividends today", `/app/trade?x=${a.symbol}&side=sell&kind=d`, "ticket"],
                ["Sell share", "Keep the dividends", `/app/trade?x=${a.symbol}&side=sell&kind=p`, "chart"],
                ["Short perp", "Bet on a fall · Soon", `/app/perps?m=${a.symbol}`, "bolt"],
              ]
          ).map(([t, d, h, ico]) => (
            <Link key={t} href={h} className="flex items-center gap-3 rounded-2xl bg-white/[0.035] p-3 hover:bg-white/[0.06]">
              <Icon3D name={ico as Icon3DName} size={40} />
              <span className="flex-1"><span className="block text-[14px] font-semibold text-ink">{t}</span><span className="block text-[12px] text-faint">{d}</span></span>
              <span className="text-lime">›</span>
            </Link>
          ))}
        </div>
      </Sheet>
    </div>
  );
}
