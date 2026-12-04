"use client";
import { useState } from "react";
import { BottomSheet } from "./parts";
import { liquidationAllowed, localWhen } from "@/lib/hours";
import { useMounted } from "@/components/useMounted";
import { useNow } from "@/components/ui/kit";

/** Market-hours chip for stock (xStock) perps. Liquidations on stock pairs are paused outside US cash hours (coupon_perps, HoursClosed).
 *  Tapping it explains the rule in plain words. Crypto pairs render nothing here. */
export function PerpsHours({ stock }: { stock: boolean }) {
  const mounted = useMounted();
  const now = useNow(30_000);
  const [open, setOpen] = useState(false);
  if (!stock || !mounted) return null;
  const g = liquidationAllowed("xstock", new Date(now));
  const text = g.allowed ? "US market open" : `Liquidations paused${g.nextChange ? ` · reopens ${localWhen(g.nextChange)}` : ""}`;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Market hours" className="ap-pill mt-1.5 inline-flex h-[24px] max-w-full items-center gap-1.5 rounded-full px-2.5 text-[10.5px] font-medium">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${g.allowed ? "ap-dot-up" : "bg-warn"}`} />
        <span className="truncate">{text}</span>
        <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden className="shrink-0 opacity-70"><path d="M4 2.5 7.5 6 4 9.5" /></svg>
      </button>
      <BottomSheet always open={open} onClose={() => setOpen(false)}>
        <div className="ps pb-1">
          <div className="ps-t text-[15px] font-bold">Stock market hours</div>
          <div className="ps-dim mt-0.5 flex items-center gap-1.5 text-[11.5px]"><span className={`h-1.5 w-1.5 rounded-full ${g.allowed ? "ap-dot-up" : "bg-warn"}`} />{text}</div>
          <ul className="ps-t mt-3 space-y-2.5 text-[12.5px] leading-snug">
            <li><b>Stock perps pause liquidations outside US cash hours.</b> The US market trades 9:30 AM to 4:00 PM New York time, Monday to Friday, except holidays. When it is closed, nobody can liquidate a stock position. The rule is enforced on chain in coupon_perps: a liquidation attempt fails with HoursClosed.</li>
            <li><b>Crypto stays 24/7.</b> SOL, BTC and the other crypto perps can be traded and liquidated at any hour.</li>
            <li><b>It pauses liquidations, not losses.</b> Your profit and loss still moves with the price. The price can also gap when the market reopens, so a position can open the day already past its liquidation price.</li>
          </ul>
          <p className="ps-dim mt-3 text-[11px]">Times are shown in your local time{g.nextChange ? `. Next change: ${localWhen(g.nextChange)}` : ""}.</p>
        </div>
      </BottomSheet>
    </>
  );
}
