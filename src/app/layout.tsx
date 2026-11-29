import type { Metadata, Viewport } from "next";
import { Fraunces, Inter_Tight, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import Providers from "@/components/Providers";
import { getSnapshotFast } from "@/lib/cache";
import { getChainMarketsFast } from "@/lib/vault-cache";

// Every page carries the last good market snapshot in its HTML, so numbers show on first paint.
export const dynamic = "force-dynamic";

const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", axes: ["opsz"], display: "swap" });
const inter = Inter_Tight({ subsets: ["latin", "latin-ext"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "COUPON · Sell next year's dividends today",
  description: "COUPON splits xStocks on Solana into principal and a 12 month dividend claim you can sell for cash today.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0a0b0d" };
const THEME_BOOT = `(function(){try{var t=localStorage.getItem("coupon.theme")||"dark";var mode=t==="system"?(window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):t;var d=document.documentElement;if(mode==="light")d.classList.add("light");else d.classList.remove("light");d.setAttribute("data-theme",mode);var lang=localStorage.getItem("coupon.lang")||"en";d.lang=lang;d.dir=lang==="ar"?"rtl":"ltr";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",mode==="light"?"#f3f5ef":"#07090c");}catch(e){}})();`;


export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [initial, initialMarkets] = await Promise.all([getSnapshotFast(), getChainMarketsFast()]);
  return (
    <html lang="en" suppressHydrationWarning className={`${fraunces.variable} ${inter.variable} ${mono.variable}`}>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} /></head>
      <body className="noise min-h-screen">
        <Providers initial={initial} initialMarkets={initialMarkets}>{children}</Providers>
      </body>
    </html>
  );
}
