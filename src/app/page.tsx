"use client";
import { TOKEN_LOGOS } from "@/lib/token-logos";
import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import SiteNav from "@/components/landing/SiteNav";
import TearCard from "@/components/TearCard";
import WhoBuys from "@/components/landing/WhoBuys";
import Faq from "@/components/landing/Faq";
import { FeatureGrid, LiveMarkets, SiteFooterLinks } from "@/components/landing/Features";
import Reveal from "@/components/landing/Reveal";
import { HeroCard } from "@/components/ui/HeroCard";
import MagneticLink from "@/components/landing/MagneticLink";
import { useMarkets } from "@/components/useMarkets";
import { usd, pct } from "@/lib/format";
import Link from "next/link";

gsap.registerPlugin(useGSAP);

export default function Home() {
  const hero = useRef<HTMLDivElement>(null);
  const { get } = useMarkets();
  const spy = get("SPYx");

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const tl = gsap.timeline({ defaults: { ease: "power4.out" } });
      tl.from(".h-line > span", { yPercent: 110, duration: 0.55, stagger: 0.07 })
        .from(".h-sub", { y: 16, opacity: 0, duration: 0.5, ease: "power3.out" }, 0.2)
        .from(".h-cta", { y: 16, opacity: 0, duration: 0.5, ease: "power3.out" }, 0.3)
        .from(".h-meta", { opacity: 0, duration: 0.5 }, 0.4);
    },
    { scope: hero },
  );

  return (
    <main className="overflow-x-clip">
      <SiteNav />

      <section ref={hero} className="relative pt-24 sm:pt-28">
        <div className="graph pointer-events-none absolute inset-0 opacity-70" />
        <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
          <div className="h-meta">
            <span className="inline-flex rounded-full bg-surface-3 px-3 py-1 text-[11px] font-medium text-dim">Tokenized stocks · Solana</span>
          </div>
          <h1 className="display mt-5 text-[clamp(2.6rem,11vw,6.2rem)] leading-[0.95] tracking-[-0.05em]">
            <span className="h-line block overflow-hidden pb-[0.06em]"><span className="block">Sell next year&apos;s</span></span>
            <span className="h-line block overflow-hidden pb-[0.08em]"><span className="block text-ink">dividends today.</span></span>
          </h1>

          <div className="mt-7 grid items-start gap-10 pb-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-10">
            <div>
              <p className="h-sub max-w-md text-[17px] leading-relaxed text-dim">
                Split a stock into the share you keep and a 12 month dividend coupon. Sell the income for cash today, or buy someone else&apos;s below fair value.
              </p>
              <div className="h-cta mt-7 flex max-w-[24rem] flex-col gap-3 sm:max-w-none sm:flex-row">
                <MagneticLink href="/app/split" className="btn btn-lime h-[52px] px-7 text-[15px]">Split my SPYx <span className="arr">→</span></MagneticLink>
                <a href="#sides" className="btn btn-line h-[52px] px-6 text-[15px]">Flip the coupon</a>
              </div>
              <div className="h-meta mt-8 grid max-w-md grid-cols-2 gap-4 border-t border-line pt-5">
                <div>
                  <div className="num text-[22px] text-ink">{usd(spy?.xPrice)}</div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-faint">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={TOKEN_LOGOS.SPYx} alt="" width={14} height={14} className="rounded-full" />
                    SPYx · live
                  </div>
                </div>
                <div>
                  <div className="num text-[22px] text-ink">{pct(spy?.trailingYield, 3)}</div>
                  <div className="mt-1 text-[11px] text-faint">Yield, last 12 months</div>
                </div>
              </div>
            </div>
            <TearCard />
          </div>
        </div>
      </section>

      <FeatureGrid />
      <WhoBuys />
      <LiveMarkets />
      <Faq />

      <section className="mx-auto max-w-6xl px-5 pb-8 sm:px-8">
        <Reveal>
          <HeroCard className="px-6 py-16 text-center sm:px-10 sm:py-20" pad="p-0">
            <h2 className="display mx-auto max-w-3xl text-[clamp(2.1rem,8vw,4.4rem)] leading-[0.98] text-white">Your next four dividends, <em className="text-lime">in hand today.</em></h2>
            <p className="mx-auto mt-5 max-w-md text-[16px] leading-relaxed text-white/65">Sign in with Google, email, X or Phantom. Trade stocks and crypto, split a stock and sell the income.</p>
            <div className="mx-auto mt-8 flex max-w-[24rem] flex-col justify-center gap-3 sm:max-w-none sm:flex-row">
              <MagneticLink href="/app/split" className="btn btn-lime h-[52px] px-7 text-[15px]">Split my SPYx <span className="arr">→</span></MagneticLink>
              <Link href="/app/markets" className="inline-flex h-[52px] items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold text-[#161615]">Browse markets</Link>
            </div>
          </HeroCard>
        </Reveal>
      </section>

      <footer className="relative pt-8 pb-8">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <Link href="/" aria-label="COUPON home" className="inline-flex items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/coupon-wordmark-light.png" alt="COUPON" width={140} height={28} className="logo-light h-6 w-auto" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/coupon-wordmark-dark.png" alt="COUPON" width={140} height={28} className="logo-dark h-6 w-auto" />
          </Link>
          <p className="mt-2 text-[13px] text-dim">Trade it, split it, earn on it, predict with it.</p>
          <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-1 text-[13px] text-dim">
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">Product</div>
              <div className="flex flex-col">
                <Link href="/app/markets" className="py-1.5 hover:text-ink">Markets</Link>
                <Link href="/app/split" className="py-1.5 hover:text-ink">Split</Link>
                <Link href="/app/trade" className="py-1.5 hover:text-ink">Trade</Link>
                <Link href="/app/predictions" className="py-1.5 hover:text-ink">Predict</Link>
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">Company</div>
              <div className="flex flex-col">
                <Link href="/legal/terms" className="py-1.5 hover:text-ink">Terms</Link>
                <Link href="/legal/privacy" className="py-1.5 hover:text-ink">Privacy</Link>
                <Link href="/legal/risk" className="py-1.5 hover:text-ink">Risk</Link>
              </div>
            </div>
          </div>
        </div>
        <SiteFooterLinks />
      </footer>
    </main>
  );
}
