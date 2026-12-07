"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { Logo } from "@/components/perps/parts";
import { fmtPrice } from "@/components/ui/MarketList";
import { LEGAL } from "@/lib/legal";
import { HeroCard } from "@/components/ui/HeroCard";
import { RollNum } from "@/components/studio/quiet/kit";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { useSparks } from "@/components/ui/kit";
import { MeshMark } from "@/components/ui/NetGrid";

const ease = [0.16, 1, 0.3, 1] as const;
const rise = { initial: { opacity: 0, y: 20 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "0px 0px -10% 0px" }, transition: { duration: 0.5, ease } };
const pct = (v: number | null | undefined) => (v == null ? "" : `${v >= 0 ? "\u25B2\u2009" : ""}${(v * 100).toFixed(2)}%`);

function MiniRow({ sym, name, price, ch, onClick, active }: { sym: string; name: string; price: number | null; ch: number | null; onClick?: () => void; active?: boolean }) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp type={onClick ? "button" : undefined} onClick={onClick} className={`flex w-full items-center gap-3 py-2.5 text-left ${active ? "opacity-100" : ""}`}>
      <Logo symbol={sym} size={32} />
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold text-white">{sym.replace(/x$/, "")}</div>
        <div className="truncate text-[11.5px] text-white/60">{name}</div>
      </div>
      <div className="text-right">
        <div className="fig text-[14px] text-white">{price != null ? fmtPrice(price) : <span className="inline-block h-4 w-14 animate-pulse rounded bg-white/10" />}</div>
        <div className={`fig text-[11.5px] ${ch == null ? "text-white/60" : ch >= 0 ? "text-up" : "text-down"}`}>{pct(ch)}</div>
      </div>
    </Comp>
  );
}

const PILLARS = ["stocks", "crypto", "perps", "split", "income", "predict"] as const;

export function FeatureGrid() {
  const { assets } = useUniverse();
  const scroller = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const stocks = assets.filter((a) => a.kind === "stock" && a.price != null);
  const coins = assets.filter((a) => a.kind !== "stock" && a.price != null);
  const stock = stocks[0];
  const coin = coins[0];
  const perp = assets.find((a) => a.symbol === "SOL") ?? coins[0];
  const payer = assets.find((a) => a.div?.payer && a.div.yield > 0);
  const { markets: pm } = usePredictMarkets(30_000);
  const sparks = useSparks();
  const odds = (pm ?? []).filter((m) => !m.resolved && m.endTs * 1000 > Date.now()).sort((x, y) => (x.spec.kind === "dividend" ? 0 : 1) - (y.spec.kind === "dividend" ? 0 : 1) || x.endTs - y.endTs)[0];
  const yes = odds ? Math.round(Math.max(0, Math.min(1, odds.price)) * 100) : null;

  const go = (n: number) => {
    const el = scroller.current;
    if (!el) return;
    const child = el.children[n] as HTMLElement | undefined;
    if (!child) return;
    el.scrollTo({ left: Math.max(0, el.scrollLeft + child.getBoundingClientRect().left - el.getBoundingClientRect().left - 20), behavior: reduced ? "auto" : "smooth" });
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
    let best = 0, dist = Infinity;
    kids.forEach((c, n) => {
      const d = Math.abs(c.getBoundingClientRect().left - el.getBoundingClientRect().left - 20);
      if (d < dist) { dist = d; best = n; }
    });
    if (best !== i) setI(best);
  };

  return (
    <section id="features" className="relative scroll-mt-24 py-10 sm:py-24">
      <div className="mx-auto max-w-[1120px] px-5 sm:px-8">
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
        <PillCard>
          <CardHead label="Stocks" logo={stock?.symbol} name={stock ? stock.symbol.replace(/x$/, "") : "Stocks"} />
          <CardPrice value={stock?.price} change={stock?.change24h} />
          <CardSpark data={(stock && sparks[stock.symbol]?.closes) || stock?.spark} price={stock?.price} change={stock?.change24h} />
          <CardAction href="/app/markets">See stocks</CardAction>
        </PillCard>
        <PillCard>
          <CardHead label="Crypto · 24/7" logo={coin?.symbol} name={coin?.symbol ?? "Crypto"} />
          <CardPrice value={coin?.price} change={coin?.change24h} />
          <CardSpark data={(coin && sparks[coin.symbol]?.closes) || coin?.spark} price={coin?.price} change={coin?.change24h} />
          <CardAction href="/app/trade">Trade crypto</CardAction>
        </PillCard>
        <PillCard>
          <div className="flex items-center justify-between">
            <CardHead label="Perps" logo={perp?.symbol} name={perp ? `${perp.symbol}-PERP` : "Perps"} bare />
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/70">10x</span>
          </div>
          <CardPrice value={perp?.price} change={perp?.change24h} />
          <CardSpark data={(perp && sparks[perp.symbol]?.closes) || perp?.spark} price={perp?.price} change={perp?.change24h} />
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Link href="/app/perps" className="grid h-11 place-items-center rounded-full bg-[#9945ff] text-[13.5px] font-semibold text-[#ffffff]">Long</Link>
            <Link href="/app/perps" className="grid h-11 place-items-center rounded-full bg-white text-[13.5px] font-semibold text-[#110a26]">Short</Link>
          </div>
        </PillCard>
        <PillCard>
          <div className="text-[13px] font-medium text-white/60">Split</div>
          <div className="mt-3 flex justify-start"><MeshMark size={72} opacity={0.55} color="#b57cff" /></div>
          <p className="mt-3 text-[15px] font-semibold leading-snug text-white">Split a stock into a price share and a dividend coupon, or put them back together any time.</p>
          <div className="mt-auto"><CardAction href="/app/split">Split a stock</CardAction></div>
        </PillCard>
        <PillCard>
          <div className="text-[13px] font-medium text-white/60">Income</div>
          <div className="mt-2 flex items-baseline gap-1.5">
            {payer?.div ? <RollNum value={payer.div.yield * 100} prefix="" suffix="%" decimals={2} className="display text-[40px] leading-none text-white" /> : <span className="display text-[40px] leading-none text-white">-</span>}
          </div>
          <div className="mt-1 text-[13px] text-white/60">{payer ? `${payer.symbol.replace(/x$/, "")} yield, last 12 months` : "Trailing yield"}</div>
          {/* split diagram: one stock becomes a share and a coupon */}
          <div className="mt-4 flex flex-1 flex-col justify-center" aria-label="One stock splits into a share and a coupon">
            <div className="flex items-center gap-2 rounded-[14px] bg-white/10 px-3 py-2">
              <Logo symbol={payer?.symbol ?? "SPYx"} size={22} />
              <span className="text-[13px] font-semibold text-white">{payer ? payer.symbol : "SPYx"}</span>
              <span className="ml-auto text-[12px] text-white/60">1 stock</span>
            </div>
            <svg viewBox="0 0 260 26" className="h-[26px] w-full" aria-hidden>
              <path d="M130 0 V8 M130 8 C130 18 65 12 65 26 M130 8 C130 18 195 12 195 26" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" strokeDasharray="3 3" />
            </svg>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[14px] bg-white/10 px-3 py-2.5">
                <div className="text-[13px] font-semibold text-white">Share</div>
                <div className="mt-0.5 text-[11.5px] text-white/60">Keeps the price</div>
              </div>
              <div className="rounded-[14px] bg-[#9945ff] px-3 py-2.5">
                <div className="text-[13px] font-semibold text-[#ffffff]">Coupon</div>
                <div className="mt-0.5 text-[11.5px] text-[#ffffff]/75">Earns the income</div>
              </div>
            </div>
          </div>
          <CardAction href="/app/split">Split a stock</CardAction>
        </PillCard>
        <PillCard>
          <div className="flex items-center justify-between text-[13px] font-medium text-white/60">
            <span>Predict</span>
            {odds && <span className="text-[12px]">{odds.spec.symbol.replace(/x$/, "")}</span>}
          </div>
          <div className="mt-3 line-clamp-3 text-[17px] font-semibold leading-snug text-white">{odds ? odds.spec.question : "Markets on dividends and prices, settled on chain."}</div>
          {!odds && (
            <ol className="mt-4 space-y-2 text-[13px] text-white/75">
              {["Pick a question", "Buy Yes or No", "Settles on chain"].map((x, i) => (
                <li key={x} className="flex items-center gap-2.5"><span className="grid h-6 w-6 place-items-center rounded-full bg-white/10 text-[11px] font-semibold text-white">{i + 1}</span>{x}</li>
              ))}
            </ol>
          )}
          <div className="mt-auto pt-5">
            {odds && <>
            <div className="mb-1.5 flex justify-between text-[12px] font-semibold">
              <span className="text-[#b57cff]">Yes {yes != null ? `${yes}%` : ""}</span>
              <span className="text-white/75">No {yes != null ? `${100 - yes}%` : ""}</span>
            </div>
            <div className="flex h-2 gap-1 overflow-hidden rounded-full">
              {yes != null ? (
                <>
                  <motion.span className="h-full rounded-full bg-[#9945ff]" initial={{ width: 0 }} whileInView={{ width: `${yes}%` }} viewport={{ once: true }} transition={{ duration: 0.55, ease }} />
                  <span className="h-full flex-1 rounded-full bg-white/80" />
                </>
              ) : null}
            </div>
            </>}
            <div className={`${odds ? "mt-4" : ""} grid grid-cols-2 gap-2`}>
              <Link href={odds ? `/app/predictions/${odds.spec.market}` : "/app/predictions"} className="grid h-11 place-items-center rounded-full bg-[#9945ff] text-[13.5px] font-semibold text-[#ffffff]">Yes</Link>
              <Link href={odds ? `/app/predictions/${odds.spec.market}` : "/app/predictions"} className="grid h-11 place-items-center rounded-full bg-white text-[13.5px] font-semibold text-[#110a26]">No</Link>
            </div>
          </div>
        </PillCard>
      </div>

      <div className="mt-5 flex items-center justify-center gap-1.5">
        {PILLARS.map((p, n) => (
          <button key={p} aria-label={p} onClick={() => { setPaused(true); go(n); }} className="grid h-6 place-items-center px-0.5">
            <span className={`block h-1.5 rounded-full transition-all ${n === i ? "w-5 bg-ink" : "w-1.5 bg-ink/25"}`} />
          </button>
        ))}
      </div>
    </section>
  );
}

function PillCard({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-[min(300px,calc(100vw-72px))] shrink-0 snap-start">
      <HeroCard className="h-[320px] w-full" pad="p-5" net="subtle">
        <div className="flex h-full flex-col">{children}</div>
      </HeroCard>
    </div>
  );
}

function CardHead({ label, logo, name, bare = false }: { label: string; logo?: string; name: string; bare?: boolean }) {
  const row = (
    <>
      <div className="text-[13px] font-medium text-white/55">{label}</div>
      <div className="mt-3 flex items-center gap-2">
        {logo && <Logo symbol={logo} size={24} />}
        <div className="text-[15px] font-semibold text-white">{name}</div>
      </div>
    </>
  );
  return bare ? <div className="min-w-0">{row}</div> : <div>{row}</div>;
}

function CardPrice({ value, change }: { value?: number | null; change?: number | null }) {
  const up = (change ?? 0) >= 0;
  return (
    <div className="mt-3 flex items-end justify-between gap-3">
      <div className="display text-[36px] leading-none text-white">
        {value != null ? <RollNum value={value} prefix="$" decimals={value >= 1000 ? 0 : 2} className="display text-[36px] leading-none text-white" /> : "-"}
      </div>
      <div className={`pb-1 fig text-[14px] font-semibold ${change == null ? "text-white/60" : up ? "text-up" : "text-down"}`}>
        {change == null ? "" : `${up ? "\u25B2\u2009" : ""}${(change * 100).toFixed(2)}%`}
      </div>
    </div>
  );
}

function CardSpark({ data }: { data?: number[]; price?: number | null; change?: number | null }) {
  const series = data && data.length >= 2 ? data : null;
  const W = 260, H = 56;
  if (!series) return <div className="mt-4 min-h-14 flex-1 animate-pulse rounded-xl bg-white/5" />;
  const min = Math.min(...series), max = Math.max(...series), rng = max - min || 1;
  const pts = series.map((v, i) => [(i / (series.length - 1)) * W, H - 4 - ((v - min) / rng) * (H - 8)]);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const up = series[series.length - 1] >= series[0];
  const c = up ? "var(--color-up)" : "var(--color-down)";
  const area = `${d} L${W} ${H} L0 ${H} Z`;
  const gid = up ? "cs-up" : "cs-dn";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 min-h-14 w-full flex-1" preserveAspectRatio="none" aria-hidden>
      <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity="0.28" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient></defs>
      <motion.path d={area} fill={`url(#${gid})`} stroke="none" initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ duration: 0.6, delay: 0.2 }} />
      <motion.path d={d} fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" initial={{ pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }} />
    </svg>
  );
}

function CardAction({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="mt-4 grid h-11 place-items-center rounded-full bg-[#9945ff] text-[13.5px] font-semibold text-[#ffffff]">
      {children}
    </Link>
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
    <section id="markets" className="relative mx-auto max-w-[1120px] scroll-mt-24 px-5 py-10 sm:px-8 sm:pb-28">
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
                <div className="mt-1 text-[11px] font-medium text-white/60">24h</div>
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
    <div className="mx-auto mt-5 max-w-[1120px] border-t border-line px-5 pt-3 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-faint">
        <span>© {new Date().getFullYear()} Stoq. Trading involves risk.</span>
        <div className="flex flex-wrap gap-x-4">{Object.entries(LEGAL).map(([k, v]) => <Link key={k} href={`/legal/${k}`} className="hover:text-ink">{v.title}</Link>)}</div>
      </div>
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
          style={{ background: "#110a26", border: "1px solid rgba(255,255,255,0.10)", boxShadow: "0 30px 80px -20px rgba(0,0,0,0.8)" }}
        >
          <div className="text-[16px] font-semibold tracking-[-0.02em]" style={{ color: "rgba(255,255,255,0.92)" }}>We use a few cookies</div>
          <p className="mt-1.5 text-[14px] leading-5" style={{ color: "rgba(255,255,255,0.72)" }}>
            Essential ones keep you signed in. Optional ones remember your choices. No ads.{" "}
            <Link href="/legal/cookies" className="font-semibold underline underline-offset-2" style={{ color: "#b57cff", textDecorationColor: "#9945ff" }}>Learn more</Link>
          </p>
          <div className="mt-4 flex gap-2.5">
            <button type="button" onClick={() => choose("essential")} className="h-12 flex-1 rounded-full text-[14px] font-semibold" style={{ background: "#ffffff", color: "#110a26" }}>Essential only</button>
            <button type="button" onClick={() => choose("all")} className="h-12 flex-1 rounded-full text-[14px] font-semibold" style={{ background: "#9945ff", color: "#ffffff" }}>Accept all</button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
