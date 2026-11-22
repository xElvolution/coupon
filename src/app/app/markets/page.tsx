"use client";
import Sk from "@/components/Sk";
import { useMounted } from "@/components/useMounted";
import Link from "next/link";
import { motion } from "framer-motion";
import { useMarkets } from "@/components/useMarkets";
import { PageHead, TokenDot } from "@/components/app/ui";
import { usd, pct, ago, srcLabel, dateUTC } from "@/lib/format";
import { useSpotlight } from "@/components/useSpotlight";
import { useState } from "react";
import { usePerpsState } from "@/components/perps/usePerps";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { cents, endsIn, statusOf } from "@/components/predict/format";
import { Logo, fmtCompact, fmtPx, signed } from "@/components/perps/parts";

export default function Markets() {
  const mounted = useMounted();
  const { data, loading, error } = useMarkets();
  const ms = data?.markets ?? [];
  const spy = ms.find((m) => m.x === "SPYx");
  const paying = ms.filter((m) => m.trailingYield > 0);
  const s = useSpotlight(0);
  const last = spy?.bumps?.length ? spy.bumps[spy.bumps.length - 1] : null;
  const [tab, setTab] = useState<"coupons" | "perps" | "predict">("coupons");
  return (
    <div>
      <PageHead kicker="Markets" title="Dividend coupons," accent="priced live." sub="Every xStock with a dividend stream gets a 12 month coupon. Fair value is the live xStock price times the multiplier growth of the last 12 months." right={<div className="num text-xs text-dim">{data ? `Updated ${(mounted ? ago(Math.floor(data.at / 1000)) : "just now")}` : loading ? "Loading" : ""}{error ? " · partial data" : ""}</div>} />

      {/* mobile: proof that the numbers are real, one tap from the onchain replay */}
      <div className="card relative mt-6 overflow-hidden p-5 md:hidden">
        <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-lime/10 blur-2xl" />
        <div className="flex items-center justify-between gap-3">
          <span className="micro !text-[9px] text-lime">Proof · Solana mainnet</span>
          <span className="num text-[10px] text-faint">{last ? dateUTC(last.at) : <Sk />}</span>
        </div>
        <div className="mt-3 flex items-center gap-2 text-sm text-dim">{spy && <TokenDot m={spy} size={22} />}Last real SPYx dividend bump</div>
        <div className="num mt-1 text-[32px] leading-none text-ink">
          {last ? `+${(100 * (last.next / last.prev - 1)).toFixed(4)}` : <Sk />}
          <span className="ml-2 text-base text-dim">units per 100</span>
        </div>
        <div className="num mt-2 text-xs text-faint">{last ? `multiplier ${last.prev.toFixed(6)} → ${last.next.toFixed(6)}` : "reading the mint"}</div>
        <Link href="/app/replay?x=SPYx" className="btn btn-lime mt-4 h-11 w-full text-sm">Verify on chain <span className="arr">→</span></Link>
      </div>

      <div className="mt-4 grid gap-4 md:mt-8 md:grid-cols-3">
        <div {...s} className="card spot relative overflow-hidden p-6 md:col-span-2">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              {spy && <TokenDot m={spy} size={44} badge="d" />}
              <div>
                <div className="display text-3xl">dSPYx</div>
                <div className="text-sm text-dim">S&amp;P 500 · highest onchain dividend stream</div>
              </div>
            </div>
            <Link href="/app/trade?x=SPYx" className="btn btn-lime h-11 px-5 text-sm md:h-10">Trade <span className="arr">→</span></Link>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
            {[
              ["SPYx · live", usd(spy?.xPrice)],
              ["Trailing yield", pct(spy?.trailingYield, 3)],
              ["Coupon bid", usd(spy?.bid, 3)],
              ["Coupon ask", usd(spy?.ask, 3)],
            ].map(([a, b], i) => (
              <div key={a} className="bg-surface p-4"><div className="micro !text-[9px] text-dim">{a}</div><div className={`num mt-2 text-xl ${i === 3 ? "text-lime" : "text-ink"}`}>{b}</div></div>
            ))}
          </div>
        </div>
        <div className="card p-6">
          <div className="micro !text-[9px] text-dim">Coverage</div>
          <div className="num mt-3 text-5xl text-ink">{paying.length || <Sk />}<span className="text-2xl text-faint">/{ms.length || <Sk />}</span></div>
          <div className="mt-2 text-sm text-dim">xStocks with real multiplier bumps in the last 12 months.</div>
          <div className="mt-6 space-y-2 text-xs">
            <div className="flex justify-between"><span className="text-dim">Prices</span><span className="num">{spy?.priceSource === "pyth" ? "Pyth Hermes" : "Jupiter live + Pyth"}</span></div>
            <div className="flex justify-between"><span className="text-dim">Multipliers</span><span className="num">Solana mainnet</span></div>
            <div className="flex justify-between"><span className="text-dim">Vault</span><span className="num text-share">Devnet program</span></div>
          </div>
        </div>
      </div>

      <div className="mt-6 flex items-center gap-1 rounded-full border border-line-2 bg-surface/70 p-1 text-sm sm:w-fit">
        {([["coupons", "Coupons"], ["perps", "Perps"], ["predict", "Predictions"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`relative flex-1 rounded-full px-4 py-1.5 font-medium sm:flex-none ${tab === k ? "text-bg" : "text-dim hover:text-ink"}`}>
            {tab === k && <motion.span layoutId="mk-tab" className="absolute inset-0 rounded-full bg-lime" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
            <span className="relative">{l}</span>
          </button>
        ))}
      </div>
      {tab === "perps" && <PerpsTable />}
      {tab === "predict" && <PredictTable />}

      <div className={`card mt-4 overflow-hidden ${tab === "coupons" ? "" : "hidden"}`}>
        <div className="hidden grid-cols-[1.6fr_1fr_1fr_1fr_0.9fr_1fr_1fr_1.1fr] gap-3 border-b border-line px-6 py-3 lg:grid">
          {["Asset", "Live price", "Pyth feed", "Multiplier", "Yield 12m", "Coupon bid", "Coupon ask", ""].map((h) => <div key={h} className="micro !text-[9px] text-faint">{h}</div>)}
        </div>
        {(ms.length ? ms : Array.from({ length: 6 }, () => null)).map((m, i) => (
          <motion.div key={m?.x ?? i} initial={{ y: 14 }} animate={{ y: 0 }} transition={{ delay: Math.min(i * 0.035, 0.25), duration: 0.35 }} className="grid grid-cols-2 items-center gap-3 border-b border-line px-6 py-4 transition-colors last:border-0 hover:bg-surface-2/60 lg:grid-cols-[1.6fr_1fr_1fr_1fr_0.9fr_1fr_1fr_1.1fr]">
            <div className="col-span-2 flex items-center gap-3 lg:col-span-1">
              {m ? <TokenDot m={m} badge="d" /> : <span className="h-9 w-9 animate-pulse rounded-full bg-surface-2" />}
              <div><div className="num text-[15px] text-ink">{m?.x ?? <Sk />}</div><div className="text-xs text-dim">{m?.name ?? "Loading"}</div></div>
            </div>
            <Cell l="Live price" v={usd(m?.xPrice)} sub={m ? srcLabel(m.priceSource) : undefined} />
            <Cell l="Pyth feed" v={usd(m?.pythX)} sub={m?.pythXPublish ? `updated ${dateUTC(m.pythXPublish)}` : undefined} />
            <Cell l="Multiplier" v={m?.multiplier?.toFixed(6) ?? <Sk />} />
            <Cell l="Yield 12m" v={m ? (m.trailingYield > 0 ? pct(m.trailingYield, 3) : "None") : <Sk />} accent={!!m && m.trailingYield > 0} />
            <Cell l="Coupon bid" v={m ? (m.trailingYield > 0 ? usd(m.bid, 3) : "None") : <Sk />} />
            <Cell l="Coupon ask" v={m ? (m.trailingYield > 0 ? usd(m.ask, 3) : "None") : <Sk />} />
            <div className="col-span-2 flex justify-end gap-2 lg:col-span-1">
              {m && m.trailingYield > 0 ? (
                <>
                  <Link href={`/app/replay?x=${m.x}`} className="inline-flex h-11 items-center px-2 text-xs text-dim underline decoration-line-2 underline-offset-4 hover:text-lime md:h-9">Verify</Link>
                  <Link href={`/app/split?x=${m.x}`} className="btn btn-line h-11 px-4 text-xs md:h-9 md:px-3.5">Split</Link>
                  <Link href={`/app/trade?x=${m.x}`} className="btn btn-lime h-11 px-4 text-xs md:h-9 md:px-3.5">Trade</Link>
                </>
              ) : m ? <span className="text-xs text-faint">No dividend stream</span> : null}
            </div>
          </motion.div>
        ))}
      </div>
      <p className={`mt-4 text-xs text-faint ${tab === "coupons" ? "" : "hidden"}`}>Coupon price per d token = live xStock price (Jupiter on Solana, or Pyth Hermes when keyed) × trailing 12 month multiplier growth. The Pyth feed column shows the last value published to the Pyth price account on Solana. Bid is 8% under fair value, ask is 5% under. Multiplier history from the xStocks public API, current multiplier read from each mint on Solana mainnet.</p>
    </div>
  );
}

function Cell({ l, v, accent, sub }: { l: string; v: React.ReactNode; accent?: boolean; sub?: string }) {
  return (
    <div>
      <div className="micro !text-[9px] text-faint lg:hidden">{l}</div>
      <div className={`num text-sm ${accent ? "text-lime" : "text-ink"}`}>{v}</div>
      {sub && <div className="num text-[10px] text-faint">{sub}</div>}
    </div>
  );
}

function PerpsTable() {
  const { data } = usePerpsState(4000);
  const ms = data?.markets ?? [];
  return (
    <div className="card mt-4 overflow-hidden">
      <div className="hidden grid-cols-[1.5fr_1fr_0.8fr_1.2fr_1fr_1fr_0.8fr] gap-3 border-b border-line px-6 py-3 lg:grid">
        {["Perpetual", "Mark", "24h", "Open interest L / S", "Funding 1h", "Dividend multiplier", ""].map((h) => <div key={h} className="micro !text-[9px] text-faint">{h}</div>)}
      </div>
      {!ms.length && <div className="px-6 py-8 text-center text-sm text-dim">{data ? "Perps markets are not reachable right now." : "Loading perps…"}</div>}
      {ms.map((m, i) => (
        <motion.div key={m.symbol} initial={{ y: 12 }} animate={{ y: 0 }} transition={{ delay: Math.min(i * 0.03, 0.2) }} className="grid grid-cols-2 items-center gap-3 border-b border-line px-6 py-3.5 last:border-0 hover:bg-surface-2/60 lg:grid-cols-[1.5fr_1fr_0.8fr_1.2fr_1fr_1fr_0.8fr]">
          <div className="col-span-2 flex items-center gap-3 lg:col-span-1">
            <Logo symbol={m.symbol} size={34} />
            <div><div className="num text-[15px] text-ink">{m.symbol}-PERP <span className="ml-1 rounded bg-lime/15 px-1.5 py-0.5 text-[10px] font-bold text-lime">{m.maxLeverage}x</span></div><div className="text-xs text-dim">{m.name}</div></div>
          </div>
          <Cell l="Mark" v={fmtPx(m.price)} />
          <Cell l="24h" v={<span className={(m.change24h ?? 0) >= 0 ? "text-[#16C784]" : "text-[#EA3943]"}>{m.change24h == null ? "·" : `${signed(m.change24h)}%`}</span>} />
          <Cell l="Open interest" v={<><span className="text-[#16C784]">{fmtCompact(m.longOi)}</span><span className="text-faint"> / </span><span className="text-[#EA3943]">{fmtCompact(m.shortOi)}</span></>} />
          <Cell l="Funding 1h (long)" v={<span className={m.fundingLongHour >= 0 ? "text-[#16C784]" : "text-[#EA3943]"}>{signed(m.fundingLongHour * 100, 4)}%</span>} />
          <Cell l="Multiplier" v={`×${m.multiplier.toFixed(6)}`} />
          <div className="col-span-2 flex justify-end lg:col-span-1">
            <Link href={`/app/perps?m=${m.symbol}`} className="btn btn-lime h-11 px-4 text-xs md:h-9 md:px-3.5">Trade</Link>
          </div>
        </motion.div>
      ))}
      {data && <div className="border-t border-line px-6 py-3 text-[11px] text-faint">{data.cluster === "local" ? "Local validator. Marks are live xStock prices written as Pyth price accounts until the devnet Pyth feed is connected." : `Pyth marks on ${data.cluster}.`}</div>}
    </div>
  );
}

function PredictTable() {
  const { markets, error } = usePredictMarkets();
  const ms = (markets ?? []).slice().sort((a, b) => Number(a.resolved) - Number(b.resolved) || a.endTs - b.endTs);
  return (
    <div className="card mt-4 overflow-hidden">
      <div className="hidden grid-cols-[2.4fr_0.8fr_0.9fr_0.9fr_0.8fr] gap-3 border-b border-line px-6 py-3 lg:grid">
        {["Market", "YES", "Volume", "Ends", ""].map((h) => <div key={h} className="micro !text-[9px] text-faint">{h}</div>)}
      </div>
      {!markets && <div className="px-6 py-8 text-center text-sm text-dim">{error ? "Prediction markets are not reachable right now." : "Loading markets…"}</div>}
      {ms.map((m) => {
        const st = statusOf(m);
        return (
          <div key={m.spec.market} className="grid grid-cols-2 items-center gap-3 border-b border-line px-6 py-3.5 last:border-0 hover:bg-surface-2/60 lg:grid-cols-[2.4fr_0.8fr_0.9fr_0.9fr_0.8fr]">
            <div className="col-span-2 flex items-center gap-3 lg:col-span-1">
              <Logo symbol={m.spec.symbol} size={30} />
              <div className="min-w-0"><div className="line-clamp-1 text-sm text-ink">{m.spec.question}</div><div className="text-[11px] text-dim">{m.spec.kind === "dividend" ? "Dividend" : "Price"} · pm-AMM devnet</div></div>
            </div>
            <Cell l="YES" v={m.resolved ? (m.winner === "yes" ? "Won" : "Lost") : cents(m.price)} accent={!m.resolved} />
            <Cell l="Volume" v={usd(m.volume, 0)} />
            <Cell l="Ends" v={st === "live" ? endsIn(m.endTs) : st === "awaiting" ? "Settling" : "Settled"} />
            <div className="col-span-2 flex justify-end lg:col-span-1">
              <Link href={`/app/predictions/${m.spec.market}`} className="btn btn-line h-11 px-4 text-xs md:h-9 md:px-3.5">Open</Link>
            </div>
          </div>
        );
      })}
    </div>
  );
}
