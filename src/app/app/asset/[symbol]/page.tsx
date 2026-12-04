"use client";
import { PageSkeleton } from "@/components/ui/shell";
import Link from "next/link";
import { NetGrid } from "@/components/ui/NetGrid";
import { use, useEffect, useMemo, useState } from "react";
import { PairSheet, type PairRow } from "@/components/pair/PairSheet";
import { usSession } from "@/lib/hours";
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
import { MARKETS } from "@/lib/markets";
import { CouponTerm } from "@/components/term/CouponTerm";
import { TERM_DEPLOYMENT } from "@/lib/term/deployment";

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
          {TERM_DEPLOYMENT?.pools[d.x] && <Link href={`/app/coupons/${d.x}`} className="flex items-center justify-between gap-2 rounded-[16px] bg-white/[0.06] px-3.5 py-2.5"><span className="min-w-0"><span className="text-ink">Fixed yield coupon</span> <span className="text-dim">· <CouponTerm symbol={d.x} /></span></span><span className="text-lime">›</span></Link>}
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

type Facts = { source: string | null; marketCap: number | null; fdv: number | null; volume24h: number | null; high24h: number | null; low24h: number | null; circulating: number | null; total: number | null; max: number | null; ath: number | null; athDate: string | null; atl: number | null; atlDate: string | null; holders: number | null; about: string | null; website: string | null; x: string | null; mint: string };

function useFacts(symbol: string) {
  const [f, setF] = useState<Facts | null | undefined>(undefined);
  useEffect(() => {
    let dead = false;
    setF(undefined);
    fetch(`/api/asset?symbol=${symbol}`).then((r) => r.json()).then((j) => { if (!dead) setF(j?.mint ? j : null); }).catch(() => { if (!dead) setF(null); });
    return () => { dead = true; };
  }, [symbol]);
  return f;
}

const big = (v: number | null | undefined, usd = true) => {
  if (v == null || !Number.isFinite(v)) return null;
  const p = usd ? "$" : "";
  return v >= 1e12 ? `${p}${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `${p}${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${p}${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${p}${(v / 1e3).toFixed(1)}K` : `${p}${v.toFixed(usd ? 2 : 0)}`;
};
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null);

function Stat({ k, v, tone, right }: { k: string; v: string | null; tone?: "up" | "dn"; right?: boolean }) {
  return (
    <div className={`min-w-0 ${right ? "text-right" : ""}`}>
      <div className="ap-k truncate text-[11.5px]">{k}</div>
      <div className={`num mt-0.5 truncate text-[13.5px] font-medium ${v == null ? "ap-k" : tone === "up" ? "ap-up" : tone === "dn" ? "ap-dn" : "ap-v"}`}>{v ?? "-"}</div>
    </div>
  );
}

function ChartSkeleton({ empty, onRetry }: { empty: boolean; onRetry: () => void }) {
  return (
    <div className="relative h-[300px] overflow-hidden" aria-busy={!empty}>
      <svg viewBox="0 0 390 300" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
        {Array.from({ length: 26 }).map((_, i) => { const hgt = 30 + ((i * 37) % 70); const y = 120 + ((i * 53) % 80); return <rect key={i} x={8 + i * 14.6} y={y} width="7" height={hgt} rx="1.5" className={`ap-skel ${empty ? "" : "animate-pulse"}`} />; })}
      </svg>
      {empty && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="ap-card rounded-2xl px-4 py-3 text-center">
            <div className="ap-v text-[13px] font-semibold">No trades in this window</div>
            <div className="ap-k mt-0.5 text-[11.5px]">The pool has no candles yet for this timeframe.</div>
            <button type="button" onClick={onRetry} className="ap-chip-on mt-2 h-9 rounded-full px-4 text-[12.5px] font-semibold">Try again</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Copy({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" onClick={() => { navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1400); }).catch(() => {}); }}
      className="ap-chip num flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-3 text-[12.5px]" aria-label="Copy contract address">
      <span className="ap-v truncate">{text.slice(0, 8)}…{text.slice(-8)}</span><span className={ok ? "ap-up" : "ap-k"}>{ok ? "Copied" : "Copy"}</span>
    </button>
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
  const [nonce, setNonce] = useState(0);
  const { rows, source } = useCandles(symbol, tf, nonce);
  const facts = useFacts(symbol);
  const [tab, setTab] = useState<"chart" | "info">("chart");
  const [pairs, setPairs] = useState(false);
  const [sheet, setSheet] = useState<null | "buy" | "sell" | "spot">(null);
  const [spotSide, setSpotSide] = useState<"buy" | "sell">("buy");
  const [spotFrom, setSpotFrom] = useState<null | "buy" | "sell">(null);
  const now = useNow(30_000);
  const pairRows: PairRow[] = useMemo(() => assets.map((x) => ({ symbol: x.symbol, pair: x.ticker, name: x.name, kind: x.kind, price: x.price, change: x.change24h, div: !!x.div?.payer })), [assets]);
  if (!a) return <PageSkeleton />;
  const stock = a.kind === "stock";
  const divMkts = (markets ?? []).filter((m) => m.spec.symbol === a.symbol && m.spec.kind === "dividend" && !m.resolved);
  const ch = a.change24h;
  const up = (ch ?? 0) >= 0;
  const day24 = rows && rows.length ? rows.slice(tf === "1h" ? -24 : tf === "15m" ? -96 : tf === "4h" ? -6 : -1) : [];
  const hi = facts?.high24h ?? (day24.length ? Math.max(...day24.map((c) => c.high)) : null);
  const lo = facts?.low24h ?? (day24.length ? Math.min(...day24.map((c) => c.low)) : null);
  const open = day24.length ? day24[0].open : null;
  const prev = a.price != null && ch != null ? a.price / (1 + ch) : null;
  const sess = stock ? usSession(new Date(now)) : null;

  const openSpot = (side: "buy" | "sell", from: "buy" | "sell" | null = null) => { setSpotSide(side); setSpotFrom(from); setSheet("spot"); };
  const buy = () => (stock ? setSheet("buy") : openSpot("buy"));
  const sell = () => (stock ? setSheet("sell") : openSpot("sell"));

  return (
    <div className="ap pb-24 md:pb-0">
      <div className="flex items-center gap-2.5">
        <button onClick={() => (((window as unknown as { __couponNav?: number }).__couponNav ?? 0) > 1 ? router.back() : router.push("/app/markets"))} aria-label="Back" className="ap-chip -ml-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[19px]">‹</button>
        <Logo symbol={a.symbol} size={38} />
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => setPairs(true)} aria-label={`${a.ticker}, switch pair`} className="ap-v flex min-h-[28px] items-center gap-1.5 text-[21px] font-semibold tracking-[-0.02em]">
            {a.ticker}<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2 4l4 4 4-4z" fill="currentColor" /></svg>
          </button>
          <div className="flex min-w-0 items-center gap-1.5">
            {sess ? (
              <span className="ap-pill inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium"><span className={`h-1.5 w-1.5 rounded-full ${sess.session === "open" ? "ap-dot-up" : "ap-dot-k"}`} />{sess.session === "open" ? "Market open" : sess.session === "pre" ? "Pre-market" : sess.session === "post" ? "After hours" : "Market closed"}</span>
            ) : <span className="ap-pill inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium"><span className="ap-dot-up h-1.5 w-1.5 rounded-full" />24/7</span>}
            <span className="ap-k truncate text-[12px]">{a.name}{stock ? " · tokenized" : ""}</span>
          </div>
        </div>
        <Star on={w.has(a.symbol)} onClick={() => w.toggle(a.symbol)} size={22} />
      </div>

      <div role="tablist" className="ap-rule mt-3 flex gap-6 border-b">
        {([["chart", "Chart"], ["info", stock ? "Company" : "Info"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`relative min-h-[44px] text-[15px] font-semibold ${tab === k ? "ap-v" : "ap-k"}`}>
            {l}{tab === k && <motion.span layoutId="ap-tab" className="ap-tab-bar absolute inset-x-0 -bottom-px h-[2px] rounded-full" />}
          </button>
        ))}
      </div>

      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
            <div className="min-w-0">
              <div className="ap-k text-[11.5px]">{stock ? (sess?.session === "open" ? "Live · onchain token" : "Onchain token trades 24/7") : "Spot · onchain"}</div>
              <div className={`num mt-1 text-[38px] font-semibold leading-none tracking-[-0.03em] ${ch == null ? "ap-v" : up ? "ap-up" : "ap-dn"}`}>{fmtPrice(a.price)}</div>
              <div className={`num mt-1.5 text-[12.5px] ${ch == null ? "ap-k" : up ? "ap-up" : "ap-dn"}`}>{a.price != null && prev != null ? `${up ? "+" : ""}${(a.price - prev).toFixed(a.price < 1 ? 5 : 2)}` : ""}  {fmtPct(ch)}</div>
            </div>
            <div className="grid min-w-[128px] grid-cols-[auto_auto] content-start gap-x-3 gap-y-1 text-[11.5px]">
              <span className="ap-k">High</span><span className="num ap-up text-right">{hi != null ? fmtPrice(hi).replace("$", "") : "-"}</span>
              <span className="ap-k">Low</span><span className="num ap-dn text-right">{lo != null ? fmtPrice(lo).replace("$", "") : "-"}</span>
              <span className="ap-k">Volume</span><span className="num ap-v text-right">{big(facts?.volume24h) ?? "-"}</span>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5">
            <Stat k="Open" v={open != null ? fmtPrice(open) : null} />
            <Stat k={stock ? "Div. yield" : "FDV"} v={stock ? (a.div?.payer ? `${(a.div.yield * 100).toFixed(2)}%` : "None") : big(facts?.fdv)} />
            <Stat right k={stock ? "Token mkt cap" : "Mkt cap"} v={big(facts?.marketCap)} />
            <Stat k="Prev. close" v={prev != null ? fmtPrice(prev) : null} />
            <Stat k={stock ? "Next payout" : "Holders"} v={stock ? (a.div?.next ? fmtDate(a.div.next.at, true) : a.div?.payer ? "TBA" : "None") : big(facts?.holders, false)} />
            <Stat right k="Turnover" v={big(facts?.volume24h)} />
          </div>
          {facts === undefined && <div className="ap-k mt-2 text-[11px]">Loading market data…</div>}

          {tab === "chart" ? (
            <>
              <div className="ap-rule mt-4 flex items-center gap-1 border-y py-1">
                {TFS.map((x) => <button key={x} aria-pressed={tf === x} onClick={() => setTf(x)} className={`num h-9 min-w-[44px] rounded-lg px-2.5 text-[13px] font-semibold ${tf === x ? "ap-v ap-chip" : "ap-k"}`}>{x}</button>)}
                <span className="ap-k num ml-auto truncate text-[10.5px]">{source}</span>
              </div>
              <div className="-mx-4 mt-1 md:mx-0">{rows && rows.length > 1 ? <CandleChart candles={rows} symbol={a.symbol} source={source} /> : <ChartSkeleton empty={!!rows} onRetry={() => setNonce((n) => n + 1)} />}</div>
              {snap && <div className="mt-2"><PriceBand compact price={snap.pythX ?? snap.xPrice} conf={snap.pythXConf ?? snap.xConf} publish={snap.pythXPublish ?? snap.xPublish} status={priceStatus(snap.pythX ?? snap.xPrice, snap.pythXConf ?? snap.xConf, snap.pythXPublish ?? snap.xPublish)} /></div>}
              <div className="mt-2"><Src>Price: {a.priceSource}. {stock ? "The stock market has hours; the token trades on chain around the clock." : "Crypto trades 24/7."}</Src></div>
              {!stock && !a.perpLive && (
                <div className="ap-card mt-3 flex items-center gap-3 rounded-2xl p-3.5">
                  <span className="ap-chip grid h-10 w-10 shrink-0 place-items-center rounded-full text-[16px]" aria-hidden>⚡</span>
                  <div className="min-w-0 flex-1"><div className="ap-v text-[13.5px] font-semibold">Spot only for {a.ticker}</div><div className="ap-k text-[12px]">Buy and sell any hour from your USDC balance. Leverage lists when a live Pyth feed is ready.</div></div>
                  <Link href="/app/perps" className="ap-chip shrink-0 rounded-full px-3 py-2 text-[12px] font-semibold">Perps</Link>
                </div>
              )}
            </>
          ) : (
            <div className="mt-4 space-y-4">
              <section className="ap-card rounded-2xl p-4">
                <div className="ap-v text-[14px] font-semibold">Market data</div>
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                  <Stat k="Market cap" v={big(facts?.marketCap)} />
                  <Stat right k="Fully diluted" v={big(facts?.fdv)} />
                  <Stat k="24h volume" v={big(facts?.volume24h)} />
                  <Stat right k="Holders" v={big(facts?.holders, false)} />
                  <Stat k="Circulating" v={big(facts?.circulating, false)} />
                  <Stat right k="Total supply" v={big(facts?.total, false)} />
                  <Stat k="Max supply" v={facts?.max ? big(facts.max, false) : facts ? "No cap" : null} />
                  <Stat right k="24h range" v={hi != null && lo != null ? `${fmtPrice(lo)} to ${fmtPrice(hi)}` : null} />
                  <Stat k={`All-time high${facts?.athDate ? ` · ${day(facts.athDate)}` : ""}`} v={facts?.ath != null ? fmtPrice(facts.ath) : null} tone="up" />
                  <Stat right k={`All-time low${facts?.atlDate ? ` · ${day(facts.atlDate)}` : ""}`} v={facts?.atl != null ? fmtPrice(facts.atl) : null} tone="dn" />
                  {stock && <><Stat k="P/E (TTM)" v={null} /><Stat right k="Dividend yield" v={a.div?.payer ? `${(a.div.yield * 100).toFixed(2)}%` : "None"} /><Stat k="Next ex-date" v={a.div?.next ? fmtDate(a.div.next.at, true) : null} /><Stat right k="Pay date" v={a.div?.next ? fmtDate(a.div.next.at, true) : null} /></>}
                </div>
                <div className="ap-k mt-3 text-[10.5px]">{facts?.source ? `Source: ${facts.source}.` : facts === null ? "Market data is unavailable right now." : ""}{stock ? " P/E is not published on chain." : ""}</div>
              </section>
              <section className="ap-card rounded-2xl p-4">
                <div className="ap-v text-[14px] font-semibold">About {a.ticker}</div>
                <p className="ap-k mt-2 line-clamp-[8] text-[13px] leading-relaxed">{facts?.about ?? (facts === undefined ? "Loading…" : `${a.name}${stock ? " as a tokenized stock on Solana, backed one to one by the real share." : " on Solana."}`)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {facts?.website && <a href={facts.website} target="_blank" rel="noreferrer" className="ap-chip inline-flex min-h-[44px] items-center rounded-full px-4 text-[12.5px] font-semibold">Website ↗</a>}
                  {facts?.x && <a href={`https://x.com/${facts.x}`} target="_blank" rel="noreferrer" className="ap-chip inline-flex min-h-[44px] items-center rounded-full px-4 text-[12.5px] font-semibold">X @{facts.x} ↗</a>}
                  {facts?.mint && <a href={`https://solscan.io/token/${facts.mint}`} target="_blank" rel="noreferrer" className="ap-chip inline-flex min-h-[44px] items-center rounded-full px-4 text-[12.5px] font-semibold">Solscan ↗</a>}
                </div>
                {facts?.mint && <div className="mt-3"><div className="ap-k mb-1 text-[11.5px]">Contract</div><Copy text={facts.mint} /></div>}
              </section>
            </div>
          )}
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
        </div>
      </div>

      <div className="ap-bar fixed inset-x-0 above-dock z-30 px-3 pb-2 pt-2 md:static md:mt-4 md:px-0">
        <div className="ap-bar-in mx-auto flex max-w-[520px] items-center gap-2 rounded-full p-1.5">
          {a.perpLive && (
            <Link href={`/app/perps?m=${a.symbol}`} className="ap-v grid h-12 w-14 shrink-0 place-items-center rounded-full text-[10.5px] font-semibold leading-tight" aria-label={`${a.ticker} perp`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="3" y="4" width="18" height="16" rx="3" /><path d="m7 10 3 2-3 2M12 15h5" /></svg>Perp
            </Link>
          )}
          <button onClick={buy} className="ap-buy h-12 flex-1 rounded-full text-[16px] font-semibold active:scale-[0.98]">{t("Buy")}</button>
          <button onClick={sell} className="ap-sell h-12 flex-1 rounded-full text-[16px] font-semibold active:scale-[0.98]">{t("Sell")}</button>
        </div>
      </div>

      <PairSheet open={pairs} onClose={() => setPairs(false)} rows={pairRows} current={a.symbol} title="Markets" onPick={(s) => router.replace(`/app/asset/${s}`)} />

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
                  ["Long perp", "Up to 20x, longs collect dividends.", `/app/perps?m=${a.symbol}`],
                  ...(TERM_DEPLOYMENT?.pools[a.symbol] ? [["Fixed yield coupon", "Lock the coupon's implied yield until its payout date.", `/app/coupons/${a.symbol}`]] : []),
                  ...(MARKETS.some((m) => m.x === a.symbol) ? [["Provide liquidity", "Add to the share pool and earn 0.30% of every swap.", `/app/pools/${a.symbol}-p`]] : []),
                ]
              : [
                  ["Sell dividend coupon", "Cash out future dividends today.", `/app/trade?x=${a.symbol}&side=sell&kind=d`],
                  ...(TERM_DEPLOYMENT?.pools[a.symbol] ? [["Sell coupons early, priced by time", "Discounted by the days left to the payout.", `/app/coupons/${a.symbol}`]] : []),
                  ["Sell price share", "Keep the dividends, sell the price part.", `/app/trade?x=${a.symbol}&side=sell&kind=p`],
                  ["Short perp", "Bet on a fall. Shorts pay the dividend.", `/app/perps?m=${a.symbol}`],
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
