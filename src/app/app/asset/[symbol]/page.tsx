"use client";
import Link from "next/link";
import { NetGrid } from "@/components/ui/NetGrid";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { useMarkets } from "@/components/useMarkets";
import { AssetChip, CouponGlyph, HoursChip, Src, Star, useNow, useWatchlist } from "@/components/ui/kit";
import { fmtPct, fmtPrice } from "@/components/ui/MarketList";
import { BottomSheet, Logo } from "@/components/perps/parts";
import SpotBuy from "@/components/ui/SpotBuy";
import { useI18n } from "@/lib/i18n";
import { CandleChart } from "@/components/perps/CandleChart";
import { TFS, useCandles, type Tf } from "@/components/perps/useCandles";
import { fmtDate, untilText, type DivInfo } from "@/lib/dividends";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { PriceBand } from "@/components/studio/ui";
import { priceStatus } from "@/lib/studio/band";

function DividendHero({ d, ticker }: { d: DivInfo; ticker: string }) {
  const now = useNow(30_000);
  const [tech, setTech] = useState(false);
  const { get } = useMarkets();
  const m = get(d.x);
  if (!d.payer)
    return (
      <div className="panel p-4">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink"><span className="text-faint"><CouponGlyph size={13} /></span>Dividends</div>
        <p className="mt-2 text-[13px] text-dim">{ticker} has not paid a dividend since its token launched. If it starts paying, COUPON books it automatically.</p>
      </div>
    );
  const max = Math.max(...d.events.map((e) => e.pct), 1e-9);
  return (
    <div className="coupon-hero on-dark relative overflow-hidden rounded-[28px]">
      <NetGrid />
      <div className="relative p-5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[14px] text-dim"><CouponGlyph size={13} className="text-lime" /> Earn dividends</span>
          <span className="num rounded-full bg-white/10 px-2.5 py-1 text-[11.5px] text-ink">{(d.yield * 100).toFixed(2)}% a year</span>
        </div>
        {d.next ? (
          <>
            <div className="mt-3 text-[30px] font-semibold leading-[1.08] tracking-[-0.04em] text-ink sm:text-[34px]">Next payout in <span className="text-lime">{untilText(d.next.at, now)}</span></div>
            <div className="mt-1 text-[12.5px] text-dim">Around {fmtDate(d.next.at, true)} · {d.next.kind === "scheduled" ? "scheduled on chain" : `estimate, ${ticker} usually pays every ${d.cadenceDays} days`}</div>
          </>
        ) : <div className="mt-2 text-[20px] font-semibold text-ink">Pays dividends</div>}

        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-[16px] bg-white/[0.06] px-3 py-2.5"><div className="text-[11.5px] text-dim">Last payout</div><div className="num mt-1 text-[15px] font-semibold text-ink">{d.last?.perShare ? `$${d.last.perShare.toFixed(2)}` : "·"}</div><div className="text-[10.5px] text-faint">{d.last ? fmtDate(d.last.at) : ""} per share</div></div>
          <div className="rounded-[16px] bg-white/[0.06] px-3 py-2.5"><div className="text-[11.5px] text-dim">Per year</div><div className="num mt-1 text-[15px] font-semibold text-lime">{d.perYearUsd ? `$${d.perYearUsd.toFixed(2)}` : "·"}</div><div className="text-[10.5px] text-faint">per share, last 12m</div></div>
          <div className="rounded-[16px] bg-white/[0.06] px-3 py-2.5"><div className="text-[11.5px] text-dim">How often</div><div className="num mt-1 text-[15px] font-semibold text-ink">{d.cadenceDays ? (d.cadenceDays < 45 ? "Monthly" : d.cadenceDays < 120 ? "Quarterly" : "Yearly") : "·"}</div><div className="text-[10.5px] text-faint">{d.events.length} payouts on chain</div></div>
        </div>

        <div className="mt-4">
          <div className="lbl mb-1.5">Payout history</div>
          <div className="flex h-16 items-end gap-1.5">
            {d.events.map((e, i) => (
              <div key={e.at} className="group relative flex flex-1 flex-col items-center justify-end" title={`${fmtDate(e.at, true)} · +${(e.pct * 100).toFixed(3)}%`}>
                <motion.div initial={{ height: 0 }} animate={{ height: `${Math.max(8, (e.pct / max) * 100)}%` }} transition={{ delay: i * 0.05, type: "spring", stiffness: 220, damping: 24 }} className="w-full max-w-[28px] rounded-t-[4px] bg-lime/70 group-hover:bg-lime" />
              </div>
            ))}
            {d.next && <div className="flex flex-1 flex-col items-center justify-end"><div className="h-[60%] w-full max-w-[28px] rounded-t-[4px] border border-dashed border-lime/60" /></div>}
          </div>
          <div className="mt-1 flex gap-1.5">
            {d.events.map((e) => <span key={e.at} className="num flex-1 text-center text-[9px] text-faint">{new Date(e.at).toLocaleDateString("en-US", { month: "short" })}</span>)}
            {d.next && <span className="num flex-1 text-center text-[9px] text-lime">next</span>}
          </div>
        </div>
      </div>
      <div className="relative border-t border-white/[0.07] bg-white/[0.03] px-5 py-4">
        <div className="text-[12px] font-semibold text-ink">Ways to collect it on COUPON</div>
        <div className="mt-2 grid gap-1.5 text-[12.5px]">
          <Link href={`/app/trade?x=${d.x}&side=buy&kind=d`} className="flex items-center justify-between rounded-[16px] bg-white/[0.06] px-3.5 py-2.5"><span><span className="text-ink">Dividend coupon</span> <span className="text-dim">· every payout for 12 months, without buying the stock</span></span><span className="text-lime">›</span></Link>
          <Link href={`/app/split?x=${d.x}`} className="flex items-center justify-between rounded-[16px] bg-white/[0.06] px-3.5 py-2.5"><span><span className="text-ink">Split</span> <span className="text-dim">· keep the dividends, sell the price part</span></span><span className="text-lime">›</span></Link>
          <Link href={`/app/perps?m=${d.x}`} className="flex items-center justify-between rounded-[16px] bg-white/[0.06] px-3.5 py-2.5"><span><span className="text-ink">Long perp</span> <span className="text-dim">· longs get each payout, opening soon</span></span><span className="text-lime">›</span></Link>
        </div>
        <button onClick={() => setTech((x) => !x)} className="mt-3 text-[11px] text-dim hover:text-ink">{tech ? "Hide" : "Show"} technical details</button>
        <AnimatePresence>
          {tech && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <div className="num mt-2 space-y-1 text-[11px] text-dim">
                <div>Paid as more stock per token: the Token-2022 multiplier is {d.multiplier?.toFixed(6) ?? "·"} (mainnet).</div>
                <div>History source: {d.source === "xstocks-api" ? "xStocks API, checked against the mint" : "chain only"}. Mint {m?.mint.slice(0, 6)}…{m?.mint.slice(-4)}.</div>
                {d.events.slice().reverse().map((e) => <div key={e.at}>{fmtDate(e.at, true)} · +{(e.pct * 100).toFixed(4)}% stock per token{e.steps > 1 ? ` (${e.steps} steps)` : ""}</div>)}
                <Link href={`/app/replay?x=${d.x}`} className="inline-block text-lime">Replay it on chain ›</Link>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

export default function AssetPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { t } = useI18n();
  const { symbol } = use(params);
  const router = useRouter();
  const { assets } = useUniverse();
  const { markets } = usePredictMarkets();
  const { get } = useMarkets();
  const w = useWatchlist();
  const a = assets.find((x) => x.symbol === symbol);
  const snap = a ? get(a.symbol) : undefined;
  const [tf, setTf] = useState<Tf>("1h");
  const { rows, source } = useCandles(symbol, tf);
  const [sheet, setSheet] = useState<null | "buy" | "sell" | "spot">(null);
  const [spotSide, setSpotSide] = useState<"buy" | "sell">("buy");
  const [spotFrom, setSpotFrom] = useState<null | "buy" | "sell">(null);
  if (!a) return <div className="space-y-3">{[60, 320, 200].map((h, i) => <div key={i} className="animate-pulse rounded-2xl bg-surface" style={{ height: h }} />)}</div>;
  const stock = a.kind === "stock";
  const divMkts = (markets ?? []).filter((m) => m.spec.symbol === a.symbol && m.spec.kind === "dividend" && !m.resolved);
  const ch = a.change24h;

  const openSpot = (side: "buy" | "sell", from: "buy" | "sell" | null = null) => { setSpotSide(side); setSpotFrom(from); setSheet("spot"); };
  const actions = stock ? (
    <div className="grid grid-cols-2 gap-2">
      <button onClick={() => setSheet("buy")} className="h-14 rounded-full bg-lime text-[16px] font-semibold text-[#121a02] active:scale-[0.98]">{t("Buy")}</button>
      <button onClick={() => setSheet("sell")} className="h-14 rounded-full bg-[#161615] text-[16px] font-semibold text-white active:scale-[0.98]">{t("Sell")}</button>
    </div>
  ) : (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => openSpot("buy")} className="h-14 rounded-full bg-lime text-[16px] font-semibold text-[#121a02] active:scale-[0.98]">{t("Buy")}</button>
        <button onClick={() => openSpot("sell")} className="h-14 rounded-full bg-[#161615] text-[16px] font-semibold text-white active:scale-[0.98]">{t("Sell")}</button>
      </div>
      {a.perpLive && (
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => router.push(`/app/perps?m=${a.symbol}`)} className="h-11 rounded-full bg-surface-3 text-[14px] font-semibold text-ink">{t("Long")}</button>
          <button onClick={() => router.push(`/app/perps?m=${a.symbol}`)} className="h-11 rounded-full bg-surface-3 text-[14px] font-semibold text-ink">{t("Short")}</button>
        </div>
      )}
    </div>
  );

  return (
    <div className="pb-20 md:pb-0">
      <div className="flex items-center gap-3">
        <button onClick={() => (((window as unknown as { __couponNav?: number }).__couponNav ?? 0) > 1 ? router.back() : router.push("/app/markets"))} aria-label="Back" className="grid h-11 w-11 place-items-center rounded-full bg-surface text-[17px] text-ink">‹</button>
        <Logo symbol={a.symbol} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5"><span className="text-[17px] font-semibold text-ink">{a.ticker}</span><AssetChip kind={a.kind} /></div>
          <div className="truncate text-[12px] text-dim">{a.name}{stock ? " · tokenized stock" : ""}</div>
        </div>
        <Star on={w.has(a.symbol)} onClick={() => w.toggle(a.symbol)} size={20} />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-3">
          <div className="panel overflow-hidden">
            <div className="flex flex-wrap items-end justify-between gap-2 px-4 pt-3">
              <div>
                <div className="display tab-num text-[44px] leading-none text-ink">{fmtPrice(a.price)}</div>
                <div className="mt-1.5 flex items-center gap-3 text-[12px]"><span className={`num ${ch == null ? "text-faint" : ch >= 0 ? "text-up" : "text-down"}`}>{fmtPct(ch)} today</span><HoursChip kind={a.kind} /></div>
                {snap && <PriceBand compact price={snap.pythX ?? snap.xPrice} conf={snap.pythXConf ?? snap.xConf} publish={snap.pythXPublish ?? snap.xPublish} status={priceStatus(snap.pythX ?? snap.xPrice, snap.pythXConf ?? snap.xConf, snap.pythXPublish ?? snap.xPublish, a.kind === "crypto" ? "crypto" : "stock")} />}
              </div>
              <div className="flex gap-1">{TFS.map((t) => <button key={t} aria-pressed={tf === t} onClick={() => setTf(t)} className={`num h-7 rounded-md px-2.5 text-[11px] font-semibold ${tf === t ? "bg-surface-3 text-ink" : "text-dim hover:text-ink"}`}>{t}</button>)}</div>
            </div>
            <div className="mt-2">{rows && rows.length > 1 ? <CandleChart candles={rows} symbol={a.symbol} source={source} /> : <div className="flex h-[300px] items-center justify-center text-xs text-dim">{rows ? "No chart data right now" : "Loading chart…"}</div>}</div>
            <div className="px-4 pb-3"><Src>Price: {a.priceSource}. {stock ? "The stock market has hours; the token trades on chain around the clock." : "Crypto trades 24/7."}</Src></div>
          </div>
          {!stock && !a.perpLive && <div className="panel p-4 text-[13px] text-dim">{a.ticker} is on your watchlist board. Its perp opens once its live price feed is ready.</div>}
        </div>
        <div className="space-y-3">
          {a.div && <DividendHero d={a.div} ticker={a.ticker} />}
          {divMkts.length > 0 && (
            <div className="panel overflow-hidden">
              <div className="panel-h"><span className="text-[13px] font-semibold text-ink">Will {a.ticker} pay?</span><Link href="/app/predictions" className="text-[11px] text-dim hover:text-lime">All ›</Link></div>
              {divMkts.map((m) => (
                <Link key={m.spec.market} href={`/app/predictions/${m.spec.market}`} className="flex items-center justify-between gap-3 border-b border-line px-3 py-2.5 last:border-0 hover:bg-surface-2/60">
                  <span className="text-[12.5px] text-ink">{m.spec.question}</span>
                  <span className="num shrink-0 rounded-md bg-up/12 px-2 py-1 text-[12px] font-semibold text-up">Yes {Math.round(m.price * 100)}¢</span>
                </Link>
              ))}
            </div>
          )}
          <div className="hidden md:block">{actions}</div>
        </div>
      </div>

      <div className="fixed inset-x-0 above-dock z-30 border-t border-line bg-bg/95 p-2.5 backdrop-blur md:hidden">{actions}</div>

      <BottomSheet always open={!!sheet} onClose={() => { setSheet(null); setSpotFrom(null); }} title={sheet === "spot" ? undefined : sheet === "buy" ? `${t("Buy")} ${a.ticker}` : `${t("Sell")} ${a.ticker}`}>
        {sheet === "spot" ? (
          <SpotBuy symbol={a.symbol} side={spotSide} onBack={spotFrom ? () => setSheet(spotFrom) : undefined} />
        ) : (
          <div className="space-y-2 pb-2">
            <button type="button" onClick={() => openSpot(sheet === "sell" ? "sell" : "buy", sheet === "sell" ? "sell" : "buy")} className="flex w-full items-center justify-between gap-3 rounded-xl border border-line-2 p-3 text-left hover:border-lime/40">
              <span className="flex min-w-0 items-center gap-3">
                <Logo symbol={a.symbol} size={36} />
                <span>
                  <span className="block text-[14px] font-semibold text-ink">{t("Stock")}</span>
                  <span className="block text-[12px] text-dim">{sheet === "sell" ? t("{symbol} · Sell the full tokenized stock.", { symbol: a.symbol }) : t("{symbol} · Own the full stock, dividends included.", { symbol: a.symbol })}</span>
                </span>
              </span>
              <span className="text-lime">›</span>
            </button>
            {(sheet === "buy"
              ? [
                  ["Dividend coupon", "Collect every dividend for 12 months. Costs a fraction of the stock.", `/app/trade?x=${a.symbol}&side=buy&kind=d`],
                  ["Price share", "Own the price moves, without the dividends.", `/app/trade?x=${a.symbol}&side=buy&kind=p`],
                  ["Long perp", "Up to 20x, longs collect dividends. Opening soon.", `/app/perps?m=${a.symbol}`],
                ]
              : [
                  ["Sell dividend coupon", "Cash out future dividends today.", `/app/trade?x=${a.symbol}&side=sell&kind=d`],
                  ["Sell price share", "Keep the dividends, sell the price part.", `/app/trade?x=${a.symbol}&side=sell&kind=p`],
                  ["Short perp", "Bet on a fall. Shorts pay the dividend. Opening soon.", `/app/perps?m=${a.symbol}`],
                ]
            ).map(([title, d, h]) => (
              <Link key={title} href={h} className="flex items-center justify-between gap-3 rounded-xl border border-line-2 p-3 hover:border-lime/40">
                <span><span className="block text-[14px] font-semibold text-ink">{t(title)}</span><span className="block text-[12px] text-dim">{t(d)}</span></span><span className="text-lime">›</span>
              </Link>
            ))}
            <p className="pt-1 text-[11px] text-faint">{t("Trades settle onchain in USDC.")}</p>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
