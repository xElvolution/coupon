"use client";
import Link from "next/link";
import { useEffect } from "react";
import { PageHead } from "@/components/app/ui";
import { NEWS_VERSION } from "@/components/perps/AccountTools";

const NOTES: { date: string; title: string; items: [string, string][] }[] = [
  {
    date: "December 2026",
    title: "Pro trading",
    items: [
      ["Perps order management", "Take profit and stop loss by price, ROI or PnL with live estimates, partial exits, trailing stops kept on chain by the keeper, close by limit, reduce only, reverse, close all and a max slippage setting. Filling one exit cancels the other."],
      ["A fuller ticket", "Size by margin, USD or coin with a percent of balance slider, available to trade and current position lines, and a summary with order value, margin, slippage, fees and the next hour of funding. Scaled limit ladders and TWAP."],
      ["Account and funding", "Account health with margin used, maintenance margin and leverage, a funding history tab with dividend carry, and a market status line for Pyth, the keeper and RPC."],
      ["Coupon loans", "Borrow USDC against coupons and let their dividends repay the loan. Coupons are priced from the pools inside a Pyth cap on the stock price."],
      ["Order desk", "Limit, TWAP and recurring orders on the coupon and share pools. Every keeper filled slice is held on chain within 3% of a Pyth bounded price."],
      ["Alerts", "Price, liquidation distance, loan health and dividend reminders in the app and by push."],
    ],
  },
];

export default function WhatsNewPage() {
  useEffect(() => { try { localStorage.setItem("coupon.whatsnew.seen", NEWS_VERSION); } catch { /* none */ } }, []);
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 pb-28 pt-4 sm:gap-6 sm:px-6 sm:pt-8">
      <PageHead kicker="Release notes" title="What's" accent="new" sub="What changed in Coupon, newest first." />
      {NOTES.map((n) => (
        <section key={n.date} className="card p-4 sm:p-6">
          <div className="text-[12px] font-medium text-lime">{n.date}</div>
          <h2 className="mt-1 text-[18px] font-semibold text-ink">{n.title}</h2>
          <ul className="mt-3 space-y-3">
            {n.items.map(([t, d]) => <li key={t} className="text-[13px] leading-snug"><span className="block font-semibold text-ink">{t}</span><span className="text-dim">{d}</span></li>)}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap justify-center gap-2 text-[13px]">
        {[["/app/perps", "Open perps"], ["/app/borrow", "Coupon loans"], ["/app/trade/orders", "Order desk"], ["/app/alerts", "Alerts"]].map(([h, t]) => <Link key={h} href={h} className="rounded-full bg-surface px-4 py-2 font-semibold text-ink hover:bg-surface-2">{t}</Link>)}
      </div>
    </div>
  );
}
