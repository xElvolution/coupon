"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { HeroCard } from "@/components/ui/HeroCard";
import Reveal from "./Reveal";

const SIDES = {
  seller: {
    tag: "Seller · holds SPYx",
    title: "Cash now, shares kept.",
    body: "Turn a year of dividend drips into one payment today, and keep your index exposure.",
    points: [
      "Keep 100% of the index through pSPYx",
      "Get paid upfront for a year of income",
      "Recombine into SPYx whenever you want",
    ],
  },
  buyer: {
    tag: "Buyer · wants yield",
    title: "Dividends at a discount.",
    body: "Buy the coupon below fair value and collect every dividend until it matures.",
    points: [
      "Pure income, no need to own the index",
      "Payout set by the live dividend, not a promise",
      "Priced from live markets and real payout history",
    ],
  },
} as const;

type Side = keyof typeof SIDES;

function Face({ id }: { id: Side }) {
  const d = SIDES[id];
  return (
    <div className="flex h-full flex-col p-6 sm:p-7">
      <div className="text-[12px] font-medium text-lime">{d.tag}</div>
      <div className="display mt-3 text-[28px] leading-[1.05] tracking-[-0.04em] text-white sm:text-[32px]">{d.title}</div>
      <p className="mt-3 text-[14.5px] leading-6 text-white/70">{d.body}</p>
      <ul className="mt-5 space-y-2.5">
        {d.points.map((p) => (
          <li key={p} className="flex gap-2.5 text-[14px] leading-5 text-white/85">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-lime" />
            {p}
          </li>
        ))}
      </ul>
      <div className="mt-auto flex items-center justify-end gap-1.5 pt-5 text-[12px] font-medium text-white/55">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M3 12a9 9 0 1 0 9-9" />
          <path d="M3 4v8h8" />
        </svg>
        Flip
      </div>
    </div>
  );
}

export default function WhoBuys() {
  const [side, setSide] = useState<Side>("seller");
  const reduced = useReducedMotion();
  const aRef = useRef<HTMLDivElement>(null);
  const bRef = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const ha = aRef.current?.offsetHeight ?? 0;
      const hb = bRef.current?.offsetHeight ?? 0;
      setH(Math.max(ha, hb));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (aRef.current) ro.observe(aRef.current);
    if (bRef.current) ro.observe(bRef.current);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, []);
  const flip = (to?: Side) => setSide((s) => to ?? (s === "seller" ? "buyer" : "seller"));

  return (
    <section id="sides" className="mx-auto max-w-[1120px] scroll-mt-24 px-5 py-10 sm:px-8 sm:py-24">
      <Reveal>
        <div className="micro !text-[10px] text-lime">Two sides of one coupon</div>
        <h2 className="display mt-3 text-[clamp(2rem,8vw,3.4rem)] leading-[1.05]">Flip the card.</h2>
      </Reveal>

      <div className="mt-6 flex justify-center">
        <div className="relative flex rounded-full bg-surface-3 p-1" role="tablist" aria-label="Seller or buyer">
          {(["seller", "buyer"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={side === k}
              onClick={() => flip(k)}
              className={`relative h-10 min-w-[96px] rounded-full px-5 text-[14px] font-semibold capitalize ${side === k ? "text-white" : "text-dim"}`}
            >
              {side === k && (
                <motion.span layoutId="side-pill" className="absolute inset-0 rounded-full bg-[#161615]" transition={{ type: "spring", stiffness: 420, damping: 32 }} />
              )}
              <span className="relative">{k}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="relative mt-5">
        <div aria-hidden className="invisible grid">
          <div ref={aRef} className="col-start-1 row-start-1"><Face id="seller" /></div>
          <div ref={bRef} className="col-start-1 row-start-1"><Face id="buyer" /></div>
        </div>
        <div className="absolute inset-0" style={{ perspective: 1200 }}>
          <motion.button
            type="button"
            aria-label={side === "seller" ? "Seller side. Tap or swipe to see the buyer." : "Buyer side. Tap or swipe to see the seller."}
            onClick={() => flip()}
            onPanEnd={(_, info) => {
              if (info.offset.x < -48) flip("buyer");
              else if (info.offset.x > 48) flip("seller");
            }}
            whileTap={{ scale: 0.98 }}
            className="block h-full w-full text-left"
            style={{ transformStyle: "preserve-3d", height: h || undefined }}
          >
            {reduced ? (
              <HeroCard className="h-full" pad="p-0" net="subtle">
                <motion.div key={side} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }} className="h-full">
                  <Face id={side} />
                </motion.div>
              </HeroCard>
            ) : (
              <motion.div
                animate={{ rotateY: side === "buyer" ? 180 : 0 }}
                transition={{ type: "spring", stiffness: 260, damping: 26, mass: 0.8 }}
                className="relative h-full w-full"
                style={{ transformStyle: "preserve-3d" }}
              >
                <div className="absolute inset-0" style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}>
                  <HeroCard className="h-full" pad="p-0" net="subtle"><Face id="seller" /></HeroCard>
                </div>
                <div className="absolute inset-0" style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
                  <HeroCard className="h-full" pad="p-0" net="subtle"><Face id="buyer" /></HeroCard>
                </div>
              </motion.div>
            )}
          </motion.button>
        </div>
      </div>
    </section>
  );
}
