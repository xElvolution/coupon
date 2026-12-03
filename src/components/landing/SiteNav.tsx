"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";

function ThemeToggle() {
  const { mode, setTheme } = useI18n();
  const reduced = useReducedMotion();
  const dark = mode === "dark";
  return (
    <button
      type="button"
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      onClick={() => setTheme(dark ? "light" : "dark")}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-3 text-ink"
    >
      <motion.svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" animate={{ rotate: dark ? 0 : 90 }} transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 22 }}>
        {dark ? (
          <motion.path d="M16.5 13.5A6.5 6.5 0 1 1 10.5 7.5 5 5 0 0 0 16.5 13.5z" fill="currentColor" stroke="none" initial={{ scale: 0.8 }} animate={{ scale: 1 }} />
        ) : (
          <>
            <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
            {[[12,2],[12,22],[2,12],[22,12],[4.9,4.9],[19.1,19.1],[4.9,19.1],[19.1,4.9]].map(([x,y], i) => (
              <motion.line key={i} x1="12" y1="12" x2={x} y2={y} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: reduced ? 0 : 0.35, delay: i * 0.02 }} />
            ))}
          </>
        )}
      </motion.svg>
    </button>
  );
}

export default function SiteNav() {
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const f = () => setSolid(window.scrollY > 16);
    f();
    window.addEventListener("scroll", f, { passive: true });
    return () => window.removeEventListener("scroll", f);
  }, []);
  return (
    <header className={`fixed inset-x-0 top-0 z-50 border-b backdrop-blur-[16px] transition-colors duration-300 ${solid ? "border-line bg-bg/95" : "border-transparent bg-bg/88"}`}>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
        <Link href="/" className="flex min-h-11 items-center" aria-label="COUPON home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/coupon-wordmark-light.png" alt="COUPON" width={160} height={32} className="logo-light h-7 w-auto" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/coupon-wordmark-dark.png" alt="COUPON" width={160} height={32} className="logo-dark h-7 w-auto" />
        </Link>
        <nav className="hidden items-center gap-7 text-[14px] font-medium text-dim md:flex">
          <a href="#features" className="transition-colors hover:text-ink">Product</a>
          <a href="#markets" className="transition-colors hover:text-ink">Markets</a>
          <a href="#sides" className="transition-colors hover:text-ink">Sell or buy</a>
          <a href="#faq" className="transition-colors hover:text-ink">FAQ</a>
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/app" className="btn btn-lime h-11 px-5 text-[14px] md:h-10">Open app <span className="arr">→</span></Link>
        </div>
      </div>
    </header>
  );
}
