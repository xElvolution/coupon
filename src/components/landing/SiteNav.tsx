"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { StoqGlyph, StoqWordmark } from "@/components/brand/Stoq";
import ThemeToggle from "@/components/ui/ThemeToggle";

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
        <Link href="/" className="flex min-h-11 items-center gap-2 text-[#f5f1fd]" aria-label="Stoq Finance home">
          <StoqGlyph size={26} className="tick" />
          <StoqWordmark height={28} className="tick-word" />
        </Link>
        <nav className="lp-hdr-links hidden items-center gap-8 text-[13.5px] font-medium md:flex">
          <a href="/#how" className="lp-link">How it works</a>
          <a href="/#split" className="lp-link">Split</a>
          <a href="/#markets" className="lp-link">Markets</a>
          <a href="/#faq" className="lp-link">FAQ</a>
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle className="lp-hdr-btn lp-h44" />
          <Link href="/app" className="lp-pill inline-flex lp-h44 items-center gap-1.5 rounded-full px-5 text-[14px] font-semibold">Open app <span aria-hidden>→</span></Link>
        </div>
      </div>
    </header>
  );
}
