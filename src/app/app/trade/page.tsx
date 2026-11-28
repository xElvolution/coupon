"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { useMarkets } from "@/components/useMarkets";
import { useVault, posOf } from "@/components/useVault";
import { ActionButton } from "@/components/app/ActionButton";
import { GasNote, TestNote, TickerChips, TokenDot, TxModal } from "@/components/app/ui";
import TradeTabs from "@/components/ui/TradeTabs";
import { units, usd, pct, dateUTC } from "@/lib/format";
import { FEE_BPS, USDC_DECIMALS, X_DECIMALS, fromRaw, swapOut, toRaw, type Side } from "@/lib/vault/sdk";

const SLIPS = [0.005, 0.01, 0.02];

function TradeInner() {
  const sp = useSearchParams();
  const { data, get } = useMarkets();
  const v = useVault();
  const [x, setX] = useState(sp.get("x") ?? "SPYx");
  const [side, setSide] = useState<"sell" | "buy">(sp.get("side") === "buy" ? "buy" : "sell");
  const [kind, setKind] = useState<Side>(sp.get("kind") === "p" ? "p" : "d");
  const [amt, setAmt] = useState("");
  const [slip, setSlip] = useState(0.01);
  const m = get(x);
  const cm = v.markets[x];
  const pos = posOf(v, x);
  const tradable = (data?.markets ?? []).filter((k) => (kind === "p" ? (v.loaded ? v.markets[k.x]?.hasPPool : true) : v.loaded ? v.markets[k.x]?.hasPool : k.trailingYield > 0));
  const tk = `${kind}${x}`;
  const rTok = kind === "d" ? cm?.reserveD ?? 0n : cm?.reserveP ?? 0n;
  const rUsd = kind === "d" ? cm?.reserveUsdc ?? 0n : cm?.reservePUsdc ?? 0n;
  const baseUnits = cm?.mBase ?? m?.multiplier ?? null;
  const baseValue = baseUnits != null && m?.xPrice != null ? baseUnits * m.xPrice : null;
  const fair = kind === "d" ? m?.fair ?? null : baseValue != null ? baseValue - (m?.fair ?? 0) : null;
  const n = Number(amt) || 0;
  const inDec = side === "sell" ? X_DECIMALS : USDC_DECIMALS;
  const outDec = side === "sell" ? USDC_DECIMALS : X_DECIMALS;
  const rIn = side === "sell" ? rTok : rUsd;
  const rOut = side === "sell" ? rUsd : rTok;
  const rawIn = toRaw(n, inDec);
  const rawOut = swapOut(rawIn, rIn, rOut);
  const out = fromRaw(rawOut, outDec);
  const minRaw = (rawOut * BigInt(Math.round((1 - slip) * 10_000))) / 10_000n;
  const mid = (kind === "d" ? cm?.poolPrice : cm?.pPoolPrice) ?? null;
  const exec = n > 0 && out > 0 ? (side === "sell" ? out / n : n / out) : null;
  const impact = exec && mid ? Math.abs(exec / mid - 1) : null;
  const balIn = side === "sell" ? fromRaw(kind === "d" ? pos.d : pos.p, X_DECIMALS) : fromRaw(v.usdc, USDC_DECIMALS);
  const max = balIn;
  const hasPool = kind === "d" ? !!cm?.hasPool : !!cm?.hasPPool;
  const bad = !hasPool || n <= 0 || rawOut === 0n || (!!v.owner && n > max + 1e-9);
  const cta = !hasPool ? (v.loaded ? `No pool for ${tk}` : "Loading pool") : n <= 0 ? "Enter an amount" : v.owner && n > max + 1e-9 ? (side === "sell" ? `Not enough ${tk}` : "Not enough test USDC") : side === "sell" ? `Sell ${units(n, 2)} ${tk}` : `Buy ${tk} for ${usd(n)}`;

  const go = async () => {
    if (!v.vault || !v.owner || bad || !cm) return;
    const ixs = side === "sell" ? v.vault.swapSell(v.owner, cm.dep, rawIn, minRaw, kind) : v.vault.swapBuy(v.owner, cm.dep, rawIn, minRaw, kind);
    const noun = kind === "d" ? "Coupon" : "Share";
    const ok = await v.run(side === "sell" ? `Sell ${units(n, 2)} ${tk}` : `Buy ${tk} with ${usd(n)}`, ixs, (sig) => ({
      action: side, symbol: x, badge: kind, sig, at: Date.now(), title: side === "sell" ? `${noun} sold` : `${noun} bought`,
      lines: side === "sell"
        ? [["Sold", `${units(n, 4)} ${tk}`], ["Average price", usd(exec, 4)], ["Minimum accepted", usd(fromRaw(minRaw, USDC_DECIMALS))], ["Received", `${units(out, 2)} test USDC`]]
        : [["Paid", `${units(n, 2)} test USDC`], ["Average price", usd(exec, 4)], ["Minimum accepted", `${units(fromRaw(minRaw, X_DECIMALS), 4)} ${tk}`], ["Received", `${units(out, 4)} ${tk}`]],
    }));
    if (ok) setAmt("");
  };

  const recent = (m?.bumps ?? []).filter((b) => Date.now() - new Date(b.at).getTime() < 365 * 864e5);
  const depthUsd = cm ? fromRaw(rUsd, USDC_DECIMALS) * 2 : null;
  const btn = <ActionButton label={cta} connectLabel="Connect a devnet wallet to trade" disabled={bad} onClick={go} />;

  const tokName = (k: Side) => (k === "d" ? "Dividend coupon" : "Price share");
  const perYear = m?.xPrice && m.trailingYield ? m.xPrice * m.trailingYield : null;
  const flip = () => { setSide(side === "sell" ? "buy" : "sell"); setAmt(""); };
  const TokenTag = ({ usdcTok }: { usdcTok: boolean }) => (
    <span className="flex shrink-0 items-center gap-2 rounded-full border border-line-2 bg-surface-2 py-1 pl-1 pr-3">
      {usdcTok ? <span className="grid h-6 w-6 place-items-center rounded-full bg-[#2775CA] text-[10px] font-bold text-white">$</span> : m ? <TokenDot m={m} size={24} badge={kind} /> : null}
      <span className="text-[13px] font-semibold text-ink">{usdcTok ? "USDC" : `${m?.under ?? x} ${kind === "d" ? "coupon" : "share"}`}</span>
    </span>
  );

  return (
    <div className="pb-10 md:pb-0">
      <TradeTabs right={<span className="num text-[11px] text-faint">Devnet · test USDC</span>} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,480px)_minmax(0,1fr)] lg:items-start">
        <div className="panel p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1 rounded-full border border-line-2 p-0.5">
              {(["d", "p"] as const).map((k) => (
                <button key={k} onClick={() => { setKind(k); setAmt(""); }} className={`relative h-8 rounded-full px-3 text-[12px] font-semibold ${kind === k ? "text-bg" : "text-dim"}`}>
                  {kind === k && <motion.span layoutId="cv-kind" className="absolute inset-0 rounded-full bg-lime" />}
                  <span className="relative">{tokName(k)}</span>
                </button>
              ))}
            </div>
            <span className="num text-[11px] text-dim">{v.owner ? `Balance ${units(balIn, 2)} ${side === "sell" ? "" : "USDC"}` : ""}</span>
          </div>
          <div className="mt-3"><TickerChips markets={tradable} value={x} onChange={(k) => { setX(k); setAmt(""); }} /></div>

          <div className="relative mt-3 space-y-1.5">
            <div className="rounded-2xl border border-line-2 bg-bg/60 p-3.5 focus-within:border-lime/50">
              <div className="flex items-center justify-between text-[11.5px] text-dim"><span>You pay</span>{v.owner && <button onClick={() => setAmt(String(Math.floor(max * 100) / 100))} className="font-semibold text-lime">Max</button>}</div>
              <div className="mt-1.5 flex items-center gap-3">
                <input inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} className="num min-w-0 flex-1 bg-transparent text-[28px] font-semibold text-ink outline-none placeholder:text-faint" />
                <TokenTag usdcTok={side === "buy"} />
              </div>
            </div>
            <motion.button whileTap={{ rotate: 180, scale: 0.9 }} onClick={flip} aria-label="Switch direction" className="absolute left-1/2 top-1/2 z-10 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-xl border-4 border-surface bg-surface-3 text-ink hover:text-lime">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" /></svg>
            </motion.button>
            <div className="rounded-2xl border border-line bg-bg/40 p-3.5">
              <div className="text-[11.5px] text-dim">You get</div>
              <div className="mt-1.5 flex items-center gap-3">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div key={out.toFixed(4)} initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -6, opacity: 0 }} className={`num min-w-0 flex-1 truncate text-[28px] font-semibold ${out > 0 ? "text-ink" : "text-faint"}`}>{out > 0 ? units(out, side === "sell" ? 2 : 4) : "0"}</motion.div>
                </AnimatePresence>
                <TokenTag usdcTok={side === "sell"} />
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-1.5 px-1 text-[12px]">
            <div className="flex justify-between"><span className="text-dim">Rate</span><span className="num text-ink">1 {kind === "d" ? "coupon" : "share"} = {usd(exec ?? mid, kind === "d" ? 3 : 2)}</span></div>
            {kind === "d" && perYear != null && <div className="flex justify-between"><span className="text-dim">Pays you about</span><span className="num text-lime">{usd(perYear, 2)} per coupon a year</span></div>}
            <div className="flex justify-between"><span className="text-dim">You get at least</span><span className="num text-ink">{n > 0 ? (side === "sell" ? usd(fromRaw(minRaw, USDC_DECIMALS)) : units(fromRaw(minRaw, X_DECIMALS), 4)) : "·"}</span></div>
            {impact != null && impact > 0.01 && <div className="flex justify-between"><span className="text-warn">Large order, price moves</span><span className="num text-warn">{pct(impact, 2)}</span></div>}
          </div>

          {(kind === "d" ? pos.d : pos.p) === 0n && side === "sell" && (
            <Link href={`/app/split?x=${x}`} className="mt-3 flex min-h-10 items-center justify-between gap-3 rounded-xl border border-dashed border-line-2 px-3.5 text-xs text-dim hover:border-lime/50">
              <span>You have no {tokName(kind).toLowerCase()} for {m?.under ?? x} yet</span><span className="text-lime">Split first →</span>
            </Link>
          )}
          <div className="mt-3">{btn}</div>

          <details className="group mt-3 rounded-xl border border-line px-3 py-2 text-[12px]">
            <summary className="cursor-pointer list-none text-dim marker:hidden">Settings and details <span className="float-right transition-transform group-open:rotate-180">⌄</span></summary>
            <div className="mt-2 space-y-1.5">
              <div className="flex items-center justify-between gap-3"><span className="text-dim">Slippage tolerance</span><span className="flex gap-1">{SLIPS.map((s) => <button key={s} onClick={() => setSlip(s)} className={`num h-7 rounded-full border px-2.5 text-[11px] ${slip === s ? "border-lime text-lime" : "border-line-2 text-dim"}`}>{pct(s, 1)}</button>)}</span></div>
              <div className="flex justify-between"><span className="text-dim">Trading fee</span><span className="num">{pct(FEE_BPS / 10_000, 2)}</span></div>
              <div className="flex justify-between"><span className="text-dim">Pool depth</span><span className="num">{usd(depthUsd, 0)}</span></div>
              <div className="flex justify-between"><span className="text-dim">Fair value (mainnet data)</span><span className="num">{usd(fair, 4)}</span></div>
              <GasNote sol={v.sol} />
            </div>
          </details>
        </div>

        <div className="space-y-3">
          <div className="stub div-glow rounded-2xl border border-lime/20 p-4">
            <div className="text-[12px] font-semibold text-lime">{kind === "d" ? "What a dividend coupon is" : "What a price share is"}</div>
            <p className="mt-1.5 text-[14px] leading-relaxed text-ink">
              {kind === "d"
                ? `It pays you every ${m?.under ?? x} dividend for the next 12 months. You don't need to own the stock, and it costs a fraction of it.`
                : `It follows ${m?.under ?? x}'s price but skips its dividends for 12 months, so it trades below the stock.`}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-3 border-t border-dashed border-line-2 pt-3">
              <div><div className="lbl">Stock price</div><div className="num mt-1 text-[15px] text-ink">{usd(m?.xPrice)}</div></div>
              <div><div className="lbl">Yearly dividend</div><div className="num mt-1 text-[15px] text-lime">{pct(m?.trailingYield, 2)}</div></div>
              <div><div className="lbl">Payouts last year</div><div className="num mt-1 text-[15px] text-ink">{recent.length}</div></div>
            </div>
          </div>
          <details className="panel group p-4 text-[12.5px]">
            <summary className="cursor-pointer list-none font-semibold text-ink marker:hidden">How the price is set <span className="float-right text-dim transition-transform group-open:rotate-180">⌄</span></summary>
            <div className="mt-3 space-y-2 text-dim">
              <p>{kind === "d" ? "Fair value is the stock price times the dividends it paid over the last 12 months, read from mainnet." : "Fair value is the stock value minus the 12 month dividend coupon."} The on chain pool opened near fair value; since then only trades move it.</p>
              <div className="num space-y-1 text-[11.5px]">
                {recent.slice().reverse().map((b) => <div key={b.at} className="flex justify-between"><span>{dateUTC(b.at)}</span><span className="text-lime">+{pct(b.next / b.prev - 1, 3)}</span></div>)}
              </div>
              <TestNote>Trades settle in the coupon_market pool on Solana devnet, paid in test USDC.</TestNote>
              <Link href={`/app/replay?x=${x}`} className="inline-block text-lime">Check it on chain ›</Link>
            </div>
          </details>
        </div>
      </div>

      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}

export default function TradePage() {
  return <Suspense><TradeInner /></Suspense>;
}
