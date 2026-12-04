"use client";
import { NetGrid } from "@/components/ui/NetGrid";
import { Info } from "@/components/v3/ui";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import { perpsClient, PERPS, perpsAddr, perpsTx } from "@/lib/perps/config";
import { ORDER_KIND, TOKEN_2022, errorText, type Side } from "@/lib/perps/sdk";
import type { PerpMarketLive, PerpsState, PerpTrade } from "@/lib/perps/server";
import { usePerpsAccount, usePerpsState } from "./usePerps";
import { positionView } from "./view";
import { CloseSheet, OpenOrders, OrderHistory, ProtectionList, ProtectionPanel, SlippageControl, Toasts, TpSlField, closeAll, closeIx, reverse, useOrderToasts, useSlippage } from "./OrderTools";
import { acceptablePrice, protectionOf } from "@/lib/perps/orders";
import { AccountHealth, FundingHistory, MarketStatus, WhatsNewBanner } from "./AccountTools";
import { useAlertRules } from "@/components/alerts/useAlerts";
import { CandleChart } from "./CandleChart";
import { TFS, useCandles, type Tf } from "./useCandles";
import { BottomSheet, GREEN, Logo, RED, TxSheet, fmtCompact, fmtPx, fmtUsd, signed, timeAgo, type TxView } from "./parts";
import { short } from "@/lib/format";
import { PERP_SPECS } from "@/lib/perps/markets";
import { useUniverse, type Asset } from "@/components/ui/useUniverse";
import { AssetChip, CouponGlyph, HoursChip, Seg, Src, Tabs, useNow } from "@/components/ui/kit";
import { PairSheet, type PairRow } from "@/components/pair/PairSheet";
import { usSession } from "@/lib/hours";
import { FAUCET_ENABLED } from "@/lib/network";
import { untilText } from "@/lib/dividends";

const LEV_MARKS = [1, 2, 5, 10, 15, 20];

type Account = ReturnType<typeof usePerpsAccount>;

export default function PerpsTerminal() {
  const { data: s, error } = usePerpsState(2500);
  const acct = usePerpsAccount(s?.usdcMint);
  const { assets } = useUniverse();
  const now = useNow(1000);
  const [symbol, setSymbol] = useState("SOL");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("m");
    if (q) setSymbol(q);
  }, []);
  const [tf, setTf] = useState<Tf>("1h");
  const [picker, setPicker] = useState(false);
  const [sheet, setSheet] = useState<null | Side>(null);
  const [tab, setTab] = useState<"positions" | "orders" | "history" | "fills" | "funding" | "assets" | "info">("positions");
  const [mview, setMview] = useState<"chart" | "quotes" | "dividends" | "info">("chart");
  const [tx, setTx] = useState<TxView>({ state: "idle" });
  const liveM = s?.markets.find((x) => x.symbol === symbol);
  const spec = PERP_SPECS.find((x) => x.symbol === symbol);
  const pending = !!s && !liveM && !!spec;
  const m = liveM ?? (pending ? undefined : s?.markets[0]);
  const chartSym = m?.symbol ?? symbol;
  const { rows, source } = useCandles(chartSym, tf);
  const asset = assets.find((a) => a.symbol === (m?.symbol ?? symbol));
  const toasts = useOrderToasts(s, acct.owner?.toBase58());

  const run = async (label: string, fn: () => Promise<{ sig: string; receipt: Omit<import("./parts").Receipt, "sig"> }>) => {
    setTx({ state: "pending", label });
    try {
      const { sig, receipt } = await fn();
      setTx({ state: "ok", receipt: { ...receipt, sig } });
    } catch (e) {
      setTx({ state: "err", label, error: errorText(e) });
    }
  };

  if (!s) return <Skeleton />;
  if (!s.live || (!m && !pending)) return <NotLive s={s} error={error} />;

  const mine = acct.positions;
  const myOrders = acct.orders;
  const chart = (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-2 py-1.5">
        <div className="flex gap-0.5">
          {TFS.map((t) => <button key={t} aria-pressed={tf === t} onClick={() => setTf(t)} className={`num h-8 rounded-full px-3 text-[12px] font-semibold ${tf === t ? "bg-ink text-bg" : "text-dim hover:text-ink"}`}>{t}</button>)}
        </div>
        <span className="hidden text-[10px] text-faint sm:inline">Spot candles · MA 7 / 14 / 28 · marks use Pyth</span>
      </div>
      {rows && rows.length > 1 ? <CandleChart candles={rows} symbol={chartSym} source={source} /> : <div className="flex h-[300px] items-center justify-center text-xs text-dim">{rows ? "No candles for this window" : "Loading candles…"}</div>}
    </div>
  );

  const pairRows: PairRow[] = [
    ...s.markets.map((x) => ({ symbol: x.symbol, pair: `${x.underlying}-PERP`, name: x.name, kind: (x.kind === "xstock" ? "stock" : "crypto") as "stock" | "crypto", price: x.price, change: x.change24h != null ? x.change24h / 100 : null, vol: x.volume24h })),
    ...PERP_SPECS.filter((p) => !s.markets.some((x) => x.symbol === p.symbol)).map((p) => { const a = assets.find((y) => y.symbol === p.symbol); return { symbol: p.symbol, pair: `${p.underlying}-PERP`, name: `${p.name} · spot preview`, kind: (p.kind === "xstock" ? "stock" : "crypto") as "stock" | "crypto", price: a?.price ?? null, change: a?.change24h ?? null }; }),
  ];
  const pairSheet = <PairSheet open={picker} onClose={() => setPicker(false)} rows={pairRows} current={symbol} title="Perpetuals" onPick={(x) => { setSymbol(x); history.replaceState(null, "", `/app/perps?m=${x}`); }} />;
  const sess = (spec?.kind ?? m?.kind) === "xstock" ? usSession(new Date(now)) : null;
  const hi24 = rows && rows.length ? Math.max(...rows.slice(tf === "1h" ? -24 : tf === "15m" ? -96 : tf === "4h" ? -6 : -1).map((c) => c.high)) : null;
  const lo24 = rows && rows.length ? Math.min(...rows.slice(tf === "1h" ? -24 : tf === "15m" ? -96 : tf === "4h" ? -6 : -1).map((c) => c.low)) : null;
  const pairButton = (
    <div className="ap flex items-center gap-2.5">
      <Link href="/app/markets?tab=perps" aria-label="Back to markets" className="ap-chip -ml-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[19px]">‹</Link>
      <Logo symbol={symbol} size={38} />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => setPicker(true)} aria-label="Switch pair" className="ap-v flex min-h-[28px] items-center gap-1.5 text-[21px] font-semibold tracking-[-0.02em]">
          {(spec?.underlying ?? m?.underlying ?? symbol)}-PERP<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2 4l4 4 4-4z" fill="currentColor" /></svg>
        </button>
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="ap-pill inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium"><span className={`h-1.5 w-1.5 rounded-full ${!sess || sess.session === "open" ? "ap-dot-up" : "ap-dot-k"}`} />{sess ? (sess.session === "open" ? "Market open" : sess.session === "closed" ? "Overnight" : sess.session === "pre" ? "Pre-market" : "After hours") : "24/7"}</span>
          <span className="ap-k truncate text-[12px]">{spec?.name ?? m?.name} · up to {spec?.maxLeverage ?? m?.maxLeverage}x</span>
        </div>
      </div>
    </div>
  );

  if (pending && spec) {
    return (
      <div className="space-y-3 pb-24 lg:pb-0">
        {pairButton}
        <div className="ap flex items-end justify-between gap-3">
          <div><div className="ap-k text-[11.5px]">Spot price · perp preview</div><div className="ap-v num mt-1 text-[36px] font-semibold leading-none tracking-[-0.03em]">{fmtPx(asset?.price ?? null)}</div></div>
          <span className="ap-pill rounded-full px-3 py-1.5 text-[11.5px] font-medium">Lists with its Pyth feed</span>
        </div>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
          {chart}
          <div className="space-y-3">
            <DividendFunding m={null} asset={asset} now={now} />
            <div className="panel p-4 text-[12.5px] leading-relaxed text-dim">
              <div className="text-[13px] font-semibold text-ink">Preview market</div>
              {spec.underlying}-PERP lists as soon as its Pyth price account is kept fresh on this cluster. Until then you can follow the spot chart, buy the stock, or trade SOL-PERP now.
              <div className="mt-3 flex gap-2"><button onClick={() => setSymbol("SOL")} className="btn btn-lime h-9 px-4 text-xs">Trade SOL-PERP</button><Link href={`/app/trade?x=${spec.symbol}&side=buy&kind=d`} className="btn btn-line h-9 px-4 text-xs">Buy its dividend coupon</Link></div>
            </div>
          </div>
        </div>
        {pairSheet}
      </div>
    );
  }
  if (!m) return null;

  const ageS = Math.max(0, Math.floor(Date.now() / 1000 - m.publishTime));
  const nextFund = (m.lastFundingTs + 600) * 1000;
  const fundIn = Math.max(0, nextFund - now);
  const up = (m.change24h ?? 0) >= 0;
  const stock = m.kind === "xstock";

  const tabsEl = (
    <div className="panel">
      <Tabs id="perp-acct" value={tab} onChange={setTab} items={[["positions", `Positions${mine.length ? ` (${mine.length})` : ""}`], ["orders", `Open orders${myOrders.length ? ` (${myOrders.length})` : ""}`], ["history", "Order history"], ["fills", "Trade history"], ["funding", "Funding"], ["assets", "Assets"], ["info", "Contract"]] as const} />
      <div className="p-2 sm:p-3">
        {tab === "positions" && <Positions s={s} acct={acct} run={run} />}
        {tab === "orders" && <OpenOrders s={s} acct={acct} run={run} />}
        {tab === "history" && <OrderHistory trades={s.trades} events={s.orderEvents ?? []} owner={acct.owner?.toBase58()} />}
        {tab === "fills" && <Fills trades={s.trades} owner={acct.owner?.toBase58()} />}
        {tab === "funding" && <FundingHistory s={s} acct={acct} />}
        {tab === "assets" && <Pool s={s} acct={acct} run={run} />}
        {tab === "info" && <Contract s={s} m={m} />}
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5 pb-28 lg:pb-0">
      {pairButton}
      <div className="ap">
        {/* mobile keeps the approved compact grid; desktop is a tight strip beside the price */}
        <div className="lg:hidden">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
            <div className="min-w-0">
            <div className="ap-k text-[11.5px]">Mark · Pyth <span className={`ml-1 inline-block h-1.5 w-1.5 rounded-full ${ageS <= (s.params?.maxAge ?? 60) ? "ap-dot-up live-dot" : "bg-down"}`} /></div>
            <motion.div key={m.price.toFixed(3)} initial={{ opacity: 0.5 }} animate={{ opacity: 1 }} className={`num mt-1 text-[38px] font-semibold leading-none tracking-[-0.03em] ${m.change24h == null ? "ap-v" : up ? "ap-up" : "ap-dn"}`}>{fmtPx(m.price)}</motion.div>
            <div className={`num mt-1.5 text-[12.5px] ${up ? "ap-up" : "ap-dn"}`}>{m.change24h == null ? "-" : `${signed(m.change24h)}%`} <span className="ap-k">24h · ±{fmtPx(m.conf)}</span></div>
            </div>
            <div className="grid min-w-[128px] grid-cols-[auto_auto] content-start gap-x-3 gap-y-1 text-[11.5px]">
              <span className="ap-k">High</span><span className="num ap-up text-right">{hi24 != null ? fmtPx(hi24) : "-"}</span>
              <span className="ap-k">Low</span><span className="num ap-dn text-right">{lo24 != null ? fmtPx(lo24) : "-"}</span>
              <span className="ap-k">Volume</span><span className="num ap-v text-right">{fmtCompact(m.volume24h)}</span>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5 text-[11.5px]">
            <div><div className="ap-k">Funding / countdown</div><div className="num mt-0.5 text-[13px] font-medium"><span className={m.fundingLongHour >= 0 ? "ap-up" : "ap-dn"}>{signed(m.fundingLongHour * 100, 4)}%</span> <span className="ap-v">{String(Math.floor(fundIn / 60000)).padStart(2, "0")}:{String(Math.floor((fundIn % 60000) / 1000)).padStart(2, "0")}</span></div></div>
            <div><div className="ap-k">Open interest</div><div className="num mt-0.5 text-[13px] font-medium"><span className="ap-up">{fmtCompact(m.longOi)}</span><span className="ap-k"> / </span><span className="ap-dn">{fmtCompact(m.shortOi)}</span></div></div>
            <div className="text-right"><div className="ap-k">24h trades</div><div className="ap-v num mt-0.5 text-[13px] font-medium">{String(m.trades24h)}</div></div>
            <div><div className="ap-k">Turnover</div><div className="ap-v num mt-0.5 text-[13px] font-medium">{fmtCompact(m.volume24h)}</div></div>
            <div><div className="ap-k">Next dividend</div><div className="num mt-0.5 text-[13px] font-medium">{stock && asset?.div?.next ? <span className="ap-v">{untilText(asset.div.next.at, now)}{asset.div.next.kind === "estimated" ? " est." : ""}</span> : <span className="ap-k">{stock ? "None set" : "None, crypto"}</span>}</div></div>
            <div className="text-right"><div className="ap-k">Max leverage</div><div className="ap-v num mt-0.5 text-[13px] font-medium">{m.maxLeverage}x</div></div>
          </div>
        </div>
        <div className="hidden lg:flex lg:items-start lg:gap-8">
          <div className="shrink-0">
            <div className="ap-k text-[11.5px]">Mark · Pyth <span className={`ml-1 inline-block h-1.5 w-1.5 rounded-full ${ageS <= (s.params?.maxAge ?? 60) ? "ap-dot-up live-dot" : "bg-down"}`} /></div>
            <motion.div key={m.price.toFixed(3)} initial={{ opacity: 0.5 }} animate={{ opacity: 1 }} className={`num mt-1 text-[38px] font-semibold leading-none tracking-[-0.03em] ${m.change24h == null ? "ap-v" : up ? "ap-up" : "ap-dn"}`}>{fmtPx(m.price)}</motion.div>
            <div className={`num mt-1.5 text-[12.5px] ${up ? "ap-up" : "ap-dn"}`}>{m.change24h == null ? "-" : `${signed(m.change24h)}%`} <span className="ap-k">24h · ±{fmtPx(m.conf)}</span></div>
          </div>
          <div className="flex min-w-0 flex-wrap content-start gap-x-5 gap-y-2.5 pt-1 text-[11.5px]">
            <HeadStat k="24h high" v={hi24 != null ? <span className="ap-up">{fmtPx(hi24)}</span> : "-"} />
            <HeadStat k="24h low" v={lo24 != null ? <span className="ap-dn">{fmtPx(lo24)}</span> : "-"} />
            <HeadStat k="24h volume" v={fmtCompact(m.volume24h)} />
            <HeadStat k="Open interest" v={<><span className="ap-up">{fmtCompact(m.longOi)}</span><span className="ap-k"> / </span><span className="ap-dn">{fmtCompact(m.shortOi)}</span></>} />
            <HeadStat k="Funding / countdown" v={<><span className={m.fundingLongHour >= 0 ? "ap-up" : "ap-dn"}>{signed(m.fundingLongHour * 100, 4)}%</span> <span className="ap-v">{String(Math.floor(fundIn / 60000)).padStart(2, "0")}:{String(Math.floor((fundIn % 60000) / 1000)).padStart(2, "0")}</span></>} />
            <HeadStat k="24h trades" v={String(m.trades24h)} />
            <HeadStat k="Turnover" v={fmtCompact(m.volume24h)} />
            <HeadStat k="Next dividend" v={stock && asset?.div?.next ? <span className="ap-v">{untilText(asset.div.next.at, now)}{asset.div.next.kind === "estimated" ? " est." : ""}</span> : <span className="ap-k">{stock ? "None set" : "None, crypto"}</span>} />
            <HeadStat k="Max leverage" v={`${m.maxLeverage}x`} />
          </div>
        </div>
      </div>

      <MarketStatus s={s} m={m} />
      <WhatsNewBanner />

      {/* mobile view switch */}
      <div role="tablist" className="ap ap-rule flex gap-6 border-b lg:hidden">
        {([["chart", "Chart"], ["quotes", "Order book"], ["dividends", stock ? "Dividends" : "Funding"], ["info", "Info"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={mview === k} onClick={() => setMview(k)} className={`relative min-h-[44px] text-[14.5px] font-semibold ${mview === k ? "ap-v" : "ap-k"}`}>{l}{mview === k && <motion.span layoutId="perp-mv" className="ap-tab-bar absolute inset-x-0 -bottom-px h-[2px] rounded-full" />}</button>
        ))}
      </div>

      <div className="grid gap-2.5 lg:grid-cols-[minmax(0,1fr)_280px_340px]">
        <div className="min-w-0 space-y-2.5">
          <div className={mview === "chart" ? "" : "hidden lg:block"}>{chart}</div>
          <div className={`lg:hidden ${mview === "quotes" ? "" : "hidden"}`}><Quotes s={s} m={m} /></div>
          <div className={`lg:hidden ${mview === "dividends" ? "" : "hidden"}`}><DividendFunding m={m} asset={asset} now={now} /></div>
          <div className={`lg:hidden ${mview === "info" ? "" : "hidden"}`}><div className="panel p-3"><Contract s={s} m={m} /></div></div>
          {tabsEl}
        </div>
        <div className="hidden min-w-0 space-y-2.5 lg:block">
          <Quotes s={s} m={m} />
        </div>
        <div className="hidden space-y-2.5 lg:block">
          <div className="panel p-3"><Ticket s={s} m={m} acct={acct} run={run} asset={asset} /></div>
          <AccountHealth s={s} acct={acct} />
          <DividendFunding m={m} asset={asset} now={now} />
        </div>
      </div>

      {/* mobile: sticky Long / Short above the nav, ticket in a bottom sheet */}
      <div className="ap ap-bar fixed inset-x-0 above-dock z-30 px-3 pb-2 pt-2 lg:hidden">
        <div className="ap-bar-in mx-auto grid max-w-[520px] grid-cols-2 gap-2 rounded-full p-1.5">
          <motion.button whileTap={{ scale: 0.97 }} onClick={() => setSheet(0)} className="ap-buy h-12 rounded-full text-[16px] font-semibold">Buy / Long</motion.button>
          <motion.button whileTap={{ scale: 0.97 }} onClick={() => setSheet(1)} className="ap-sell h-12 rounded-full text-[16px] font-semibold">Sell / Short</motion.button>
        </div>
      </div>
      <BottomSheet open={sheet !== null} onClose={() => setSheet(null)}>
        <div className="mb-3 flex items-center gap-2"><Logo symbol={m.symbol} size={22} /><span className="num text-sm font-bold text-ink">{m.underlying}-PERP</span><span className="num ml-auto text-sm text-ink">{fmtPx(m.price)}</span></div>
        <Ticket s={s} m={m} acct={acct} asset={asset} run={async (l, f) => { await run(l, f); setSheet(null); }} initialSide={sheet ?? 0} />
        <div className="mt-3"><AccountHealth s={s} acct={acct} /></div>
      </BottomSheet>

      {pairSheet}
      <TxSheet tx={tx} onClose={() => setTx({ state: "idle" })} />
      <Toasts toasts={toasts.toasts} dismiss={toasts.dismiss} />
    </div>
  );
}

/** honest quote panel: the program fills every size at Pyth ± confidence, capped by open interest and pool liquidity */
function Quotes({ s, m }: { s: PerpsState; m: PerpMarketLive }) {
  const [view, setView] = useState<"book" | "trades">("book");
  const ask = m.price + m.conf, bid = Math.max(0, m.price - m.conf);
  const capL = Math.max(0, m.maxOi - m.longOi), capS = Math.max(0, m.maxOi - m.shortOi);
  const steps = [1, 0.5, 0.25, 0.1, 0.05];
  const trades = s.trades.filter((t) => t.symbol === m.symbol);
  const maxT = Math.max(1, ...trades.slice(0, 18).map((t) => t.size));
  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line px-3 pt-2 text-[12px] font-semibold">
        {(["book", "trades"] as const).map((k) => (
          <button key={k} onClick={() => setView(k)} className={`relative pb-2 ${view === k ? "text-ink" : "text-dim hover:text-ink"}`}>{k === "book" ? "Quotes" : "Trades"}{view === k && <motion.span layoutId="q-tab" className="absolute inset-x-0 -bottom-px h-[2px] rounded bg-lime" />}</button>
        ))}
      </div>
      {view === "book" ? (
        <div className="text-[11px]">
          <div className="grid grid-cols-[1fr_1fr] px-3 py-1.5 text-[10px] text-faint"><span>Price (USD)</span><span className="text-right">Fills up to</span></div>
          {steps.map((f, i) => (
            <div key={`a${i}`} className="relative grid grid-cols-[1fr_1fr] px-3 py-[3px]">
              <motion.span initial={{ width: 0 }} animate={{ width: `${f * 100}%` }} className="absolute inset-y-0 right-0 bg-down/10" />
              <span className="num relative text-down">{fmtPx(ask)}</span><span className="num relative text-right text-ink">{fmtCompact(capL * f)}</span>
            </div>
          ))}
          <div className="flex items-center justify-between border-y border-line bg-surface-2/50 px-3 py-2">
            <span className={`num text-[15px] font-semibold ${(m.change24h ?? 0) >= 0 ? "text-up" : "text-down"}`}>{fmtPx(m.price)}</span>
            <span className="num text-[10px] text-faint">spread {fmtPx(ask - bid)}</span>
          </div>
          {steps.slice().reverse().map((f, i) => (
            <div key={`b${i}`} className="relative grid grid-cols-[1fr_1fr] px-3 py-[3px]">
              <motion.span initial={{ width: 0 }} animate={{ width: `${f * 100}%` }} className="absolute inset-y-0 right-0 bg-up/10" />
              <span className="num relative text-up">{fmtPx(bid)}</span><span className="num relative text-right text-ink">{fmtCompact(capS * f)}</span>
            </div>
          ))}
          <div className="flex justify-end px-3 py-2"><Info title="How fills work" size={15}><p>COUPON perps fill at the Pyth price plus or minus its confidence band. Bars show how much open interest is left on each side.</p></Info></div>
        </div>
      ) : (
        <div className="px-3 py-2">
          <div className="grid grid-cols-[1fr_1fr_auto] pb-1 text-[10px] text-faint"><span>Price</span><span className="text-right">Size</span><span className="w-10 text-right">Time</span></div>
          {!trades.length && <div className="py-6 text-center text-[11px] text-dim">No fills on this market yet</div>}
          <AnimatePresence initial={false}>
            {trades.slice(0, 18).map((t) => (
              <motion.div key={t.sig + t.kind} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} className="num relative grid grid-cols-[1fr_1fr_auto] py-[3px] text-[11px]">
                <span className="absolute inset-y-0 right-0" style={{ width: `${(t.size / maxT) * 100}%`, background: t.side === "long" ? "rgba(43,217,160,.08)" : "rgba(255,90,110,.08)" }} />
                <a href={perpsTx(t.sig)} target="_blank" rel="noreferrer" className="relative" style={{ color: t.side === "long" ? GREEN : RED }}>{fmtPx(t.price)}</a>
                <span className="relative text-right text-ink">{fmtUsd(t.size, 0)}</span>
                <span className="relative w-10 text-right text-faint">{timeAgo(t.ts)}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

/** COUPON's signature panel: funding and dividends as one number for longs */
function DividendFunding({ m, asset, now }: { m: PerpMarketLive | null; asset: Asset | undefined; now: number }) {
  const d = asset?.div;
  const stock = asset?.kind === "stock";
  const fundL = m ? m.fundingLongHour * 24 * 365 : null; // what longs receive per year at the current skew (negative = longs pay)
  const carry = stock && d?.payer ? d.yield : 0;
  const net = fundL != null ? carry + fundL : null;
  return (
    <div className="overflow-hidden rounded-[24px] bg-surface">
      <div className="flex items-center justify-between px-3 pt-3">
        <span className={`flex items-center gap-1.5 text-[12.5px] font-semibold ${stock ? "text-lime" : "text-ink"}`}>{stock && <CouponGlyph size={13} />}{stock ? "Dividends + funding" : "Funding"}</span>
        <span className="text-[10.5px] text-faint">per year, long side</span>
      </div>
      <div className="grid grid-cols-3 gap-2 px-3 py-3">
        <div><div className="lbl">Dividends</div><div className="num mt-1 text-[15px] font-semibold text-lime">{stock ? `+${(carry * 100).toFixed(2)}%` : "0%"}</div></div>
        <div><div className="lbl">Funding</div><div className={`num mt-1 text-[15px] font-semibold ${fundL == null ? "text-faint" : fundL < 0 ? "text-down" : "text-up"}`}>{fundL == null ? "Unavailable" : `${fundL >= 0 ? "+" : "-"}${Math.abs(fundL * 100).toFixed(2)}%`}</div></div>
        <div><div className="lbl">Net for longs</div><div className={`num mt-1 text-[15px] font-semibold ${net == null ? "text-faint" : net >= 0 ? "text-up" : "text-down"}`}>{net == null ? "Unavailable" : `${net >= 0 ? "+" : ""}${(net * 100).toFixed(2)}%`}</div></div>
      </div>
      {stock && d?.next && (
        <div className="mx-3 mb-3 flex items-center justify-between rounded-lg border border-dashed border-lime/30 px-3 py-2">
          <span className="text-[12px] text-ink">Next dividend in <span className="num font-semibold text-lime">{untilText(d.next.at, now)}</span></span>
          <span className="text-[10.5px] text-dim">{d.next.kind === "scheduled" ? "scheduled on chain" : "estimate"}</span>
        </div>
      )}
      <div className="flex justify-end border-t border-line px-3 py-2"><Info title={stock ? "Dividends on perps" : "Funding"} size={15}><p>
        {stock
          ? <>When {asset?.ticker} pays, the keeper books it on chain: every long is credited its share and every short pays it.{m ? ` Booked on this market so far: ${m.dividends}.` : ""} Funding is the live rate {m ? "from the program" : "once the market opens"}; dividends use the last 12 months.</>
          : <>Crypto pays no dividend. Funding moves with the long and short imbalance and settles every 10 minutes.</>}
      </p></Info></div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="shrink-0">
      <div className="text-[10px] text-faint">{k}</div>
      <div className="num mt-0.5 font-semibold text-ink">{v}</div>
    </div>
  );
}

type Run = (label: string, fn: () => Promise<{ sig: string; receipt: Omit<import("./parts").Receipt, "sig"> }>) => Promise<void>;

function Ticket({ s, m, acct, run, initialSide = 0, asset }: { s: PerpsState; m: PerpMarketLive; acct: Account; run: Run; initialSide?: Side; asset?: Asset }) {
  const [side, setSide] = useState<Side>(initialSide);
  const [kind, setKind] = useState<"market" | "limit">("market");
  const [levOpen, setLevOpen] = useState(false);
  const [cross, setCross] = useState(false);
  const [margin, setMargin] = useState("100");
  const [lev, setLev] = useState(10);
  const [limit, setLimit] = useState("");
  const [scale, setScale] = useState(false);
  const [scaleTo, setScaleTo] = useState("");
  const [scaleN, setScaleN] = useState(3);
  const [tpsl, setTpsl] = useState(false);
  const [tpN, setTpN] = useState(0);
  const [slN, setSlN] = useState(0);
  const [reduce, setReduce] = useState(false);
  const [reduceAmt, setReduceAmt] = useState("");
  const [slipBps, setSlipBps] = useSlippage();
  const [confirm, setConfirm] = useState(false);
  const [sizeMode, setSizeMode] = useState<"margin" | "usd" | "coin">("margin");
  const [sizeIn, setSizeIn] = useState("");
  useEffect(() => setSide(initialSide), [initialSide]);
  useEffect(() => setLimit(m.price.toFixed(2)), [m.symbol]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = s.params!;
  const long = side === 0;
  const fill = kind === "limit" ? Number(limit) || 0 : long ? m.price + m.conf : Math.max(0, m.price - m.conf);
  const sizeN = Math.max(0, Number(sizeIn) || 0);
  const M = sizeMode === "margin" ? Math.max(0, Number(margin) || 0) : sizeMode === "usd" ? sizeN / lev : fill > 0 ? (sizeN * fill) / lev : 0;
  const size = M * lev;
  const maxMargin = Math.max(0, (acct.balance ?? 0) / (1 + (lev * s.params!.openFeeBps) / 10_000));
  const pctOf = maxMargin > 0 ? Math.min(100, Math.round((M / maxMargin) * 100)) : 0;
  /** sets the size field from a share of what is available, in the field's own unit */
  const setPct = (f: number) => {
    const mg = Math.floor(maxMargin * f * 100) / 100;
    if (sizeMode === "margin") setMargin(String(mg));
    else if (sizeMode === "usd") setSizeIn(String(Math.floor(mg * lev * 100) / 100));
    else setSizeIn(fill > 0 ? String(Math.floor(((mg * lev) / fill) * 1e4) / 1e4) : "");
  };
  const switchMode = (k: "margin" | "usd" | "coin") => {
    if (k === sizeMode) return;
    if (k === "margin") setMargin(M ? String(Math.floor(M * 100) / 100) : "");
    else if (k === "usd") setSizeIn(size ? String(Math.floor(size * 100) / 100) : "");
    else setSizeIn(size && fill > 0 ? String(Math.floor((size / fill) * 1e4) / 1e4) : "");
    setSizeMode(k);
  };
  const scaleOn = scale && kind === "limit" && !reduce;
  const ladder = (() => {
    const a = Number(limit) || 0, b = Number(scaleTo) || 0;
    if (!scaleOn || !(a > 0) || !(b > 0)) return [] as number[];
    return Array.from({ length: scaleN }, (_, i) => a + ((b - a) * i) / (scaleN - 1));
  })();
  const curPos = acct.positions.find((x) => x.side === side && x.market.toBase58() === m.market);
  const otherPos = acct.positions.find((x) => x.side !== side && x.market.toBase58() === m.market);
  const curView = curPos ? positionView(curPos, m, s) : null;
  const fee = (size * p.openFeeBps) / 10_000;
  const unitsN = fill > 0 ? size / fill : 0;
  const maint = (size * p.maintBps) / 10_000;
  const liq = unitsN > 0 ? (long ? (maint + size - M) / unitsN : (size + M - maint) / unitsN) : 0;
  const bal = acct.balance ?? 0;
  const fundH = long ? m.fundingLongHour : m.fundingShortHour;
  const divCarry = long ? "receive" : "pay";
  const target = reduce ? acct.positions.find((x) => x.side === (long ? 1 : 0) && x.market.toBase58() === m.market) : undefined;
  const targetUsd = target ? Number(target.size) / 1e6 : 0;
  const reduceN = Math.min(targetUsd, Number(reduceAmt) || targetUsd);
  const reduceOnly = reduce;
  const oiLeft = m.maxOi - (long ? m.longOi : m.shortOi);
  const problem = !acct.owner ? null : reduceOnly ? (!target ? `No ${long ? "short" : "long"} to reduce` : kind === "limit" && !(Number(limit) > 0) ? "Enter a limit price" : !(reduceN > 0) ? "Enter a size" : null) : M <= 0 ? "Enter margin" : M + fee > bal ? "Not enough USDC" : size > oiLeft ? "Open interest cap" : kind === "limit" && !(Number(limit) > 0) ? "Enter a limit price" : scaleOn && ladder.length < 2 ? "Enter the last price"
    : tpsl && tpN > 0 && (long ? tpN <= fill : tpN >= fill) ? "Take profit is on the wrong side" : tpsl && slN > 0 && (long ? slN >= fill || slN <= liq : slN <= fill || slN >= liq) ? "Stop loss must sit between entry and liquidation" : null;

  const submit = () => run(`${long ? "Long" : "Short"} ${m.symbol} ${lev}x`, async () => {
    const usdc = new PublicKey(s.usdcMint);
    const market = new PublicKey(m.market), price = new PublicKey(m.priceAccount);
    const owner = acct.owner!;
    const sizeR = BigInt(Math.round(size * 1e6)), collR = BigInt(Math.round(M * 1e6));
    const nonce = BigInt(Date.now()) * 10n;
    let ixs;
    if (reduceOnly && target && kind === "market") {
      const full = reduceN >= targetUsd;
      const sig = await acct.send([closeIx(acct, s, m, target, full ? 0n : BigInt(Math.round(reduceN * 1e6)), slipBps)]);
      return { sig, receipt: { title: `${m.symbol} ${long ? "short" : "long"} reduced`, symbol: m.symbol, tone: "neutral" as const, lines: [["Reduced", full ? "Entire position" : fmtUsd(reduceN)], ["Est. exit", fmtPx(fill)], ["Max slippage", `${(slipBps / 100).toFixed(2)}%`]] as [string, string][] } };
    }
    if (reduceOnly && target) {
      const full = reduceN >= targetUsd;
      ixs = [perpsClient.placeOrder(owner, market, usdc, acct.ata!, nonce, ORDER_KIND.LIMIT_CLOSE, target.side, BigInt(Math.round(Number(limit) * 1e6)), full ? 0n : BigInt(Math.round(reduceN * 1e6)), 0n)];
      const sig = await acct.send(ixs);
      return { sig, receipt: { title: `Reduce only limit ${long ? "buy" : "sell"} placed`, symbol: m.symbol, tone: "neutral" as const, lines: [["Reduces", `${long ? "short" : "long"} ${full ? "· entire position" : fmtUsd(reduceN)}`], ["Limit price", fmtPx(Number(limit))], ["Never opens", "Reduce only"]] as [string, string][] } };
    }
    if (kind === "market") {
      const acceptable = BigInt(Math.round(acceptablePrice(long, fill, slipBps) * 1e6));
      ixs = [perpsClient.open(owner, market, price, usdc, acct.ata!, side, sizeR, collR, acceptable)];
      if (tpsl && tpN > 0) ixs.push(perpsClient.placeOrder(owner, market, usdc, acct.ata!, nonce + 1n, ORDER_KIND.TAKE_PROFIT, side, BigInt(Math.round(tpN * 1e6)), 0n, 0n));
      if (tpsl && slN > 0) ixs.push(perpsClient.placeOrder(owner, market, usdc, acct.ata!, nonce + 2n, ORDER_KIND.STOP_LOSS, side, BigInt(Math.round(slN * 1e6)), 0n, 0n));
    } else if (scaleOn) {
      // a ladder of limit opens from the first price to the last, equal size and margin each, in one transaction
      ixs = ladder.map((px, i) => perpsClient.placeOrder(owner, market, usdc, acct.ata!, nonce + BigInt(i), ORDER_KIND.LIMIT, side, BigInt(Math.round(px * 1e6)), sizeR / BigInt(ladder.length), collR / BigInt(ladder.length)));
    } else {
      ixs = [perpsClient.placeOrder(owner, market, usdc, acct.ata!, nonce, ORDER_KIND.LIMIT, side, BigInt(Math.round(Number(limit) * 1e6)), sizeR, collR)];
    }
    const sig = await acct.send(ixs);
    return {
      sig,
      receipt: {
        title: kind === "market" ? `${long ? "Long" : "Short"} ${m.symbol} opened` : scaleOn ? `${ladder.length} scaled limit ${long ? "buys" : "sells"} placed` : `Limit ${long ? "buy" : "sell"} placed`, symbol: m.symbol, tone: long ? "long" : "short",
        lines: [["Size", fmtUsd(size)], ["Margin", fmtUsd(M)], ["Leverage", `${lev}x`], [kind === "market" ? "Est. entry" : scaleOn ? "Prices" : "Limit price", scaleOn ? ladder.map((x) => fmtPx(x)).join(", ") : fmtPx(fill)], ["Fee", fmtUsd(fee)], ["Est. liquidation", fmtPx(liq)], ...(kind === "market" ? [["Max slippage", `${(slipBps / 100).toFixed(2)}%`] as [string, string]] : []), ...(kind === "market" && tpsl && tpN > 0 ? [["Take profit", fmtPx(tpN)] as [string, string]] : []), ...(kind === "market" && tpsl && slN > 0 ? [["Stop loss", fmtPx(slN)] as [string, string]] : [])],
      },
    };
  });

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 rounded-full bg-surface-3 p-1">
        <button onClick={() => setSide(0)} className={`h-9 rounded-full text-[13px] font-semibold transition-all ${long ? "bg-up on-up" : "text-dim hover:text-ink"}`}>Long</button>
        <button onClick={() => setSide(1)} className={`h-9 rounded-full text-[13px] font-semibold transition-all ${!long ? "bg-down text-white" : "text-dim hover:text-ink"}`}>Short</button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <div className="flex rounded-lg border border-line-2 p-0.5 text-[11px] font-semibold">
          <button onClick={() => setCross(true)} className={`flex-1 rounded-md py-1 ${cross ? "bg-surface-3 text-ink" : "text-dim"}`}>Cross</button>
          <button onClick={() => setCross(false)} className={`flex-1 rounded-md py-1 ${!cross ? "bg-surface-3 text-ink" : "text-dim"}`}>Isolated</button>
        </div>
        <button onClick={() => setLevOpen(true)} className="num flex items-center justify-center gap-1 rounded-lg border border-line-2 text-[12px] font-bold text-lime hover:border-lime/50">{lev}x <span className="text-[10px] text-dim">▾</span></button>
      </div>
      {cross && <div className="flex items-center justify-center gap-1 rounded-lg border border-warn/30 bg-warn/10 px-2.5 py-1.5 text-[11px] text-warn">Cross margin: Soon<Info title="Cross margin" size={14}><p>Cross margin is not in the program yet. Every position is isolated, so one bad trade can never touch your other margin.</p></Info></div>}
      <div className="flex justify-center gap-4 border-b border-line text-[12px] font-semibold">
        {([["market", "Market"], ["limit", "Limit"], ["tpsl", "TP / SL"]] as const).map(([k, l]) => {
          const on = k === "tpsl" ? kind === "market" && tpsl : kind === k && !(k === "market" && tpsl);
          return <button key={k} onClick={() => { if (k === "tpsl") { setKind("market"); setTpsl(true); } else { setKind(k); setTpsl(false); } }} className={`relative pb-1.5 ${on ? "text-ink" : "text-dim hover:text-ink"}`}>{l}{on && <motion.span layoutId={`tk-${m.symbol}`} className="absolute inset-x-0 -bottom-px h-[2px] rounded bg-lime" />}</button>;
        })}
      </div>
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-dim">Available</span>
        <span className="flex items-center gap-1.5">
          <span className="num font-semibold text-ink">{acct.owner ? `${fmtUsd(bal).replace("$", "")} USDC` : "Connect wallet"}</span>
          {FAUCET_ENABLED && <FaucetButton acct={acct} />}
        </span>
      </div>
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-dim">Position</span>
        <span className="num text-ink">{curView ? `${long ? "Long" : "Short"} ${fmtUsd(curView.size)} · ${curView.units.toFixed(4)} ${m.underlying}` : otherPos ? <span className="text-dim">{long ? "Short" : "Long"} {fmtUsd(Number(otherPos.size) / 1e6)} open</span> : "None"}</span>
      </div>
      {kind === "market" && <div className="flex justify-end"><SlippageControl bps={slipBps} onChange={setSlipBps} /></div>}
      {kind === "limit" && (
        <Field label={scaleOn ? "From price (USD)" : "Limit price (USD)"} value={limit} onChange={setLimit} hint={reduceOnly ? (long ? "buys back at or below" : "sells at or above") : long ? "fills at or below" : "fills at or above"} />
      )}
      {scaleOn && (
        <div className="grid grid-cols-[1fr_auto] gap-1.5">
          <Field label="To price (USD)" value={scaleTo} onChange={setScaleTo} hint={ladder.length ? `${ladder.length} orders, avg ${fmtPx(ladder.reduce((x, y) => x + y, 0) / ladder.length)}` : undefined} />
          <div className="flex items-center gap-0.5 rounded-lg border border-line-2 px-1">
            {[2, 3, 4, 5].map((n) => <button key={n} onClick={() => setScaleN(n)} aria-label={`${n} orders`} className={`num h-8 w-7 rounded text-[11px] font-semibold ${scaleN === n ? "bg-surface-3 text-lime" : "text-dim"}`}>{n}</button>)}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-dim">
        <label className="flex min-h-[28px] items-center gap-2">
          <input type="checkbox" checked={reduce} onChange={(e) => setReduce(e.target.checked)} className="accent-[#c8f560]" />
          Reduce only
          <Info title="Reduce only" size={13}><p>A reduce only order can only shrink your {long ? "short" : "long"} on this market. It never opens a new position or flips your side{kind === "limit" ? ", and it is cancelled if that position closes" : ""}.</p></Info>
        </label>
        {kind === "limit" && !reduce && (
          <label className="flex min-h-[28px] items-center gap-2">
            <input type="checkbox" checked={scale} onChange={(e) => { setScale(e.target.checked); if (e.target.checked && !scaleTo) setScaleTo((m.price * (long ? 0.98 : 1.02)).toFixed(m.price < 10 ? 4 : 2)); }} className="accent-[#c8f560]" />
            Scale
            <Info title="Scaled limit orders" size={13}><p>Splits the order into 2 to 5 equal limit orders spread evenly from the first price to the last. Each one escrows its share of the margin and fills on its own.</p></Info>
          </label>
        )}
        {kind === "market" && !reduce && (
          <label className="flex min-h-[28px] items-center gap-2">
            <input type="checkbox" checked={tpsl} onChange={(e) => setTpsl(e.target.checked)} className="accent-[#c8f560]" />
            TP / SL
          </label>
        )}
        {reduceOnly && <span className="num ml-auto text-faint">{target ? `${long ? "Short" : "Long"} ${fmtUsd(targetUsd)}` : `No ${long ? "short" : "long"} open`}</span>}
      </div>
      {reduceOnly ? (
        <Field label="Reduce size (USD)" value={reduceAmt} onChange={setReduceAmt} hint={target ? `max ${fmtUsd(targetUsd)}` : undefined} right={<button onClick={() => setReduceAmt(targetUsd ? String(targetUsd) : "")} className="text-[10px] font-bold text-lime">MAX</button>} />
      ) : <>
      <Field
        label={sizeMode === "margin" ? "Margin (USDC)" : sizeMode === "usd" ? "Size (USD order value)" : `Size (${m.underlying})`}
        value={sizeMode === "margin" ? margin : sizeIn}
        onChange={sizeMode === "margin" ? setMargin : setSizeIn}
        hint={sizeMode === "margin" ? `size ${fmtUsd(size)}` : `margin ${fmtUsd(M)}`}
        right={
          <span className="flex items-center gap-1.5">
            <select aria-label="Size unit" value={sizeMode} onChange={(e) => switchMode(e.target.value as "margin" | "usd" | "coin")} className="rounded-md border border-line-2 bg-surface-3 px-1 py-0.5 text-[10px] font-semibold text-ink outline-none">
              <option value="margin">Margin</option><option value="usd">USD</option><option value="coin">{m.underlying}</option>
            </select>
            <button onClick={() => setPct(1)} className="text-[10px] font-bold text-lime">MAX</button>
          </span>
        }
      />
      <div>
        <input type="range" min={0} max={100} step={1} value={pctOf} onChange={(e) => setPct(Number(e.target.value) / 100)} style={{ ["--fill" as string]: `${pctOf}%` }} className="w-full" aria-label="Percent of available" />
        <div className="mt-0.5 flex justify-between">{[0, 25, 50, 75, 100].map((f) => <button key={f} onClick={() => setPct(f / 100)} className={`num text-[10.5px] ${pctOf === f ? "text-lime" : "text-faint hover:text-ink"}`}>{f}%</button>)}</div>
      </div>
      <AnimatePresence initial={false}>
        {tpsl && kind === "market" && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="grid grid-cols-1 gap-2 overflow-hidden">
            <TpSlField kind="tp" side={side} entry={fill} size={size} margin={M} liq={liq} onPrice={setTpN} reset={`${m.symbol}${side}`} />
            <TpSlField kind="sl" side={side} entry={fill} size={size} margin={M} liq={liq} onPrice={setSlN} reset={`${m.symbol}${side}`} />
            <p className="text-[10px] leading-snug text-faint">One cancels the other: when either fills and the position is flat, the other is cancelled in the same transaction. Add partial or trailing exits from the position row.</p>
          </motion.div>
        )}
      </AnimatePresence>
      </>}
      {reduceOnly ? (
      <div className="space-y-1.5 rounded-xl border border-line bg-bg/50 p-2.5 text-[11px]">
        <KV k="Reduces" v={target ? `${long ? "short" : "long"} by ${fmtUsd(reduceN)}` : "No position"} />
        <KV k={kind === "market" ? `Est. exit (${long ? "ask" : "bid"})` : "Limit price"} v={fmtPx(kind === "market" ? fill : Number(limit) || 0)} />
        {kind === "market" && <KV k="Max slippage" v={`${(slipBps / 100).toFixed(2)}%`} />}
        <KV k={`Fee ${(p.openFeeBps / 100).toFixed(2)}%`} v={fmtUsd((reduceN * p.openFeeBps) / 10_000)} />
      </div>
      ) : (
      <div className="space-y-1.5 rounded-xl border border-line bg-bg/50 p-2.5 text-[11px]">
        <KV k="Liquidation price" v={<span className="text-warn">{fmtPx(liq)}</span>} />
        <KV k="Order value" v={`${fmtUsd(size)} · ${unitsN.toFixed(4)} ${m.underlying}`} />
        <KV k="Margin required" v={fmtUsd(M)} />
        {kind === "market" && <KV k="Slippage est. / max" v={`${((m.conf / Math.max(m.price, 1e-9)) * 100).toFixed(3)}% / ${(slipBps / 100).toFixed(2)}%`} />}
        <KV k={`Fees ${(p.openFeeBps / 100).toFixed(2)}% open + close`} v={`${fmtUsd(fee)} + ${fmtUsd(fee)}`} />
        <KV k="Funding, next hour" v={<span className={fundH >= 0 ? "text-up" : "text-down"}>{fundH >= 0 ? "receive" : "pay"} {fmtUsd(Math.abs(size * fundH), 4)}</span>} />
        <KV k="Cost" v={`${fmtUsd(M + fee)}`} />
        <KV k="Max at this leverage" v={fmtUsd(Math.min(oiLeft, (bal / (1 + (lev * p.openFeeBps) / 10_000)) * lev), 0)} />
        <KV k={kind === "market" ? `Est. entry (${long ? "ask" : "bid"})` : "Entry"} v={fmtPx(fill)} />
        <KV k="Funding now" v={<span className={fundH >= 0 ? "text-up" : "text-down"}>{signed(fundH * 100, 4)}%/h</span>} />
        {m.kind === "xstock" && <KV k="Dividends" v={<span className="text-lime">You {divCarry} each payout{asset?.div?.next ? `, next in ${untilText(asset.div.next.at)}` : ""}</span>} />}
      </div>
      )}
      {!acct.owner ? (
        <div className="h-11 rounded-xl bg-surface-2 text-center text-xs leading-[44px] text-dim">Preparing your trading wallet…</div>
      ) : (
        <button disabled={!!problem} onClick={() => setConfirm(true)} className={`h-11 w-full rounded-xl text-sm font-bold transition-all disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint ${long ? "bg-up on-up hover:brightness-110" : "bg-down text-white hover:brightness-110"}`}>
          {problem ?? (reduceOnly && kind === "market" ? `Reduce ${long ? "short" : "long"} at market` : kind === "market" ? `${long ? "Long" : "Short"} ${m.symbol} ${lev}x` : reduceOnly ? `Place reduce only ${long ? "buy" : "sell"}` : `Place limit ${long ? "buy" : "sell"}`)}
        </button>
      )}
      <BottomSheet always open={confirm} onClose={() => setConfirm(false)} title="Confirm order">
        <div className="space-y-3 pb-1">
          <div className="flex items-center gap-2.5"><Logo symbol={m.symbol} size={30} /><div><div className="text-[15px] font-semibold text-ink">{m.underlying}-PERP</div><div className={`text-[12px] font-semibold ${long ? "text-up" : "text-down"}`}>{long ? "Long" : "Short"} · {kind === "market" ? "Market" : "Limit"} · {cross ? "Cross" : "Isolated"} {lev}x</div></div></div>
          <div className="space-y-1.5 rounded-xl border border-line bg-bg/50 p-3 text-[12px]">
            <KV k="Margin" v={fmtUsd(M)} />
            <KV k="Position size" v={`${fmtUsd(size)} · ${unitsN.toFixed(4)} ${m.underlying}`} />
            <KV k={kind === "market" ? "Est. entry" : "Limit price"} v={fmtPx(fill)} />
            <KV k="Liquidation price" v={<span className="text-warn">{fmtPx(liq)}</span>} />
            {kind === "market" && tpsl && (tpN > 0 || slN > 0) && <KV k="TP / SL" v={`${tpN > 0 ? fmtPx(tpN) : "-"} / ${slN > 0 ? fmtPx(slN) : "-"}`} />}
            {kind === "market" && <KV k="Max slippage" v={`${(slipBps / 100).toFixed(2)}%`} />}
            {reduceOnly && <KV k="Reduce only" v={`${fmtUsd(reduceN)} of your ${long ? "short" : "long"}`} />}
            <KV k="Fee" v={fmtUsd(fee)} />
            <KV k="Total cost" v={<span className="font-semibold text-ink">{fmtUsd(M + fee)}</span>} />
          </div>
          <p className="text-[11px] text-dim">Fills at the Pyth price ± confidence. Funding settles every 10 minutes.</p>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setConfirm(false)} className="h-12 rounded-full bg-surface-2 text-[14px] font-semibold text-ink">Back</button>
            <button onClick={() => { setConfirm(false); submit(); }} className={`h-12 rounded-full text-[14px] font-semibold text-white ${long ? "bg-[#20b26c]" : "bg-[#ef454a]"}`}>Confirm {long ? "long" : "short"}</button>
          </div>
        </div>
      </BottomSheet>
      <BottomSheet always open={levOpen} onClose={() => setLevOpen(false)} title="Adjust leverage">
        <div className="pb-2">
          <div className="flex items-center justify-between rounded-xl border border-line-2 px-3 py-2">
            <button onClick={() => setLev(Math.max(1, lev - 1))} className="h-8 w-8 rounded-lg bg-surface-3 text-ink">−</button>
            <motion.span key={lev} initial={{ scale: 0.85 }} animate={{ scale: 1 }} className="num text-[26px] font-bold text-ink">{lev}x</motion.span>
            <button onClick={() => setLev(Math.min(m.maxLeverage, lev + 1))} className="h-8 w-8 rounded-lg bg-surface-3 text-ink">+</button>
          </div>
          <input type="range" min={1} max={m.maxLeverage} value={lev} onChange={(e) => setLev(Number(e.target.value))} style={{ ["--fill" as string]: `${((lev - 1) / (m.maxLeverage - 1)) * 100}%` }} className="mt-4 w-full" aria-label="Leverage" />
          <div className="mt-1.5 flex justify-between">{LEV_MARKS.filter((x) => x <= m.maxLeverage).map((x) => <button key={x} onClick={() => setLev(x)} className={`num text-[11px] ${lev === x ? "text-lime" : "text-faint hover:text-ink"}`}>{x}x</button>)}</div>
          <div className="mt-3 space-y-1 text-[11.5px]">
            <KV k="Max position" v={fmtUsd(Math.min(oiLeft, (bal / (1 + (lev * p.openFeeBps) / 10_000)) * lev), 0)} />
            <KV k="Liquidation moves" v={`${(100 / lev - p.maintBps / 100).toFixed(1)}% against you`} />
          </div>
          {lev >= 10 && <div className="mt-3 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[11px] text-warn">High leverage: a small move can liquidate the position.</div>}
          <button onClick={() => setLevOpen(false)} className="mt-4 h-11 w-full rounded-xl bg-lime text-sm font-bold text-bg">Confirm {lev}x</button>
        </div>
      </BottomSheet>
      <p className="text-[10px] leading-relaxed text-faint">Filled at the Pyth price {long ? "plus" : "minus"} its confidence band. Keeper bots liquidate below {(p.maintBps / 100).toFixed(1)}% maintenance and fill limit, take profit and stop loss orders.</p>
    </div>
  );
}

function FaucetButton({ acct }: { acct: Account }) {
  const [state, setState] = useState<"idle" | "busy" | string>("idle");
  if (!acct.owner) return null;
  return (
    <button
      onClick={async () => { setState("busy"); const r = await acct.faucet(); setState(r.msg); setTimeout(() => setState("idle"), 3000); }}
      className="rounded-full border border-lime/30 bg-lime/10 px-2 py-0.5 text-[10px] font-semibold text-lime hover:bg-lime/20"
    >
      {state === "idle" ? "Get assets" : state === "busy" ? "Minting…" : state}
    </button>
  );
}

function Field({ label, value, onChange, right, hint }: { label: string; value: string; onChange: (v: string) => void; right?: React.ReactNode; hint?: string }) {
  return (
    <label className="flex h-11 items-center gap-2 rounded-lg border border-line-2 bg-surface-2 px-2.5 focus-within:border-lime/60">
      <span className="min-w-0 flex-1">
        <span className="block text-[9px] leading-none text-dim">{label}{hint && <span className="text-faint"> · {hint}</span>}</span>
        <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} className="num mt-1 w-full min-w-0 bg-transparent text-sm font-semibold text-ink outline-none" />
      </span>
      {right}
    </label>
  );
}
function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3"><span className="text-dim">{k}</span><span className="num text-right text-ink">{v}</span></div>;
}

function Positions({ s, acct, run }: { s: PerpsState; acct: Account; run: Run }) {
  const [manage, setManage] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [slipBps] = useSlippage();
  const [sideF, setSideF] = useState<"all" | "long" | "short">("all");
  const alerts = useAlertRules();
  const liqAlert = alerts.rules.find((r) => r.kind === "liq");
  if (!acct.positions.length) return <Empty text="No open positions. Pick a side in the order ticket." />;
  const bySym = new Map(s.markets.map((m) => [m.market, m]));
  const closingP = acct.positions.find((p) => p.address.toBase58() === closing);
  const closingM = closingP ? bySym.get(closingP.market.toBase58()) : undefined;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-2 px-1">
        <div className="mr-auto flex rounded-md border border-line-2 p-0.5 text-[10.5px]">
          {(["all", "long", "short"] as const).map((k) => <button key={k} onClick={() => setSideF(k)} className={`rounded px-2 py-0.5 capitalize ${sideF === k ? "bg-surface-3 text-ink" : "text-dim"}`}>{k}</button>)}
        </div>
        <button onClick={() => (liqAlert ? alerts.remove(liqAlert.id) : alerts.add({ id: "liq-default", kind: "liq", pct: 10 }))} className={`h-7 rounded-lg border px-2.5 text-[11px] font-semibold ${liqAlert ? "border-lime/50 text-lime" : "border-line-2 text-dim hover:text-ink"}`} aria-pressed={!!liqAlert}>{liqAlert ? `Liq. alert at ${(liqAlert as { pct: number }).pct}%` : "Liquidation alert"}</button>
        <span className="num text-[10.5px] text-faint">Market closes use {(slipBps / 100).toFixed(2)}% max slippage</span>
        <button data-tap="perp-close-all" onClick={() => closeAll(acct, s, run, slipBps)} className="h-7 rounded-lg border border-line-2 px-2.5 text-[11px] font-semibold text-dim hover:border-down/60 hover:text-down">Close all</button>
      </div>
      {closingP && closingM && <CloseSheet open onClose={() => setClosing(null)} s={s} m={closingM} p={closingP} acct={acct} run={run} slipBps={slipBps} />}
      <div className="hidden grid-cols-[1.3fr_1fr_1fr_1fr_1fr_1fr_1.2fr_auto] gap-2 px-2 text-[10px] text-faint md:grid">
        <span>Market</span><span>Size</span><span>Entry</span><span>Mark</span><span>Liq.</span><span>Margin</span><span>PnL (ROE)</span><span className="w-[230px] text-right">Actions</span>
      </div>
      {acct.positions.filter((p) => sideF === "all" || (sideF === "long") === (p.side === 0)).map((p) => {
        const m = bySym.get(p.market.toBase58());
        const v = positionView(p, m, s);
        if (!m || !v) return null;
        const long = p.side === 0;
        const net = v.pnl + v.funding;
        const key = p.address.toBase58();
        const prot = protectionOf(p, acct.orders);
        const close = (frac: number) => run(`Close ${frac === 1 ? "" : "half of "}${m.symbol} ${long ? "long" : "short"}`, async () => {
          const size = frac === 1 ? 0n : (p.size * BigInt(Math.round(frac * 100))) / 100n;
          const sig = await acct.send([closeIx(acct, s, m, p, size, slipBps)]);
          return { sig, receipt: { title: `${m.symbol} ${long ? "long" : "short"} ${frac === 1 ? "closed" : "reduced"}`, symbol: m.symbol, tone: "neutral" as const, lines: [["Closed size", fmtUsd(v.size * frac)], ["Exit (est.)", fmtPx(long ? m.price - m.conf : m.price + m.conf)], ["PnL incl. funding", fmtUsd(net * frac)], ["Max slippage", `${(slipBps / 100).toFixed(2)}%`], ...(frac === 1 && prot.length ? [["TP/SL cancelled", String(prot.length)] as [string, string]] : [])] as [string, string][] } };
        });
        return (
          <div key={key} className="rounded-xl border border-line bg-bg/40 p-2.5">
            <div className="grid grid-cols-2 gap-2 text-xs md:grid-cols-[1.3fr_1fr_1fr_1fr_1fr_1fr_1.2fr_auto] md:items-center">
              <div className="col-span-2 flex items-center gap-2 md:col-span-1">
                <Logo symbol={m.symbol} size={22} />
                <span className="num font-bold text-ink">{m.symbol}</span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${long ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>{long ? "Long" : "Short"} {v.lev.toFixed(1)}x</span>
              </div>
              <Cell k="Size" v={fmtUsd(v.size)} />
              <Cell k="Entry" v={fmtPx(v.entry)} />
              <Cell k="Mark" v={fmtPx(v.mark)} />
              <Cell k="Liq." v={<span className="text-warn">{fmtPx(v.liq)}</span>} />
              <Cell k="Margin" v={fmtUsd(v.coll)} />
              <Cell k="PnL (ROE)" v={<span className={net >= 0 ? "text-up" : "text-down"}>{fmtUsd(net)} <span className="text-[10px]">({signed(v.roe * 100, 1)}%)</span></span>} />
              <div className="col-span-2 flex gap-1.5 md:col-span-1 md:w-[230px] md:justify-end">
                <button data-tap="perp-tpsl" onClick={() => setManage(manage === key ? null : key)} className="h-8 flex-1 rounded-lg border border-line-2 px-2 text-[11px] font-semibold text-ink hover:border-lime/50 md:flex-none">TP/SL</button>
                <button onClick={() => close(0.5)} className="h-8 flex-1 rounded-lg border border-line-2 px-2 text-[11px] font-semibold text-ink hover:border-lime/50 md:flex-none">50%</button>
                <button data-tap="perp-reverse" onClick={() => reverse(acct, s, m, p, run, slipBps)} className="h-8 flex-1 rounded-lg border border-line-2 px-2 text-[11px] font-semibold text-ink hover:border-lime/50 md:flex-none">Reverse</button>
                <button data-tap="perp-close" onClick={() => setClosing(key)} className="h-8 flex-1 rounded-lg bg-ink px-2.5 text-[11px] font-bold text-bg hover:bg-lime md:flex-none">Close</button>
              </div>
            </div>
            <div className="num mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 px-0.5 text-[10px] text-faint">
              <span>Value {fmtUsd(v.units * v.mark)}</span><span>Funding {v.funding >= 0 ? "received" : "paid"} {fmtUsd(Math.abs(v.funding), 4)}</span><span>Units {v.units.toFixed(4)}</span><span>Opened {timeAgo(p.openedTs)} ago</span>
            </div>
            {prot.length > 0 && manage !== key && <div className="mt-1.5"><ProtectionList orders={prot} s={s} m={m} p={p} acct={acct} run={run} /></div>}
            <AnimatePresence>{manage === key && <ProtectionPanel s={s} m={m} p={p} acct={acct} run={run} liq={v.liq} />}</AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

function Cell({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><div className="text-[10px] text-faint md:hidden">{k}</div><div className="num text-ink">{v}</div></div>;
}
function Empty({ text }: { text: string }) {
  return <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-line text-xs text-dim">{text}</div>;
}

function Fills({ trades, owner }: { trades: PerpTrade[]; owner?: string }) {
  const [onlyMine, setOnlyMine] = useState(false);
  const list = onlyMine && owner ? trades.filter((t) => t.wallet === owner) : trades;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between px-1 text-[11px]">
        <span className="text-dim">Recent fills</span>
        <label className="flex items-center gap-1.5 text-dim"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="accent-[#c8f560]" /> Mine</label>
      </div>
      {!list.length ? <Empty text="No fills yet." /> : (
        <div className="max-h-[320px] overflow-y-auto">
          <table className="w-full text-[11px]">
            <thead className="text-faint"><tr className="text-left"><th className="py-1 pl-1 font-normal">Time</th><th className="font-normal">Market</th><th className="font-normal">Type</th><th className="text-right font-normal">Price</th><th className="text-right font-normal">Size</th><th className="pr-1 text-right font-normal">Tx</th></tr></thead>
            <tbody className="num">
              {list.slice(0, 60).map((t, i) => (
                <tr key={t.sig + i} className="border-t border-line/60">
                  <td className="py-1.5 pl-1 text-dim">{timeAgo(t.ts)}</td>
                  <td className="text-ink">{t.symbol}</td>
                  <td className={t.side === "long" ? "text-up" : "text-down"}>{t.kind} {t.side}</td>
                  <td className="text-right text-ink">{fmtPx(t.price)}</td>
                  <td className="text-right text-ink">{fmtUsd(t.size, 0)}</td>
                  <td className="pr-1 text-right"><a href={perpsTx(t.sig)} target="_blank" rel="noreferrer" className="text-lime hover:underline">{short(t.sig, 4, 4)}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Tape({ trades }: { trades: PerpTrade[] }) {
  return (
    <div className="rounded-2xl border border-line bg-surface/60 p-3">
      <div className="mb-2 flex items-center justify-between text-[11px]"><span className="font-semibold text-ink">Recent fills</span><span className="text-faint">on-chain</span></div>
      {!trades.length ? <div className="py-6 text-center text-[11px] text-dim">No fills on this market yet</div> : (
        <div className="space-y-0.5">
          <AnimatePresence initial={false}>
            {trades.slice(0, 14).map((t) => (
              <motion.div key={t.sig + t.kind} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} className="num grid grid-cols-[1fr_1fr_auto] text-[11px]">
                <span style={{ color: t.side === "long" ? GREEN : RED }}>{fmtPx(t.price)}</span>
                <span className="text-right text-ink">{fmtUsd(t.size, 0)}</span>
                <span className="w-10 text-right text-faint">{timeAgo(t.ts)}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function Pool({ s, acct, run }: { s: PerpsState; acct: Account; run: Run }) {
  const [amt, setAmt] = useState("");
  const pool = s.pool!;
  const mineUsd = acct.lp * pool.sharePrice;
  const pairs = s.markets.map((m) => ({ market: new PublicKey(m.market), price: new PublicKey(m.priceAccount) }));
  const go = (kind: "deposit" | "withdraw") => run(kind === "deposit" ? "Deposit to the LP pool" : "Withdraw from the LP pool", async () => {
    const usdc = new PublicKey(s.usdcMint);
    const lpAta = getAssociatedTokenAddressSync(perpsClient.lpMint, acct.owner!, true, TOKEN_2022);
    const n = Number(amt);
    const raw = kind === "deposit" ? BigInt(Math.round(n * 1e6)) : BigInt(Math.round((n / pool.sharePrice) * 1e6));
    const sig = await acct.send([
      createAssociatedTokenAccountIdempotentInstruction(acct.owner!, lpAta, acct.owner!, perpsClient.lpMint, TOKEN_2022),
      perpsClient.lp(kind, acct.owner!, usdc, acct.ata!, lpAta, raw, 0n, pairs),
    ]);
    return { sig, receipt: { title: kind === "deposit" ? "Liquidity added" : "Liquidity withdrawn", symbol: "USDC", tone: "neutral" as const, lines: [["Amount", fmtUsd(n)], ["Share price", pool.sharePrice.toFixed(6)]] as [string, string][] } };
  });
  return (
    <div className="grid gap-3 md:grid-cols-[1.2fr_1fr]">
      <div className="grid grid-cols-2 gap-2 text-xs">
        <Box k="Pool value (NAV)" v={fmtUsd(pool.nav, 0)} />
        <Box k="LP share price" v={pool.sharePrice.toFixed(6)} />
        <Box k="Trader margin held" v={fmtUsd(pool.collateral, 0)} />
        <Box k="Traders' open PnL" v={<span className={pool.traderPnl <= 0 ? "text-up" : "text-down"}>{fmtUsd(pool.traderPnl)}</span>} />
        <Box k="Your LP" v={`${acct.lp.toFixed(2)} · ${fmtUsd(mineUsd)}`} />
        <Box k="Vault USDC" v={fmtUsd(pool.vault, 0)} />
      </div>
      <div className="space-y-2 rounded-xl border border-line bg-bg/40 p-3">
        <div className="flex items-center gap-1 text-xs font-semibold text-ink">Be the house<Info title="Liquidity pool" size={14}><p>The pool takes the other side of every trade and earns all trading and liquidation fees. Its value moves against traders&apos; PnL. Withdrawals keep margin, winners and a 10% open interest buffer covered.</p></Info></div>
        <Field label="Amount (USD)" value={amt} onChange={setAmt} />
        <div className="grid grid-cols-2 gap-2">
          <button disabled={!acct.owner || !(Number(amt) > 0)} onClick={() => go("deposit")} className="h-10 rounded-lg bg-lime text-xs font-bold text-bg disabled:bg-surface-2 disabled:text-faint">Deposit</button>
          <button disabled={!acct.owner || !(Number(amt) > 0) || acct.lp === 0} onClick={() => go("withdraw")} className="h-10 rounded-lg border border-line-2 text-xs font-bold text-ink disabled:text-faint">Withdraw</button>
        </div>
      </div>
    </div>
  );
}
function Box({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="rounded-xl border border-line bg-bg/40 p-2.5"><div className="text-[10px] text-faint">{k}</div><div className="num mt-1 text-sm font-semibold text-ink">{v}</div></div>;
}

function Contract({ s, m }: { s: PerpsState; m: PerpMarketLive }) {
  const p = s.params!;
  const rows: [string, React.ReactNode][] = [
    ["Program", <a key="p" href={perpsAddr(s.programId)} target="_blank" rel="noreferrer" className="text-lime hover:underline">{short(s.programId, 6, 6)}</a>],
    ["Market account", <a key="m" href={perpsAddr(m.market)} target="_blank" rel="noreferrer" className="text-lime hover:underline">{short(m.market, 6, 6)}</a>],
    ["Pyth feed", <span key="f">{m.pythSymbol} · {m.feedId.slice(0, 10)}…</span>],
    ["Price account", <a key="pa" href={perpsAddr(m.priceAccount)} target="_blank" rel="noreferrer" className="text-lime hover:underline">{short(m.priceAccount, 6, 6)}</a>],
    ["Dividend source", <span key="d">{m.kind === "xstock" ? <>xStock multiplier on mainnet · {short(m.mint, 4, 4)}</> : "None, crypto market"}</span>],
    ["Max leverage", `${m.maxLeverage}x`], ["Open interest cap", `${fmtCompact(m.maxOi)} per side`],
    ["Trading fee", `${(p.openFeeBps / 100).toFixed(2)}% open and close`], ["Maintenance margin", `${(p.maintBps / 100).toFixed(2)}%`], ["Liquidation fee", `${(p.liqFeeBps / 100).toFixed(2)}% to the liquidator`],
    ["Oracle limits", `${p.maxAge}s max age · ${(p.maxConfBps / 100).toFixed(2)}% max confidence`], ["Skew funding", `up to ${(p.fundBpsHour / 100).toFixed(2)}%/h, crowded side pays`],
  ];
  return (
    <div className="grid gap-x-6 sm:grid-cols-2">
      {rows.map(([k, v]) => <div key={k} className="flex items-center justify-between border-b border-line/60 py-2 text-[11px]"><span className="text-dim">{k}</span><span className="num text-right text-ink">{v}</span></div>)}
    </div>
  );
}

function MarketPicker({ open, onClose, markets, assets, onPick, active }: { open: boolean; onClose: () => void; markets: PerpMarketLive[]; assets: Asset[]; onPick: (s: string) => void; active: string }) {
  const [q, setQ] = useState("");
  const [f, setF] = useState<"all" | "crypto" | "stock">("all");
  const list = useMemo(() => PERP_SPECS.filter((sp) => (f === "all" || (f === "crypto" ? sp.kind === "crypto" : sp.kind === "xstock")) && (sp.symbol + sp.name + sp.underlying).toLowerCase().includes(q.toLowerCase())).map((sp) => ({ sp, live: markets.find((m) => m.symbol === sp.symbol), a: assets.find((x) => x.symbol === sp.symbol) })).sort((x, y) => Number(!!y.live) - Number(!!x.live)), [markets, assets, q, f]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[80] bg-bg/60 backdrop-blur-[8px]" onClick={onClose}>
          <motion.div initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -30, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 34 }} onClick={(e) => e.stopPropagation()} className="absolute inset-y-0 left-0 w-full max-w-md overflow-y-auto border-r border-line-2 bg-surface p-4">
            <div className="mb-3 flex items-center justify-between"><span className="text-sm font-semibold text-ink">Perpetual markets</span><button onClick={onClose} className="text-dim hover:text-ink">✕</button></div>
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="mb-2 h-10 w-full rounded-lg border border-line-2 bg-bg px-3 text-sm text-ink outline-none focus:border-lime/50" />
            <div className="mb-2"><Seg id="mp-f" size="sm" value={f} onChange={setF} items={[["all", "All"], ["crypto", "Crypto"], ["stock", "Stocks"]] as const} /></div>
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-2 pb-1 text-[10px] text-faint"><span>Market</span><span className="text-right">Price · 24h</span><span className="w-[72px] text-right">Dividend</span></div>
            {list.map(({ sp, live, a }) => {
              const px = live?.price ?? a?.price ?? null;
              const ch = live?.change24h != null ? live.change24h / 100 : a?.change24h ?? null;
              return (
                <button key={sp.symbol} onClick={() => onPick(sp.symbol)} className={`grid w-full grid-cols-[1fr_auto_auto] items-center gap-x-3 rounded-lg px-2 py-2.5 text-left hover:bg-surface-2 ${sp.symbol === active ? "bg-surface-2" : ""}`}>
                  <span className="flex items-center gap-2"><Logo symbol={sp.symbol} size={26} /><span><span className="flex items-center gap-1.5"><span className="num text-sm font-bold text-ink">{sp.underlying}-PERP</span><AssetChip kind={sp.kind === "xstock" ? "stock" : "crypto"} /></span><span className="block text-[10px] text-dim">{sp.name} · {live ? <span className="text-up">live</span> : "opening soon"}</span></span></span>
                  <span className="num text-right text-xs"><span className="block text-ink">{fmtPx(px)}</span><span className={(ch ?? 0) >= 0 ? "text-up" : "text-down"}>{ch == null ? "-" : `${signed(ch * 100)}%`}</span></span>
                  <span className="num w-[72px] text-right text-[11px]">{a?.div?.payer ? <span className="text-lime">{(a.div.yield * 100).toFixed(2)}%</span> : <span className="text-faint">None</span>}</span>
                </button>
              );
            })}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}


function HeadStat({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="shrink-0">
      <div className="ap-k whitespace-nowrap">{k}</div>
      <div className="num mt-0.5 whitespace-nowrap text-[13px] font-medium text-ink">{v}</div>
    </div>
  );
}
function Skeleton() {
  return <div data-skeleton="page" aria-busy="true" aria-label="Loading" className="space-y-3">{[80, 360, 200].map((h, i) => <div key={i} className="animate-pulse rounded-2xl border border-line bg-surface/50" style={{ height: h }} />)}</div>;
}
function NotLive({ s, error }: { s: PerpsState; error: string | null }) {
  const busy = /429|Too Many|timeout|fetch failed|ECONN/i.test(`${s.error ?? ""} ${error ?? ""}`);
  return (
    <div className="ap mx-auto max-w-xl pt-6 text-center">
      <div className="ap-chip mx-auto grid h-14 w-14 place-items-center rounded-full" aria-hidden>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 17l5-5 4 4 8-8" /><path d="M15 8h5v5" /></svg>
      </div>
      <h1 className="ap-v mt-4 text-[22px] font-semibold tracking-[-0.02em]">{busy ? "Perps are reconnecting" : "Perps are not listed yet"}</h1>
      <p className="ap-k mx-auto mt-2 max-w-[320px] text-[13.5px] leading-relaxed">
        {busy ? `The ${s.cluster} network is busy, so live marks are paused for a moment. This page retries on its own.` : `No markets are in the ${s.cluster} registry yet. Spot and predictions trade now.`}
      </p>
      <div className="mt-5 flex justify-center gap-2">
        <button type="button" onClick={() => window.location.reload()} className="ap-chip-on h-11 rounded-full px-5 text-[14px] font-semibold">Try again</button>
        <Link href="/app/markets" className="ap-chip inline-flex h-11 items-center rounded-full px-5 text-[14px] font-semibold">Markets</Link>
      </div>
    </div>
  );
}
