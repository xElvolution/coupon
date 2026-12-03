"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

export default function SiteNav() {
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const f = () => setSolid(window.scrollY > 16);
    f();
    window.addEventListener("scroll", f, { passive: true });
    return () => window.removeEventListener("scroll", f);
  }, []);
  return (
    <header className={`fixed inset-x-0 top-0 z-50 border-b transition-colors duration-300 ${solid ? "border-line bg-[#f2f1ed]/95" : "border-transparent bg-[#f2f1ed]/88"} backdrop-blur-[16px]`}>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
        <Link href="/" className="flex min-h-11 items-center" aria-label="COUPON home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/coupon-wordmark-light.png" alt="COUPON" width={160} height={32} className="h-7 w-auto" />
        </Link>
        <nav className="hidden items-center gap-7 text-[14px] font-medium text-dim md:flex">
          <a href="#features" className="transition-colors hover:text-ink">Product</a>
          <a href="#markets" className="transition-colors hover:text-ink">Markets</a>
          <a href="#sides" className="transition-colors hover:text-ink">Sell or buy</a>
          <a href="#faq" className="transition-colors hover:text-ink">FAQ</a>
        </nav>
        <Link href="/app" className="btn btn-lime h-11 px-5 text-[14px] md:h-10">Open app <span className="arr">→</span></Link>
      </div>
    </header>
  );
}
