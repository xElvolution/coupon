"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { Logo } from "@/components/perps/parts";
import { fmtPrice } from "@/components/ui/MarketList";
import { LEGAL } from "@/lib/legal";
import { HeroCard } from "@/components/ui/HeroCard";

const ease = [0.16, 1, 0.3, 1] as const;
const rise = { initial: { opacity: 0, y: 20 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "0px 0px -10% 0px" }, transition: { duration: 0.5, ease } };
const pct = (v: number | null | undefined) => (v == null ? "" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(2)}%`);

function MiniRow({ sym, name, price, ch, onClick, active }: { sym: string; name: string; price: number | null; ch: number | null; onClick?: () => void; active?: boolean }) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp type={onClick ? "button" : undefined} onClick={onClick} className={`flex w-full items-center gap-3 py-2.5 text-left ${active ? "opacity-100" : ""}`}>
      <Logo symbol={sym} size={32} />
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold text-white">{sym.replace(/x$/, "")}</div>
        <div className="truncate text-[11.5px] text-white/45">{name}</div>
      </div>
      <div className="text-right">
        <div className="fig text-[14px] text-white">{price != null ? fmtPrice(price) : <span className="inline-block h-4 w-14 animate-pulse rounded bg-white/10" />}</div>
        <div className={`fig text-[11.5px] ${ch == null ? "text-white/40" : ch >= 0 ? "text-up" : "text-down"}`}>{pct(ch)}</div>
      </div>
    </Comp>
  );
}

const PILLARS = ["stocks", "crypto", "perps", "income", "predict"] as const;
type Pillar = (typeof PILLARS)[number];

export function FeatureGrid() {
  const { assets } = useUniverse();
  const scroller = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const stocks = assets.filter((a) => a.kind === "stock" && a.price != null).slice(0, 3);
  const coins = assets.filter((a) => a.kind !== "stock" && a.price != null).slice(0, 3);
  const perp = assets.find((a) => a.symbol === "SOL") ?? assets.find((a) => a.kind !== "stock" && a.price != null);
  const payer = assets.find((a) => a.div?.payer && a.div.yield > 0);

  const go = (n: number) => {
    const el = scroller.current;
    if (!el) return;
    const child = el.children[n] as HTMLElement | undefined;
    if (!child) return;
    el.scrollTo({ left: child.offsetLeft - 20, behavior: reduced ? "auto" : "smooth" });
    setI(n);
  };

  useEffect(() => {
    if (paused || reduced) return;
    const t = setInterval(() => go((i + 1) % PILLARS.length), 4400);
    return () => clearInterval(t);
  }, [i, paused, reduced]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const kids = [...el.children] as HTMLElement[];
    const mid = el.scrollLeft + el.clientWidth * 0.4;
    let best = 0, dist = Infinity;
    kids.forEach((c, n) => {
      const d = Math.abs(c.offsetLeft - el.scrollLeft);
      if (d < dist) { dist = d; best = n; }
    });
    if (best !== i) setI(best);
    void mid;
  };

  const card = "relative h-[360px] w-[min(312px,calc(100vw-72px))] shrink-0 snap-start";

  return (
    <section id="features" className="relative py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <motion.div {...rise} className="max-w-3xl">
          <div className="micro !text-[10px] text-lime">Everything in one app</div>
          <h2 className="display mt-4 text-[clamp(2.1rem,9vw,4.2rem)] leading-[0.98]">Stocks, crypto, perps and the income <em className="text-lime">stripped out of them.</em></h2>
          <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-dim">Trade it, split it, earn on it, predict with it.</p>
        </motion.div>
      </div>

      <div
        ref={scroller}
        onScroll={onScroll}
        onPointerDown={() => setPaused(true)}
        onPointerUp={() => setPaused(false)}
        onPointerCancel={() => setPaused(false)}
        className="no-scrollbar mt-10 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 sm:px-8"
        style={{ scrollPaddingInline: 20 }}
        aria-label="Product carousel"
      >
        <div className={card}>
          <HeroCard className="h-full" pad="p-5">
            <div className="text-[13px] font-medium text-white/55">Stocks</div>
            <div className="display mt-2 text-[36px] leading-none text-white">{stocks[0]?.price != null ? fmtPrice(stocks[0].price) : "-"}</div>
            <div className="mt-1 text-[13px] text-white/50">{stocks[0] ? `${stocks[0].symbol.replace(/x$/, "")} · live` : "Reading prices"}</div>
            <div className="mt-5 divide-y divide-white/10">
              {stocks.length ? stocks.map((a) => <MiniRow key={a.symbol} sym={a.symbol} name={a.name} price={a.price} ch={a.change24h} />) : [0, 1, 2].map((k) => <div key={k} className="my-2 h-10 animate-pulse rounded-xl bg-white/10" />)}
            </div>
          </HeroCard>
        </div>

        <div className={card}>
          <HeroCard className="h-full" pad="p-5">
            <div className="text-[13px] font-medium text-white/55">Crypto · 24/7</div>
            <div className="display mt-2 text-[36px] leading-none text-white">{coins[0]?.price != null ? fmtPrice(coins[0].price) : "-"}</div>
            <div className="mt-1 text-[13px] text-white/50">{coins[0] ? `${coins[0].symbol} · live` : "Reading prices"}</div>
            <div className="mt-5 divide-y divide-white/10">
              {coins.length ? coins.map((a) => <MiniRow key={a.symbol} sym={a.symbol} name={a.name} price={a.price} ch={a.change24h} />) : [0, 1, 2].map((k) => <div key={k} className="my-2 h-10 animate-pulse rounded-xl bg-white/10" />)}
            </div>
          </HeroCard>
        </div>

        <div className={card}>
          <HeroCard className="h-full" pad="p-5">
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-medium text-white/55">Perps</div>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/70">10x</span>
            </div>
            <div className="mt-5 flex items-center gap-2">
              {perp && <Logo symbol={perp.symbol} size={28} />}
              <div className="text-[15px] font-semibold text-white">{perp ? `${perp.symbol}-PERP` : "Perps"}</div>
            </div>
            <div className="display mt-3 text-[44px] leading-none text-white">{perp?.price != null ? fmtPrice(perp.price) : "-"}</div>
            <div className={`mt-2 fig text-[14px] ${ (perp?.change24h ?? 0) >= 0 ? "text-up" : "text-down"}`}>{pct(perp?.change24h) || "Live funding in the app"}</div>
            <div className="mt-auto absolute inset-x-5 bottom-5 grid grid-cols-2 gap-2">
              <span className="grid h-11 place-items-center rounded-full bg-lime text-[13.5px] font-semibold text-[#121a02]">Long</span>
              <span className="grid h-11 place-items-center rounded-full bg-white text-[13.5px] font-semibold text-[#161615]">Short</span>
            </div>
          </HeroCard>
        </div>

        <div className={card}>
          <HeroCard className="h-full" pad="p-5">
            <div className="text-[13px] font-medium text-white/55">Income</div>
            <div className="display mt-2 text-[44px] leading-none text-white">{payer?.div ? `${(payer.div.yield * 100).toFixed(2)}%` : "Coupon"}</div>
            <div className="mt-1 text-[13px] text-white/50">{payer ? `${payer.symbol.replace(/x$/, "")} trailing yield` : "Split a stock into share and coupon"}</div>
            <div className="mt-8 flex items-center gap-3">
              <div className="grid h-[72px] w-[64px] place-items-center rounded-2xl bg-white/10">
                <div className="text-center"><Logo symbol="SPYx" size={26} /><div className="mt-1 text-[11px] font-semibold text-white">Share</div></div>
              </div>
              <span className="text-lime">→</span>
              <div className="space-y-2">
                <div className="rounded-xl bg-white/10 px-3 py-2 text-[12px] font-semibold text-white">Share · price</div>
                <div className="rounded-xl bg-lime px-3 py-2 text-[12px] font-semibold text-[#121a02]">Coupon · income</div>
              </div>
            </div>
          </HeroCard>
        </div>

        <div className={card}>
          <HeroCard className="h-full" pad="p-5">
            <div className="text-[13px] font-medium text-white/55">Predict</div>
            <div className="mt-4 text-[18px] font-semibold leading-snug text-white">Will the next dividend land on time?</div>
            <div className="mt-8 grid grid-cols-2 gap-2">
              <span className="grid h-12 place-items-center rounded-full bg-lime text-[14px] font-semibold text-[#121a02]">Yes</span>
              <span className="grid h-12 place-items-center rounded-full bg-white/12 text-[14px] font-semibold text-white">No</span>
            </div>
            <p className="mt-6 text-[13px] leading-5 text-white/55">Trade Yes or No on real dividend and price events, then cash out when it settles.</p>
          </HeroCard>
        </div>
      </div>

      <div className="mt-5 flex items-center justify-center gap-1.5">
        {PILLARS.map((p, n) => (
          <button key={p} aria-label={p} onClick={() => { setPaused(true); go(n); }} className="grid h-6 place-items-center px-0.5">
            <span className={`block h-1.5 rounded-full transition-all ${n === i ? "w-5 bg-[#161615]" : "w-1.5 bg-[#161615]/25"}`} />
          </button>
        ))}
      </div>
    </section>
  );
}

export function LiveMarkets() {
  const { assets } = useUniverse();
  const reduced = useReducedMotion();
  const [chip, setChip] = useState<"all" | "stocks" | "crypto" | "gainers">("all");
  const live = assets.filter((a) => a.price != null);
  const rows = useMemo(() => {
    if (chip === "stocks") return live.filter((a) => a.kind === "stock").slice(0, 6);
    if (chip === "crypto") return live.filter((a) => a.kind !== "stock").slice(0, 6);
    if (chip === "gainers") return [...live].sort((a, b) => (b.change24h ?? -99) - (a.change24h ?? -99)).slice(0, 6);
    return [...live.filter((a) => a.kind === "stock").slice(0, 3), ...live.filter((a) => a.kind !== "stock").slice(0, 3)];
  }, [live, chip]);
  const [sel, setSel] = useState<string | null>(null);
  const active = rows.find((a) => a.symbol === sel) ?? rows[0];
  const chips = [["all", "All"], ["stocks", "Stocks"], ["crypto", "Crypto"], ["gainers", "Gainers"]] as const;

  return (
    <section id="markets" className="relative mx-auto max-w-7xl px-5 pb-20 sm:px-8 sm:pb-28">
      <motion.div {...rise}>
        <div className="micro !text-[10px] text-lime">Live markets</div>
        <h2 className="display mt-4 text-[clamp(2.1rem,9vw,3.8rem)] leading-[1]">Prices that never sleep.</h2>
        <p className="mt-4 max-w-md text-[17px] leading-relaxed text-dim">Stocks follow the cash market. Crypto and on-chain trading stay open around the clock.</p>
      </motion.div>

      <motion.div {...rise} transition={{ ...rise.transition, delay: 0.08 }} className="mt-8">
        <HeroCard pad="p-5">
          {active && (
            <button type="button" onClick={() => setSel(active.symbol)} className="flex w-full items-end justify-between gap-3 text-left">
              <div>
                <div className="flex items-center gap-2">
                  <Logo symbol={active.symbol} size={28} />
                  <span className="text-[15px] font-semibold text-white">{active.symbol.replace(/x$/, "")}</span>
                </div>
                <div className="display mt-3 text-[48px] leading-none text-white">{fmtPrice(active.price!)}</div>
              </div>
              <div className={`pb-1 text-right fig text-[16px] font-semibold ${(active.change24h ?? 0) >= 0 ? "text-up" : "text-down"}`}>
                {pct(active.change24h) || "-"}
                <div className="mt-1 text-[11px] font-medium text-white/45">24h</div>
              </div>
            </button>
          )}
          {!active && <div className="h-[72px] animate-pulse rounded-2xl bg-white/10" />}

          <div className="mt-5 flex gap-2">
            {chips.map(([k, l]) => (
              <button key={k} onClick={() => setChip(k)} className={`relative h-8 rounded-full px-3.5 text-[12.5px] font-semibold ${chip === k ? "text-white" : "text-white/50"}`}>
                {chip === k && <motion.span layoutId="mkt-pill" className="absolute inset-0 rounded-full bg-white/15" transition={{ type: "spring", stiffness: 420, damping: 32 }} />}
                <span className="relative">{l}</span>
              </button>
            ))}
          </div>

          <div className="mt-2 divide-y divide-white/10">
            {rows.length ? rows.map((a, n) => (
              <motion.div key={a.symbol} initial={reduced ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: Math.min(n * 0.05, 0.3), ease }}>
                <MiniRow sym={a.symbol} name={a.name} price={a.price} ch={a.change24h} active={active?.symbol === a.symbol} onClick={() => setSel(a.symbol)} />
              </motion.div>
            )) : Array.from({ length: 5 }).map((_, n) => <div key={n} className="my-2 h-11 animate-pulse rounded-xl bg-white/10" />)}
          </div>
        </HeroCard>
      </motion.div>

      <motion.div {...rise} className="mt-6">
        <Link href="/app/markets" className="btn btn-lime h-[52px] w-full px-7 text-[15px] sm:w-auto">Browse markets <span className="arr">→</span></Link>
      </motion.div>
    </section>
  );
}

export function SiteFooterLinks() {
  return (
    <div className="mx-auto mt-10 flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-line px-6 pt-6 text-[13px] text-dim">
      <div className="flex flex-wrap gap-x-6 gap-y-2">{Object.entries(LEGAL).map(([k, v]) => <Link key={k} href={`/legal/${k}`} className="hover:text-ink">{v.title}</Link>)}</div>
      <span className="text-faint">Trading involves risk. You can lose what you put in.</span>
    </div>
  );
}

export function CookieBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(!localStorage.getItem("coupon.cookie")); }, []);
  const choose = (v: string) => {
    localStorage.setItem("coupon.cookie", v);
    setShow(false);
  };
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="cookie-banner"
          role="dialog"
          aria-label="Cookie preferences"
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 32, opacity: 0, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] } }}
          transition={{ type: "spring", stiffness: 420, damping: 34, mass: 0.9, delay: 0.25 }}
          className="on-dark fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-[560px] rounded-[28px] p-5"
          style={{ background: "#161615", border: "1px solid rgba(255,255,255,0.10)", boxShadow: "0 30px 80px -20px rgba(0,0,0,0.8)" }}
        >
          <div className="text-[16px] font-semibold tracking-[-0.02em]" style={{ color: "rgba(255,255,255,0.92)" }}>We use a few cookies</div>
          <p className="mt-1.5 text-[14px] leading-5" style={{ color: "rgba(255,255,255,0.72)" }}>
            Essential ones keep you signed in. Optional ones remember your choices. No ads.{" "}
            <Link href="/legal/cookies" className="font-semibold underline underline-offset-2" style={{ color: "#c8f560", textDecorationColor: "#c8f560" }}>Learn more</Link>
          </p>
          <div className="mt-4 flex gap-2.5">
            <button type="button" onClick={() => choose("essential")} className="h-12 flex-1 rounded-full text-[14px] font-semibold" style={{ background: "#ffffff", color: "#161615" }}>Essential only</button>
            <button type="button" onClick={() => choose("all")} className="h-12 flex-1 rounded-full text-[14px] font-semibold" style={{ background: "#c8f560", color: "#121a02" }}>Accept all</button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
