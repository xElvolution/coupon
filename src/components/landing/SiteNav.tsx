"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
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
      className="lp-hdr-btn grid lp-h44 w-11 shrink-0 place-items-center rounded-full"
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
  const [scrolled, setSolid] = useState(false);
  const home = usePathname() === "/";
  const solid = scrolled || !home;
  useEffect(() => {
    const f = () => setSolid(window.scrollY > 16);
    f();
    window.addEventListener("scroll", f, { passive: true });
    return () => window.removeEventListener("scroll", f);
  }, []);
  return (
    <header className={`lp-hdr on-dark fixed inset-x-0 top-0 z-50 transition-colors duration-500 ${solid ? "lp-hdr-solid" : ""}`}>
      <div className="mx-auto flex h-[60px] max-w-[1120px] items-center justify-between px-4 sm:px-8">
        <Link href="/" className="flex min-h-11 items-center" aria-label="COUPON home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/coupon-wordmark-dark.png" alt="COUPON" width={160} height={29} className="h-[22px] w-auto" />
        </Link>
        <nav className="lp-hdr-links hidden items-center gap-8 text-[13.5px] font-medium md:flex">
          <a href="/#how" className="lp-link">How it works</a>
          <a href="/#split" className="lp-link">Split</a>
          <a href="/#markets" className="lp-link">Markets</a>
          <a href="/#faq" className="lp-link">FAQ</a>
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/app" className="lp-pill inline-flex lp-h44 items-center gap-1.5 rounded-full px-5 text-[14px] font-semibold">Open app <span aria-hidden>→</span></Link>
        </div>
      </div>
    </header>
  );
}
