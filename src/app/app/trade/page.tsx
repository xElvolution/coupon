"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { useMarkets } from "@/components/useMarkets";
import { useVault, posOf } from "@/components/useVault";
import { ActionButton } from "@/components/app/ActionButton";
import { GasNote, TickerChips, TokenDot, TxModal } from "@/components/app/ui";
import { Fact, Info, Segment } from "@/components/v3/ui";
import TradeTabs from "@/components/ui/TradeTabs";
import { units, usd, pct } from "@/lib/format";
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
  const btn = <ActionButton label={cta} connectLabel="Connect wallet" disabled={bad} onClick={go} />;

  const perYear = m?.xPrice && m.trailingYield ? m.xPrice * m.trailingYield : null;
  const flip = () => { setSide(side === "sell" ? "buy" : "sell"); setAmt(""); };
  const TokenTag = ({ usdcTok }: { usdcTok: boolean }) => (
    <span className="flex shrink-0 items-center gap-2 rounded-full bg-white/[0.06] py-1 pl-1 pr-3">
      {usdcTok ? <span className="grid h-6 w-6 place-items-center rounded-full bg-[#2775CA] text-[10px] font-bold text-white">$</span> : m ? <TokenDot m={m} size={24} badge={kind} /> : null}
      <span className="text-[13px] font-semibold text-ink">{usdcTok ? "USDC" : `${m?.under ?? x} ${kind === "d" ? "coupon" : "share"}`}</span>
    </span>
  );

  return (
    <div>
      <TradeTabs />
      <div className="mx-auto max-w-[480px]">
        <Segment id="cv-kind" value={kind} onChange={(k) => { setKind(k); setAmt(""); }} items={[["d", "Dividend coupon"], ["p", "Price share"]] as const} className="mb-1" />
        <div className="mb-4 flex items-center justify-center gap-1 text-[12.5px] text-dim">
          {kind === "d" ? "Earn the dividends, skip the stock" : "The price, without the dividends"}
          <Info title={kind === "d" ? "Dividend coupon" : "Price share"}>
            <p>{kind === "d" ? `Pays you every ${m?.under ?? x} dividend for the next 12 months, for a fraction of the stock price.` : `Follows ${m?.under ?? x}'s price but skips its dividends for 12 months, so it costs less than the stock.`}</p>
            <p>{kind === "d" ? "Fair value is the stock price times the dividends it paid over the last 12 months." : "Fair value is the stock value minus the 12 month dividend coupon."} The pool opened near fair value; trades move it since.</p>
            <div className="text-[12.5px]">
              <Fact k="Stock price" v={usd(m?.xPrice)} />
              <Fact k="Yearly dividend" v={<span className="text-lime">{pct(m?.trailingYield, 2)}</span>} />
              <Fact k="Payouts last year" v={recent.length} />
              <Fact k="Fair value" v={usd(fair, 4)} />
              <Fact k="Pool depth" v={usd(depthUsd, 0)} />
              <Fact k="Fee" v={pct(FEE_BPS / 10_000, 2)} />
            </div>
            <p className="text-[12px] text-faint">Settles on Solana devnet in test USDC. <Link href={`/app/replay?x=${x}`} className="text-lime">Check on chain</Link></p>
          </Info>
        </div>
        <TickerChips markets={tradable} value={x} onChange={(k) => { setX(k); setAmt(""); }} page />

        <div className="glass mt-4 rounded-[28px] p-3 sm:p-4">
          <div className="relative space-y-1.5">
            <div className="rounded-[22px] bg-black/30 p-4 ring-1 ring-white/[0.06] focus-within:ring-lime/40">
              <div className="flex items-center justify-between text-[12px] text-dim"><span>You pay</span>{v.owner && <button onClick={() => setAmt(String(Math.floor(max * 100) / 100))} className="font-semibold text-lime">Max {units(balIn, 2)}</button>}</div>
              <div className="mt-2 flex items-center gap-3">
                <input inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} className="fig min-w-0 flex-1 bg-transparent text-[32px] font-semibold text-ink outline-none placeholder:text-faint" />
                <TokenTag usdcTok={side === "buy"} />
              </div>
            </div>
            <motion.button whileTap={{ rotate: 180, scale: 0.9 }} onClick={flip} aria-label="Switch direction" className="absolute left-1/2 top-1/2 z-10 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-lime text-bg shadow-[0_8px_24px_-8px_rgba(200,245,96,0.8)] ring-4 ring-[#0d1115]">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" /></svg>
            </motion.button>
            <div className="rounded-[22px] bg-black/20 p-4 ring-1 ring-white/[0.04]">
              <div className="text-[12px] text-dim">You get</div>
              <div className="mt-2 flex items-center gap-3">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div key={out.toFixed(4)} initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -6, opacity: 0 }} className={`fig min-w-0 flex-1 truncate text-[32px] font-semibold ${out > 0 ? "text-ink" : "text-faint"}`}>{out > 0 ? units(out, side === "sell" ? 2 : 4) : "0"}</motion.div>
                </AnimatePresence>
                <TokenTag usdcTok={side === "sell"} />
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-1.5 px-2 text-[12.5px]">
            <div className="flex justify-between"><span className="text-dim">Rate</span><span className="fig text-ink">{usd(exec ?? mid, kind === "d" ? 3 : 2)}</span></div>
            {kind === "d" && perYear != null && <div className="flex justify-between"><span className="text-dim">Pays / yr Est.</span><span className="fig text-lime">{usd(perYear, 2)}</span></div>}
            {impact != null && impact > 0.01 && <div className="flex justify-between"><span className="text-warn">Price impact</span><span className="fig text-warn">{pct(impact, 2)}</span></div>}
            <div className="flex items-center justify-between">
              <span className="text-dim">Slippage</span>
              <span className="flex gap-1">{SLIPS.map((sl) => <button key={sl} onClick={() => setSlip(sl)} className={`fig h-7 rounded-full px-2.5 text-[11px] font-semibold ${slip === sl ? "bg-lime/15 text-lime" : "text-dim hover:text-ink"}`}>{pct(sl, 1)}</button>)}</span>
            </div>
          </div>

          {(kind === "d" ? pos.d : pos.p) === 0n && side === "sell" && (
            <Link href={`/app/split?x=${x}`} className="mt-3 flex h-11 items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 text-[12.5px] text-dim hover:border-lime/40">
              None to sell yet <span className="font-semibold text-lime">Split first</span>
            </Link>
          )}
          <div className="mt-3 space-y-2"><GasNote sol={v.sol} />{btn}</div>
          {n > 0 && <div className="mt-2 text-center text-[11.5px] text-faint">Min. received {side === "sell" ? usd(fromRaw(minRaw, USDC_DECIMALS)) : units(fromRaw(minRaw, X_DECIMALS), 4)}</div>}
        </div>
      </div>

      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}

export default function TradePage() {
  return <Suspense><TradeInner /></Suspense>;
}
