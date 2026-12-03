import type { Metadata, Viewport } from "next";
import "./globals.css";
import Providers from "@/components/Providers";
import { getSnapshotFast } from "@/lib/cache";
import { getChainMarketsFast } from "@/lib/vault-cache";

// Every page carries the last good market snapshot in its HTML, so numbers show on first paint.
export const dynamic = "force-dynamic";

// Self-hosted type (see globals.css). The latin files load first on every page.
const FONTS = ["geist-variable", "bricolage-grotesque-latin-wdth-normal", "figtree-latin-wght-normal", "martian-mono-latin-wght-normal"];

export const metadata: Metadata = {
  title: "COUPON · Sell next year's dividends today",
  description: "COUPON splits xStocks on Solana into principal and a 12 month dividend claim you can sell for cash today.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f2f1ed" };
const THEME_BOOT = `(function(){try{if(!localStorage.getItem("coupon.theme.v2")){localStorage.setItem("coupon.theme","light");localStorage.setItem("coupon.theme.v2","1");}var t=localStorage.getItem("coupon.theme")||"light";var mode=t==="system"?(window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):t;var d=document.documentElement;if(mode==="light")d.classList.add("light");else d.classList.remove("light");d.setAttribute("data-theme",mode);var lang=localStorage.getItem("coupon.lang")||"en";d.lang=lang;d.dir=lang==="ar"?"rtl":"ltr";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",mode==="light"?"#f2f1ed":"#07090c");}catch(e){}})();`;


export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [initial, initialMarkets] = await Promise.all([getSnapshotFast(), getChainMarketsFast()]);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {FONTS.map((f) => <link key={f} rel="preload" href={`/fonts/${f}.woff2`} as="font" type="font/woff2" crossOrigin="anonymous" />)}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="noise min-h-screen">
        <Providers initial={initial} initialMarkets={initialMarkets}>{children}</Providers>
      </body>
    </html>
  );
}
