"use client";
import { useRef, useState } from "react";
import gsap from "gsap";
import Reveal from "./Reveal";

const QA = [
  ["Where does the dividend actually come from?", "Each tokenized stock pays its dividend by increasing the value of the token. If you hold the coupon, you receive exactly that increase for twelve months."],
  ["Why is the yield lower than the stock's headline yield?", "We only use what actually paid out, after withholding tax. Coupons are priced from those real payouts, never from a marketing number."],
  ["What can I trade here?", "Tokenized stocks, major Solana coins, and perps on stocks and crypto. You can also split a stock into its share and its dividend, and trade predictions on real events."],
  ["How do I sign in?", "With Google, email, X or Phantom. If you do not have a wallet, one is created for you. You can export it any time from Settings."],
  ["Do you hold my funds?", "No. Your wallet is yours and every transaction is signed by you."],
  ["Where do prices come from?", "Live market prices, checked against an independent oracle. Each market shows its source."],
  ["Is trading risky?", "Yes. Prices move, leverage magnifies losses, and you can lose what you put in. Read the Risk disclosure before you trade."],
];

function Item({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const toggle = () => {
    const el = body.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (open) gsap.to(el, { height: 0, duration: reduce ? 0 : 0.4, ease: "power3.inOut" });
    else gsap.fromTo(el, { height: 0 }, { height: "auto", duration: reduce ? 0 : 0.45, ease: "power3.out" });
    setOpen(!open);
  };
  return (
    <div className="border-b border-line">
      <button onClick={toggle} className="flex w-full items-center justify-between gap-4 py-5 text-left" aria-expanded={open}>
        <span className="text-[17px] font-semibold leading-snug tracking-[-0.02em] text-ink sm:text-[20px]">{q}</span>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-3 text-[20px] leading-none text-ink transition-transform duration-300 ${open ? "rotate-45" : ""}`}>+</span>
      </button>
      <div ref={body} className="h-0 overflow-hidden">
        <p className="max-w-3xl pb-6 text-[15px] leading-relaxed text-dim">{a}</p>
      </div>
    </div>
  );
}

export default function Faq() {
  return (
    <section id="faq" className="mx-auto max-w-[1120px] scroll-mt-24 px-5 py-10 sm:px-8 sm:py-24">
      <Reveal>
        <div className="micro !text-[10px] text-lime">Questions</div>
        <h2 className="display mt-4 text-[clamp(2.1rem,8vw,3.6rem)] leading-[1.05]">The fine print, <em className="text-lime">in plain words.</em></h2>
      </Reveal>
      <div className="mt-8 border-t border-line">{QA.map(([q, a]) => <Item key={q} q={q} a={a} />)}</div>
    </section>
  );
}
