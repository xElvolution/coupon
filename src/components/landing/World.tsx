"use client";
import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { motion } from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { useUniverse } from "@/components/ui/useUniverse";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { RollNum } from "@/components/studio/quiet/kit";
import { Mesh } from "@/components/ui/NetGrid";
import { Mark } from "@/components/v3/Brand";
import { StoqGlyph, StoqWordmark } from "@/components/brand/Stoq";
import { fmtPrice } from "@/components/ui/MarketList";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/* real pixel widths of each generated scene, so srcset descriptors are honest */
const MAXW: Record<string, number> = {
  "hero-wide": 1280, "hero-tall": 720, "card-balance": 864, "card-dividends": 864, "card-night": 864,
  "bento-split": 1152, "bento-markets": 1024, "bento-predict": 1024, "bento-lake": 1280,
};
function srcset(name: string, ext: string) {
  const max = MAXW[name] ?? 960;
  const ws = [480, 960, 1440].filter((w, i) => i === 0 || w <= max * 1.2 || (i === 1 && max > 480));
  const out: string[] = [];
  for (const w of ws) { const real = Math.min(w, max); if (!out.some((s) => s.endsWith(` ${real}w`))) out.push(`/lp/${name}-${w}.${ext} ${real}w`); }
  return out.join(", ");
}

export function Photo({ name, alt = "", sizes, className = "", eager = false, mobile }: { name: string; alt?: string; sizes: string; className?: string; eager?: boolean; mobile?: string }) {
  return (
    <picture>
      {mobile && <source media="(max-width: 767px)" type="image/avif" srcSet={srcset(mobile, "avif")} sizes="100vw" />}
      {mobile && <source media="(max-width: 767px)" type="image/webp" srcSet={srcset(mobile, "webp")} sizes="100vw" />}
      <source type="image/avif" srcSet={srcset(name, "avif")} sizes={sizes} />
      <source type="image/webp" srcSet={srcset(name, "webp")} sizes={sizes} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/lp/${name}-960.webp`} alt={alt} sizes={sizes} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : "auto"} decoding="async" className={className} />
    </picture>
  );
}

/* where the moving mesh sits in each card: varied so no two cards repeat */
const ART: Record<string, { size: number; style: React.CSSProperties; opacity?: number }> = {
  "card-balance": { size: 420, style: { right: -150, bottom: -140 } },
  "card-dividends": { size: 380, style: { left: "50%", bottom: -120, marginLeft: -190 }, opacity: 0.32 },
  "card-night": { size: 460, style: { right: -200, top: 150 } },
  "bento-split": { size: 520, style: { right: -120, top: -160 }, opacity: 0.3 },
  "bento-predict": { size: 340, style: { right: -110, bottom: -120 } },
  "bento-markets": { size: 360, style: { left: -130, bottom: -150 } },
  "bento-lake": { size: 560, style: { left: -180, bottom: -300 }, opacity: 0.24 },
};

/** Charcoal card art: the Stoq mesh, still turning, placed per card. */
export function MeshArt({ name, className = "" }: { name: string; className?: string }) {
  const a = ART[name] ?? { size: 420, style: { right: -150, bottom: -140 } };
  return (
    <div aria-hidden className={`absolute inset-0 ${className}`}>
      <Mesh size={a.size} opacity={a.opacity ?? 0.38} core={0} style={a.style} />
    </div>
  );
}

/** Film grain over the whole page. Never takes taps. */
export function Grain() {
  return <div aria-hidden className="lp-grain pointer-events-none fixed inset-[-50%] z-[45]" />;
}

/** Scroll reveals with GSAP easing. Skipped entirely for reduced motion, so content is never hidden. */
export function useReveals(scope: React.RefObject<HTMLElement | null>) {
  useGSAP(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.utils.toArray<HTMLElement>(".rv").forEach((el) => {
      gsap.fromTo(el, { y: 36, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1.1, ease: "expo.out", scrollTrigger: { trigger: el, start: "top 88%", once: true } });
    });
    gsap.utils.toArray<HTMLElement>(".rv-img").forEach((el) => {
      gsap.fromTo(el, { scale: 1.14 }, { scale: 1, ease: "none", scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true } });
    });
  }, { scope });
}

/* ---------------- hero ---------------- */
export function WorldHero() {
  const ref = useRef<HTMLElement>(null);
  useGSAP(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
    tl.fromTo(".hero-img", { scale: 0.82, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 2.4, ease: "power2.out" }, 0)
      .fromTo(".hero-mark > span", { yPercent: 105 }, { yPercent: 0, duration: 1.3, stagger: 0.045 }, 0.15)
      .fromTo(".hero-line", { y: 20, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1 }, 0.55)
      .fromTo(".hero-cta", { y: 20, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1, stagger: 0.08 }, 0.7);
    gsap.to(".hero-img", { scale: 1.12, yPercent: 8, ease: "none", scrollTrigger: { trigger: ref.current, start: "top top", end: "bottom top", scrub: true } });
  }, { scope: ref });
  return (
    <section ref={ref} className="lp-hero relative isolate flex min-h-[max(100svh,640px)] flex-col overflow-hidden">
      <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden">
        <div className="hero-img absolute left-1/2 top-[57%] h-[600px] w-[600px] -ml-[300px] -mt-[300px] sm:top-[60%] sm:h-[900px] sm:w-[900px] sm:-ml-[450px] sm:-mt-[450px]">
          <Mesh size={600} opacity={0.4} core={0} className="left-0 top-0 sm:hidden" />
          <Mesh size={900} opacity={0.3} core={0} className="left-0 top-0 hidden sm:block" />
        </div>
        <div className="lp-hero-fade absolute inset-0" />
      </div>
      <div className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col px-5 pt-[92px] sm:px-8 sm:pt-[110px]">
        <div className="flex justify-center">
          <StoqGlyph size={44} className="tick sm:hidden" />
          <StoqGlyph size={56} className="tick hidden sm:block" />
        </div>
        <h1 className="hero-mark lp-wordmark mt-3 flex justify-center overflow-hidden text-[23.5vw] sm:text-[min(19vw,15.5rem)]" aria-label="Stoq">
          {"Stoq".split("").map((c, i) => <span key={i} aria-hidden className="inline-block">{c}</span>)}
        </h1>
        <p className="hero-line lp-c2 mx-auto mt-3 text-center text-[15px] font-semibold tracking-[-0.01em]">Stocks, perps and the income they pay. On Solana.</p>
        <div className="mt-auto pb-10 sm:pb-14">
          <p className="hero-line lp-c1 mx-auto max-w-[22ch] text-center text-[clamp(1.55rem,6.6vw,2.6rem)] font-semibold leading-[1.08] tracking-[-0.035em]">Trade every market from one balance, any hour.</p>
          <div className="mx-auto mt-6 flex max-w-[22rem] flex-col gap-2.5 sm:max-w-none sm:flex-row sm:justify-center">
            <Link href="/app" className="hero-cta lp-pill inline-flex lp-h52 items-center justify-center gap-2 rounded-full px-7 text-[15px] font-semibold">Open app <span aria-hidden>→</span></Link>
            <a href="#how" className="hero-cta lp-ghost inline-flex lp-h52 items-center justify-center rounded-full px-7 text-[15px] font-semibold">How it works</a>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------- image cards ---------------- */
function ImageCard({ img, eyebrow, title, body, href, cta, className = "", sizes, tall = false, children }: { img: string; eyebrow: string; title: [string, string]; body: string; href: string; cta: string; className?: string; sizes: string; tall?: boolean; children?: ReactNode }) {
  return (
    <Link href={href} aria-label={`${title.join(" ")} ${cta}`} className={`rv lp-card on-dark group relative isolate flex flex-col overflow-hidden rounded-[26px] ${tall ? "min-h-[460px] sm:min-h-[440px]" : "min-h-[340px] sm:min-h-[290px]"} ${className}`}>
      <div className="absolute inset-0 -z-10 overflow-hidden">
        <MeshArt name={img} className="rv-img transition-transform duration-[1.4s] ease-[cubic-bezier(.16,1,.3,1)] group-hover:scale-[1.04]" />
      </div>
      <div className="p-5 sm:p-6">
        <div className="lp-eyebrow">{eyebrow}</div>
        <h3 className="lp-c1 mt-2.5 text-[24px] font-semibold leading-[1.08] tracking-[-0.03em] sm:text-[27px]">{title[0]}<br />{title[1]}</h3>
        <p className="lp-c2 mt-2.5 max-w-[30ch] text-[14.5px] leading-[1.45]">{body}</p>
      </div>
      {children}
      <span className="lp-arrow absolute bottom-4 right-4 grid lp-h44 w-11 place-items-center rounded-full text-[17px]" aria-hidden>→</span>
    </Link>
  );
}

export function Benefits() {
  return (
    <section id="how" className="mx-auto max-w-[1120px] scroll-mt-20 px-5 pt-20 sm:px-8 sm:pt-24">
      <div className="rv mx-auto max-w-3xl text-center">
        <h2 className="lp-h2">One balance.<br /><span className="lp-mute">Every market, any hour.</span></h2>
        <p className="lp-dim mx-auto mt-4 max-w-md text-[16px] leading-relaxed">Hold USDC, trade anything, get paid for holding.</p>
      </div>
      <div className="no-scrollbar -mx-5 mt-10 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0" style={{ scrollPaddingInline: 20 }} aria-label="Why Stoq">
        <ImageCard tall className="w-[82vw] max-w-[340px] shrink-0 snap-start sm:w-auto sm:max-w-none" sizes="(max-width: 640px) 82vw, 33vw" img="card-balance" eyebrow="One USDC balance" title={["Stocks and crypto,", "side by side."]} body="Apple, the S&P 500 and SOL from the same USDC. No second account." href="/app/markets" cta="See markets" />
        <ImageCard tall className="w-[82vw] max-w-[340px] shrink-0 snap-start sm:w-auto sm:max-w-none" sizes="(max-width: 640px) 82vw, 33vw" img="card-dividends" eyebrow="Dividends in USDC" title={["Get paid", "just for holding."]} body="Stocks that pay dividends pay you in USDC, on their real payout dates." href="/app/dividends" cta="See payouts" />
        <ImageCard tall className="w-[82vw] max-w-[340px] shrink-0 snap-start sm:w-auto sm:max-w-none" sizes="(max-width: 640px) 82vw, 33vw" img="card-night" eyebrow="Open 24/7" title={["Predict or go long,", "any hour."]} body="Perps up to 10x and prediction markets that never close." href="/app/predictions" cta="See predictions" />
      </div>
    </section>
  );
}

/* ---------------- live proof ---------------- */
function Stat({ value, label, prefix = "", suffix = "", decimals = 0 }: { value: number | null; label: string; prefix?: string; suffix?: string; decimals?: number }) {
  return (
    <div className="lp-stat rv py-5">
      <div className="lp-c1 text-[clamp(2.4rem,11vw,4rem)] font-semibold leading-none tracking-[-0.05em]">
        {value == null ? <span className="lp-skel inline-block h-[0.8em] w-[2.2em] rounded-xl align-middle" aria-label="Loading" /> : <RollNum value={value} prefix={prefix} suffix={suffix} decimals={decimals} className="lp-c1" />}
      </div>
      <div className="lp-dim mt-2 text-[13.5px] leading-snug">{label}</div>
    </div>
  );
}

export function ProofRow() {
  const { assets } = useUniverse();
  const { markets } = usePredictMarkets(30_000);
  const live = assets.filter((a) => a.price != null);
  const payers = assets.filter((a) => a.div?.payer);
  const spy = assets.find((a) => a.symbol === "SPYx");
  const open = markets ? markets.filter((m) => !m.resolved && m.endTs * 1000 > Date.now()).length : null;
  return (
    <section className="mx-auto max-w-[1120px] px-5 pt-20 sm:px-8 sm:pt-24" aria-label="Live numbers">
      <div className="rv flex items-center gap-2">
        <span className="lp-live-dot h-2 w-2 rounded-full" aria-hidden />
        <span className="lp-eyebrow-plain">Live right now</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-6 sm:grid-cols-4">
        <Stat value={live.length ? live.length : null} label="Markets with a live price" />
        <Stat value={payers.length ? payers.length : null} label="Stocks that pay dividends" />
        <Stat value={open} label="Open prediction markets" />
        <Stat value={spy?.div ? spy.div.yield * 100 : null} suffix="%" decimals={3} label="SPYx yield, last 12 months" />
      </div>
    </section>
  );
}

/* ---------------- receipt ---------------- */
function Receipt() {
  const { assets } = useUniverse();
  const spy = assets.find((a) => a.symbol === "SPYx");
  const next = spy?.div?.next;
  const when = next ? new Date(next.at < 1e12 ? next.at * 1000 : next.at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null;
  const rows: [string, string | null][] = [
    ["Split", "1 SPYx"],
    ["Share", "keeps the price"],
    ["Coupon", "12 months of dividends"],
    ["SPYx price", spy?.price != null ? fmtPrice(spy.price) : null],
    ["Yield, 12m", spy?.div ? `${(spy.div.yield * 100).toFixed(3)}%` : null],
    ["Next payout", when ? `${when}${next?.kind === "estimated" ? " (est.)" : ""}` : spy?.div ? "not announced" : null],
  ];
  return (
    <motion.div className="lp-receipt relative w-[250px] rounded-[18px] px-4 pb-4 pt-3.5" animate={{ y: [0, -6, 0], rotate: [-3, -2, -3] }} transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}>
      <div className="flex items-center justify-between">
        <span className="lp-r-head text-[12px] font-bold">Split receipt</span>
        <span className="lp-r-tag rounded-full px-2 py-0.5 text-[10px] font-bold">Live</span>
      </div>
      <div className="lp-r-rule my-2.5" />
      <dl className="space-y-1.5">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 text-[12.5px]">
            <dt className="lp-r-k">{k}</dt>
            <dd className="lp-r-v text-right font-semibold">{v ?? <span className="lp-r-skel inline-block h-3 w-14 rounded" aria-label="Loading" />}</dd>
          </div>
        ))}
      </dl>
      <div className="lp-r-rule my-2.5" />
      <div className="lp-r-k text-[10.5px]">Dividends come from the stock&apos;s onchain history.</div>
    </motion.div>
  );
}

/* ---------------- statement + bento ---------------- */
export function Statement() {
  return (
    <section id="split" className="mx-auto max-w-[1120px] scroll-mt-20 px-5 pt-20 sm:px-8 sm:pt-24">
      <h2 className="rv lp-h2 max-w-4xl">Split a stock in two. <span className="lp-mute">Keep the share, sell the income, or buy someone else&apos;s below fair value.</span></h2>
      <div className="mt-10 grid gap-3 sm:grid-cols-3 sm:gap-4">
        <ImageCard className="sm:col-span-2" sizes="(max-width: 640px) 100vw, 66vw" img="bento-split" eyebrow="Split" title={["One stock,", "two parts."]} body="The share keeps the price. The coupon collects the next 12 months of dividends." href="/app/split" cta="Split a stock" />
        <ImageCard sizes="(max-width: 640px) 100vw, 33vw" img="bento-predict" eyebrow="Predict" title={["Call the", "next payout."]} body="Yes or No markets on dividends and prices, settled on chain." href="/app/predictions" cta="Predict" />
        <ImageCard sizes="(max-width: 640px) 100vw, 33vw" img="bento-markets" eyebrow="Markets" title={["Every ticker,", "one field."]} body="Tokenized stocks and Solana tokens with live prices." href="/app/markets" cta="Browse markets" />
        <div className="rv lp-card on-dark relative isolate flex min-h-[440px] flex-col overflow-hidden rounded-[26px] sm:col-span-2 sm:min-h-[290px]">
          <div className="absolute inset-0 -z-10 overflow-hidden">
            <MeshArt name="bento-lake" className="rv-img" />
          </div>
          <div className="p-5 sm:p-6">
            <div className="lp-eyebrow">On the record</div>
            <h3 className="lp-c1 mt-2.5 text-[24px] font-semibold leading-[1.08] tracking-[-0.03em] sm:text-[27px]">Every payout,<br />on chain.</h3>
            <p className="lp-c2 mt-2.5 max-w-[30ch] text-[14.5px] leading-[1.45]">Check any coupon against the stock&apos;s real dividend history.</p>
          </div>
          <div className="mt-auto flex justify-center pb-6 pt-8 sm:absolute sm:pt-0 sm:bottom-6 sm:right-8 sm:pb-0">
            <Receipt />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------- footer ---------------- */
const FOOT_PRODUCT = [["/app/markets", "Markets"], ["/app/split", "Split"], ["/app/trade", "Trade"], ["/app/predictions", "Predict"]] as const;
const FOOT_COMPANY = [["/legal/terms", "Terms"], ["/legal/privacy", "Privacy"], ["/legal/risk", "Risk"], ["/legal/cookies", "Cookies"]] as const;
const SOCIAL = [
  { href: "https://x.com/XElvolution", label: "Stoq on X", d: "M4 4l7.2 9.6L4.4 20h1.8l5.8-5.3 4 5.3H20l-7.5-10L19.2 4h-1.8l-5.3 4.9L8.4 4zM6.8 5.3h1.4l9 13.4h-1.4z" },
  { href: "https://github.com/xElvolution", label: "Stoq on GitHub", d: "M12 2.5a9.5 9.5 0 0 0-3 18.5c.5.1.7-.2.7-.5v-1.7c-2.6.6-3.2-1.2-3.2-1.2-.4-1.1-1-1.4-1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.1-.2-4.300-1-4.300-4.600 0-1 .4-1.900 1-2.500-.1-.2-.4-1.200.1-2.500 0 0 .8-.2 2.600 1a9 9 0 0 1 4.700 0c1.800-1.200 2.600-1 2.600-1 .5 1.300.2 2.300.1 2.500.6.600 1 1.500 1 2.500 0 3.600-2.200 4.400-4.300 4.600.3.300.6.900.6 1.700v2.500c0 .3.2.6.7.5A9.500 9.500 0 0 0 12 2.500z" },
] as const;

export function GiantFooter() {
  return (
    <footer className="relative overflow-hidden pb-5 pt-[4.5rem] sm:pt-24">
      <div className="mx-auto max-w-[1120px] px-5 sm:px-8">
        {/* 1. call to action, in its own contained panel */}
        <div className="rv lp-card on-dark relative isolate overflow-hidden rounded-[26px] px-6 py-7 sm:px-10 sm:py-9">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
            <div>
              <div className="lp-eyebrow">Ready when you are</div>
              <p className="lp-c1 mt-2 max-w-[24ch] text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[30px]">Stocks, perps and income. One balance.</p>
              <p className="lp-c2 mt-2 max-w-[44ch] text-[14.5px] leading-[1.45]">Trade, earn and borrow from one balance. Split a stock&apos;s dividends and sell the income whenever you like.</p>
            </div>
            <Link href="/app" className="lp-pill inline-flex lp-h52 shrink-0 items-center justify-center gap-2 self-start rounded-full px-7 text-[15px] font-semibold sm:self-center">Open app <span aria-hidden>→</span></Link>
          </div>
        </div>

        {/* 2. hairline, 3. brand and link columns */}
        <div className="lp-rule mt-12 border-t pt-10 sm:mt-14">
          <div className="grid gap-9 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] sm:items-start">
            <div className="max-w-[32ch]">
              <Link href="/" aria-label="Stoq Finance home" className="inline-flex items-center gap-2.5"><Mark size={30} /><StoqWordmark height={30} className="lp-c1" /></Link>
              <p className="lp-dim mt-3 text-[14px] leading-[1.45]">The onchain exchange for stocks, crypto and the income they pay.</p>
            </div>
            <div className="grid grid-cols-2 gap-x-10 text-[14px] sm:justify-self-end sm:gap-x-16">
              <div>
                <div className="lp-eyebrow-plain mb-1">Product</div>
                <div className="flex flex-col">{FOOT_PRODUCT.map(([h, l]) => <Link key={h} href={h} className="lp-link flex min-h-11 items-center">{l}</Link>)}</div>
              </div>
              <div>
                <div className="lp-eyebrow-plain mb-1">Company</div>
                <div className="flex flex-col">{FOOT_COMPANY.map(([h, l]) => <Link key={h} href={h} className="lp-link flex min-h-11 items-center">{l}</Link>)}</div>
              </div>
            </div>
          </div>
        </div>

        {/* 4. bottom bar */}
        <div className="lp-rule mt-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-4 text-[12px]">
          <span className="lp-dim">© {new Date().getFullYear()} Stoq. Trading involves risk.</span>
          <div className="flex items-center gap-1">
            {SOCIAL.map((x) => (
              <a key={x.href} href={x.href} target="_blank" rel="noreferrer" aria-label={x.label} className="lp-link grid h-11 w-11 place-items-center rounded-full">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={x.d} /></svg>
              </a>
            ))}
          </div>
        </div>
      </div>

      {/* closing brand band */}
      <div aria-hidden className="lp-giant mt-6 select-none text-center">Stoq</div>
    </footer>
  );
}
