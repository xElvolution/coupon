"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { useWallet } from "@/lib/wallet";
import { useWalletModal } from "@/lib/wallet";
import { Logo } from "@/components/perps/parts";
import { useNow } from "@/components/ui/kit";
import type { Asset } from "@/components/ui/useUniverse";
import { upcoming } from "@/components/dividends/parts";
import { untilText } from "@/lib/dividends";
import FlatIcon from "./FlatIcon";
import { NetGrid } from "@/components/ui/NetGrid";
import { StrataDepth } from "@/components/brand/Strata";
import { SkelBar } from "@/components/ui/shell";
import { Eye, Info, money, useHidden } from "./ui";
import { useI18n } from "@/lib/i18n";

/** counts up to a value the first time it shows */
export function CountUp({ v, hide, d = 2, className = "" }: { v: number; hide: boolean; d?: number; className?: string }) {
  const [n, setN] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    const c = animate(last.current, v, { duration: last.current === 0 ? 1 : 0.4, ease: [0.16, 1, 0.3, 1], onUpdate: (x) => setN(x) });
    last.current = v;
    return () => c.stop();
  }, [v]);
  return <span className={className}>{money(n, hide, d)}</span>;
}

/** The home focal piece: one deep purple card. Your money up top, Strata depth bands, then your next dividend. */
export function HeroTicket({ ready = true, total, openPnl, projected, claimable, assets }: { ready?: boolean; total: number; openPnl: number; projected: number; claimable: number; assets: Asset[] }) {
  const { t, lang } = useI18n();
  const { hide, toggle } = useHidden();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const now = useNow(30_000);
  const next = upcoming(assets)[0];
  const top = assets.filter((a) => (a.div?.yield ?? 0) > 0).sort((x, y) => (y.div?.yield ?? 0) - (x.div?.yield ?? 0))[0];
  const mx = useMotionValue(0);
  const gx = useTransform(mx, [-0.5, 0.5], ["0%", "100%"]);
  const glare = useTransform(gx, (g) => `radial-gradient(600px circle at ${g} 0%, rgba(255,255,255,0.10), transparent 45%)`);
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
  };
  const tk = useRef<HTMLDivElement>(null), perf = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = tk.current, p = perf.current;
    if (!t || !p) return;
    const fit = () => { t.style.setProperty("--cy", `${p.offsetTop + p.offsetHeight / 2}px`); t.style.setProperty("--cx", `${p.offsetLeft + p.offsetWidth / 2}px`); };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(t);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="relative mx-auto w-full max-w-[760px]">
      <motion.div onPointerMove={onMove} onPointerLeave={() => mx.set(0)} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} className="relative">
        <div ref={tk} className="hero-strata on-dark relative overflow-hidden rounded-[28px] border border-white/10 bg-[linear-gradient(150deg,rgba(26,12,50,0.92),rgba(13,6,26,0.94)_45%,rgba(11,5,22,0.96))] shadow-[0_30px_80px_-40px_rgba(153,69,255,0.3)]">
          <NetGrid className="md:hidden" />
          <div className="holo absolute inset-0 opacity-40 mix-blend-screen md:hidden" />
          <motion.div className="absolute inset-0" style={{ background: glare }} />
          <div className="sweep absolute inset-0" />
          <div className="relative flex flex-col md:flex-row">
            {/* main */}
            <div className="flex flex-1 flex-col items-start px-5 pb-4 pt-5 text-left md:py-8">
              <div className="flex items-center gap-1 text-[14px] text-white/60">
                {w.connected || !top ? t("Total assets") : t("Top dividend yield")}
                {w.connected && <Eye hide={hide} onClick={toggle} />}
              </div>
              {w.connected ? (
                <>
                  {ready ? (
                    <>
                      <div className="display tab-num mt-3 text-[48px] leading-none text-white sm:text-[52px]"><CountUp v={total} hide={hide} /></div>
                      <div className="mt-2.5 flex items-center gap-2 text-[13px]">
                        <span className="text-white/50">{t("Open P&L")}</span>
                        <span className={`fig font-semibold ${openPnl >= 0 ? "text-up" : "text-down"}`}>{hide ? "••••" : `${openPnl >= 0 ? "+" : "-"}$${Math.abs(openPnl).toFixed(2)}`}</span>
                      </div>
                    </>
                  ) : (
                    <div aria-label="Loading balance" className="mt-3">
                      <SkelBar tone="dark" w={190} h={46} className="rounded-2xl" />
                      <SkelBar tone="dark" w={130} h={13} className="mt-3" />
                    </div>
                  )}
                </>
              ) : (
                <>
                {top?.div && (
                  <Link href={`/app/asset/${top.symbol}`} className="mt-3 block w-full">
                    <div className="display tab-num text-[48px] leading-none text-white sm:text-[52px]">{(top.div.yield * 100).toFixed(2)}<span className="text-[28px] text-white/70">%</span></div>
                    <div className="mt-2 flex items-center gap-2 text-[13px]">
                      <Logo symbol={top.symbol} size={18} />
                      <span className="font-semibold text-white">{top.ticker}</span>
                    </div>
                    <div className="mt-1 w-full text-[13px] leading-5 text-white/60">{t("trailing 12 months, paid on chain")}</div>
                  </Link>
                )}
                <button onClick={() => setVisible(true)} className="mt-4 inline-flex h-[50px] shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-lime px-8 text-[15.5px] font-semibold text-[#ffffff]">{t("Connect wallet")}</button>
                </>
              )}
            </div>
            {/* Strata: order book depth as terraced bands */}
            <div ref={perf} className="relative px-5 md:w-[34%] md:self-end md:px-0 md:pb-6">
              <StrataDepth height={58} className="block md:h-[120px]" />
            </div>
            {/* stub: the dividend */}
            <div className="flex flex-col items-start px-5 pb-5 pt-3.5 text-left md:w-[300px] md:py-8">
              <div className="flex items-center gap-1.5 text-[13px] text-white/60">
                <FlatIcon name="calendar" size={15} />
                {t("Next dividend")}
                <Info title={t("Dividends")} size={14}>
                  <p>{t("Hold a stock or its dividend coupon and the payout lands in your vault.")}</p>
                  <p>{t("Dates come from each stock's on chain history. Marked Est. when projected from its usual rhythm.")}</p>
                </Info>
              </div>
              {next ? (
                <Link href="/app/dividends" className="mt-2 flex w-full items-center justify-between md:mt-3 md:w-auto md:flex-col md:gap-2">
                  <div className="flex items-center gap-2">
                    <Logo symbol={next.a.symbol} size={22} />
                    <span className="text-[14px] font-semibold text-ink">{next.a.ticker}</span>
                    {next.next.kind === "estimated" && <span className="rounded-full bg-white/[0.07] px-1.5 py-0.5 text-[9px] font-bold text-dim">{t("Est.")}</span>}
                  </div>
                  <div className="display tab-num text-[26px] leading-none text-lime md:text-[30px]">{untilText(next.next.at, now, lang)}</div>
                </Link>
              ) : <div className="mt-2 h-8 w-32 animate-pulse rounded-xl bg-white/[0.04]" />}
              {w.connected && ready && (
                <div className="mt-3 flex w-full justify-between text-[12.5px] md:mt-4 md:w-auto md:gap-5">
                  <div className="flex gap-1.5 md:block"><span className="text-faint">{t("Ready")}</span><span className="fig font-semibold text-ink md:mt-0.5 md:block">{money(claimable, hide)}</span></div>
                  <div className="flex gap-1.5 md:block"><span className="text-faint">{t("12 mo. Est.")}</span><span className="fig font-semibold text-ink md:mt-0.5 md:block">{money(projected, hide)}</span></div>
                </div>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
