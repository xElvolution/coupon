"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useMarkets } from "@/components/useMarkets";
import { SELL_DISCOUNT } from "@/lib/markets";
import { usd } from "@/lib/format";
import Reveal from "./Reveal";

const CHIPS = [1, 5, 10, 25] as const;

type Side = "seller" | "buyer";
type SellerChoice = "y1" | "y2";
type BuyerChoice = "income" | "shares";

export default function WhoBuys() {
  const [side, setSide] = useState<Side>("seller");
  const [sellerChoice, setSellerChoice] = useState<SellerChoice>("y1");
  const [buyerChoice, setBuyerChoice] = useState<BuyerChoice>("income");
  const [amt, setAmt] = useState<number | "other">(5);
  const [other, setOther] = useState("50");
  const reduced = useReducedMotion();
  const aRef = useRef<HTMLDivElement>(null);
  const bRef = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  const { get } = useMarkets();
  const spy = get("SPYx");
  const y = spy?.trailingYield ?? 0;
  const px = spy?.xPrice ?? 0;
  const units = typeof amt === "number" ? amt : Math.max(0, Number(other) || 0);
  const years = side === "seller" ? (sellerChoice === "y2" ? 2 : 1) : 1;
  const divUsd = units * y * px * years;
  const cash = divUsd * (1 - SELL_DISCOUNT);
  const ready = px > 0 && y > 0;

  useLayoutEffect(() => {
    const measure = () => setH(Math.max(aRef.current?.offsetHeight ?? 0, bRef.current?.offsetHeight ?? 0));
    measure();
    const ro = new ResizeObserver(measure);
    if (aRef.current) ro.observe(aRef.current);
    if (bRef.current) ro.observe(bRef.current);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [amt, other, sellerChoice, buyerChoice, side, ready]);

  const flip = (to?: Side) => setSide((s) => to ?? (s === "seller" ? "buyer" : "seller"));

  const chips = (
    <div className="flex flex-wrap justify-center gap-1.5">
      {CHIPS.map((n) => (
        <button key={n} type="button" aria-pressed={amt === n} onClick={() => setAmt(n)}
          className={`h-9 rounded-full px-3 font-mono text-[13px] ${amt === n ? "border border-[#9945FF] bg-[#9945FF]/15 text-[#F3ECFF]" : "border border-white/10 bg-white/[0.04] text-white/70"}`}>{n}</button>
      ))}
      <button type="button" aria-pressed={amt === "other"} onClick={() => setAmt("other")}
        className={`h-9 rounded-full px-3 font-mono text-[13px] ${amt === "other" ? "border border-[#9945FF] bg-[#9945FF]/15 text-[#F3ECFF]" : "border border-white/10 bg-white/[0.04] text-white/70"}`}>Other</button>
      {amt === "other" && (
        <input inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="SPYx amount"
          className="h-9 w-20 rounded-full border border-[#9945FF] bg-transparent px-3 font-mono text-[13px] text-[#F3ECFF] outline-none" />
      )}
      <span className="self-center font-mono text-[12px] text-white/50">SPYx</span>
    </div>
  );

  const row = (k: string, v: string, sub?: string) => (
    <div className="flex items-baseline justify-between gap-4 border-t border-white/10 py-3 first:border-t-0 first:pt-0">
      <div>
        <div className="text-[13px] text-white/60">{k}</div>
        {sub && <div className="mt-0.5 text-[11px] text-white/40">{sub}</div>}
      </div>
      <div className="font-mono text-[22px] font-semibold leading-none tracking-[-0.03em] text-[#C9A2FF] sm:text-[26px]">{v}</div>
    </div>
  );

  const choice = (opts: [string, string, boolean, () => void][]) => (
    <div className="grid grid-cols-2 gap-1.5">
      {opts.map(([id, label, on, fn]) => (
        <button key={id} type="button" aria-pressed={on} onClick={fn}
          className={`min-h-11 rounded-[12px] px-3 py-2 text-left text-[13px] font-semibold leading-tight ${on ? "border border-[#9945FF] bg-[#9945FF]/20 text-white" : "border border-white/10 bg-white/[0.04] text-white/70"}`}>{label}</button>
      ))}
    </div>
  );

  const face = (id: Side) => {
    const seller = id === "seller";
    return (
      <div className="relative overflow-hidden rounded-[24px] border border-white/10 bg-[#120a28] p-4 sm:p-5">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(80%_80%_at_50%_0%,rgba(153,69,255,0.35),transparent_70%)]" />
        <div className="relative">
          <div className="text-[13px] font-medium text-[#C9A2FF]">{seller ? "Seller · holds SPYx" : "Buyer · wants yield"}</div>
          <div className="display mt-1.5 text-[24px] leading-[1.1] tracking-[-0.04em] text-white sm:text-[28px]">{seller ? "Cash now, shares kept." : "Dividends at a discount."}</div>
          <p className="mt-1.5 text-[13.5px] leading-5 text-white/65">{seller ? "Sell a year of dividend income today and keep your index exposure." : "Buy the coupon below fair value and collect every dividend until it matures."}</p>
          <div className="mt-4 rounded-[16px] border border-white/10 bg-[#0a0618] p-3.5 sm:p-4">
            {seller
              ? choice([["y1", "Sell 1 year of income", sellerChoice === "y1", () => setSellerChoice("y1")], ["y2", "Sell 2 years", sellerChoice === "y2", () => setSellerChoice("y2")]])
              : choice([["income", "Buy income stream", buyerChoice === "income", () => setBuyerChoice("income")], ["shares", "Buy discounted shares", buyerChoice === "shares", () => setBuyerChoice("shares")]])}
            <div className="mt-3">{chips}</div>
            <div className="mt-3">
              {seller ? (
                <>
                  {row("Paid today", ready ? usd(cash) : "", "Estimate, from the last 12 months of onchain yield, after the live discount to fair value.")}
                  {row("You keep", "100% pSPYx", `${units || 0} pSPYx keeps the price of the stock.`)}
                </>
              ) : buyerChoice === "income" ? (
                <>
                  {row("You pay today", ready ? usd(cash) : "", "Estimate. Coupons are bid below fair value.")}
                  {row("You collect", ready ? usd(divUsd) : "", "Estimate of dividend value over the term, from trailing onchain yield.")}
                </>
              ) : (
                <>
                  {row("You pay today", ready ? usd(units * px * (1 - SELL_DISCOUNT * 0.5)) : "", "Estimate for the price-share side, marked off the live SPYx price.")}
                  {row("You keep", `${units || 0} pSPYx`, "The share follows the stock. Income is sold off.")}
                </>
              )}
            </div>
          </div>
          <div className="mt-3 flex items-center gap-1.5 text-[12px] text-white/45">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M3 12a9 9 0 1 0 9-9" /><path d="M3 4v8h8" /></svg>
            Flip
          </div>
        </div>
      </div>
    );
  };

  return (
    <section id="sides" className="mx-auto max-w-[720px] scroll-mt-24 overflow-x-clip px-5 py-10 sm:px-8 sm:py-24">
      <Reveal>
        <div className="micro !text-[10px] text-lime">Two sides of one coupon</div>
        <h2 className="display mt-3 text-[clamp(2rem,8vw,3.4rem)] leading-[1.05]">Flip the card.</h2>
      </Reveal>
      <div className="mt-6 flex justify-center">
        <div className="relative flex rounded-full bg-surface-3 p-1" role="tablist" aria-label="Seller or buyer">
          {(["seller", "buyer"] as const).map((k) => (
            <button key={k} role="tab" aria-selected={side === k} onClick={() => flip(k)}
              className={`relative h-10 min-w-[96px] rounded-full px-5 text-[14px] font-semibold capitalize ${side === k ? "text-white" : "text-dim"}`}>
              {side === k && <motion.span layoutId="side-pill" className="absolute inset-0 rounded-full bg-[#110a26]" transition={{ type: "spring", stiffness: 420, damping: 32 }} />}
              <span className="relative">{k}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="relative mt-5">
        <div aria-hidden className="invisible grid">
          <div ref={aRef} className="col-start-1 row-start-1">{face("seller")}</div>
          <div ref={bRef} className="col-start-1 row-start-1">{face("buyer")}</div>
        </div>
        <div className="absolute inset-0 overflow-x-clip" style={{ perspective: 1200 }}>
          <motion.button type="button"
            aria-label={side === "seller" ? "Seller side. Tap or swipe to see the buyer." : "Buyer side. Tap or swipe to see the seller."}
            onClick={() => flip()}
            onPanEnd={(_, info) => { if (info.offset.x < -48) flip("buyer"); else if (info.offset.x > 48) flip("seller"); }}
            whileTap={{ scale: 0.99 }}
            className="block h-full w-full text-left"
            style={{ transformStyle: "preserve-3d", height: h || undefined }}
          >
            {reduced ? (
              <motion.div key={side} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>{face(side)}</motion.div>
            ) : (
              <motion.div animate={{ rotateY: side === "buyer" ? 180 : 0 }} transition={{ type: "spring", stiffness: 260, damping: 26, mass: 0.8 }} className="relative h-full w-full" style={{ transformStyle: "preserve-3d" }}>
                <div className="absolute inset-0" style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}>{face("seller")}</div>
                <div className="absolute inset-0" style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>{face("buyer")}</div>
              </motion.div>
            )}
          </motion.button>
        </div>
      </div>
    </section>
  );
}
