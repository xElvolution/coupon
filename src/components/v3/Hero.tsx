"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useSpring, useTransform } from "framer-motion";
import { Logo } from "@/components/perps/parts";
import { useNow } from "@/components/ui/kit";
import type { Asset } from "@/components/ui/useUniverse";
import { upcoming } from "@/components/dividends/parts";
import { untilText } from "@/lib/dividends";
import Icon3D from "./Icon3D";
import { Eye, Info, money, useHidden } from "./ui";

/** counts up to a value the first time it shows */
export function CountUp({ v, hide, d = 2, className = "" }: { v: number; hide: boolean; d?: number; className?: string }) {
  const [n, setN] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    const c = animate(last.current, v, { duration: last.current === 0 ? 1.4 : 0.5, ease: [0.16, 1, 0.3, 1], onUpdate: (x) => setN(x) });
    last.current = v;
    return () => c.stop();
  }, [v]);
  return <span className={className}>{money(n, hide, d)}</span>;
}

/** The home focal piece: a glass coupon you can tilt. Main half holds your money, the stub holds your next dividend. */
export function HeroTicket({ total, openPnl, projected, claimable, assets }: { total: number; openPnl: number; projected: number; claimable: number; assets: Asset[] }) {
  const { hide, toggle } = useHidden();
  const now = useNow(30_000);
  const next = upcoming(assets)[0];
  const mx = useMotionValue(0), my = useMotionValue(0);
  const rx = useSpring(useTransform(my, [-0.5, 0.5], [7, -7]), { stiffness: 150, damping: 18 });
  const ry = useSpring(useTransform(mx, [-0.5, 0.5], [-9, 9]), { stiffness: 150, damping: 18 });
  const gx = useTransform(mx, [-0.5, 0.5], ["0%", "100%"]);
  const glare = useTransform(gx, (g) => `radial-gradient(600px circle at ${g} 0%, rgba(255,255,255,0.10), transparent 45%)`);
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5); my.set((e.clientY - r.top) / r.height - 0.5);
  };
  const reset = () => { mx.set(0); my.set(0); };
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
    <div className="relative mx-auto w-full max-w-[860px] [perspective:1400px]">
      {/* floating glass props around the coupon */}
      <div className="pointer-events-none absolute inset-0 -z-0 hidden sm:block">
        <span className="absolute -left-14 top-6"><Icon3D name="coins" size={64} mode="still" float /></span>
        <span className="absolute -right-12 -top-6"><Icon3D name="spark" size={48} mode="still" float delay={1.2} /></span>
        <span className="absolute -bottom-8 -right-6"><Icon3D name="coin" size={56} mode="still" float delay={2.1} /></span>
      </div>
      <motion.div
        onPointerMove={onMove} onPointerLeave={reset}
        style={{ rotateX: rx, rotateY: ry, transformStyle: "preserve-3d" }}
        initial={{ opacity: 0, y: 30, rotateX: 18 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
        className="relative"
      >
        <div ref={tk} className="hero-ticket relative overflow-hidden rounded-[30px] border border-white/10 bg-[linear-gradient(150deg,rgba(28,36,26,0.92),rgba(12,16,20,0.94)_45%,rgba(10,13,17,0.96))] shadow-[0_40px_120px_-40px_rgba(169, 150, 255,0.35)]">
          <div className="holo absolute inset-0 opacity-40 mix-blend-screen" />
          <motion.div className="absolute inset-0" style={{ background: glare }} />
          <div className="sweep absolute inset-0" />
          <div className="relative flex flex-col md:flex-row">
            {/* main */}
            <div className="flex flex-1 flex-col items-center px-6 pb-7 pt-8 text-center md:py-10">
              <div className="flex items-center gap-1 text-[12.5px] font-medium text-dim">
                Total assets
                <Eye hide={hide} onClick={toggle} />
              </div>
              <div className="fig mt-1 text-[44px] font-semibold leading-none text-ink sm:text-[56px]"><CountUp v={total} hide={hide} /></div>
              <div className="mt-3 flex items-center gap-2 text-[12.5px]">
                <span className="text-faint">Open P&amp;L</span>
                <span className={`fig font-semibold ${openPnl >= 0 ? "text-up" : "text-down"}`}>{hide ? "••••" : `${openPnl >= 0 ? "+" : "-"}$${Math.abs(openPnl).toFixed(2)}`}</span>
              </div>
            </div>
            {/* perforation */}
            <div ref={perf} className="relative mx-6 md:mx-0 md:my-6">
              <div className="perf-line md:hidden" />
              <div className="dash-v hidden h-full md:block" />
            </div>
            {/* stub: the dividend */}
            <div className="flex flex-col items-center px-6 pb-8 pt-6 text-center md:w-[300px] md:py-10">
              <div className="flex items-center gap-1 text-[12px] font-semibold text-lime">
                <Icon3D name="calendar" size={22} mode="still" />
                Next dividend
                <Info title="Dividends" size={14}>
                  <p>Hold a stock or its dividend coupon and the payout lands in your vault.</p>
                  <p>Dates come from each stock&apos;s on chain history. Marked Est. when projected from its usual rhythm.</p>
                </Info>
              </div>
              {next ? (
                <Link href="/app/dividends" className="mt-3 flex flex-col items-center">
                  <div className="flex items-center gap-2">
                    <Logo symbol={next.a.symbol} size={28} />
                    <span className="text-[15px] font-semibold text-ink">{next.a.ticker}</span>
                    {next.next.kind === "estimated" && <span className="rounded-full bg-white/[0.07] px-1.5 py-0.5 text-[9.5px] font-bold text-dim">EST.</span>}
                  </div>
                  <div className="fig mt-2 text-[30px] font-semibold leading-none text-lime">{untilText(next.next.at, now)}</div>
                </Link>
              ) : <div className="mt-4 h-14 w-32 animate-pulse rounded-xl bg-white/[0.04]" />}
              <div className="mt-4 flex gap-5 text-[11.5px]">
                <div><div className="text-faint">Ready</div><div className="fig mt-0.5 font-semibold text-ink">{money(claimable, hide)}</div></div>
                <div><div className="text-faint">12 mo. Est.</div><div className="fig mt-0.5 font-semibold text-ink">{money(projected, hide)}</div></div>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
