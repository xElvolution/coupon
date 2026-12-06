"use client";
/** Dividend calendar alerts: a toggle per stock and one "alert me" for push, e.g. "Buy the SPYx coupon before Fri". */
import { useState } from "react";
import Link from "next/link";
import type { Asset } from "@/components/ui/useUniverse";
import { Logo } from "@/components/perps/parts";
import { untilText } from "@/lib/dividends";
import { useAlertRules, usePush } from "./useAlerts";

export function PushButton({ compact = false }: { compact?: boolean }) {
  const push = usePush();
  const label = push.status === "on" ? "Push on" : push.status === "busy" ? "Turning on…" : push.status === "denied" ? "Blocked in browser" : push.status === "unsupported" ? "Push not supported here" : push.status === "unconfigured" ? "In-app only" : "Alert me";
  const off = push.status === "unsupported" || push.status === "unconfigured" || push.status === "denied" || push.status === "busy";
  return (
    <button data-tap="alert-push" disabled={off} onClick={() => (push.status === "on" ? push.disable() : push.enable())} aria-pressed={push.status === "on"} title={push.status === "unconfigured" ? "Web push needs the server's VAPID keys; alerts still show in the app" : undefined}
      className={`${compact ? "h-8 px-3 text-[11.5px]" : "h-9 px-4 text-[12.5px]"} rounded-full font-semibold transition-colors disabled:opacity-100 ${push.status === "on" ? "bg-lime text-[#ffffff]" : off ? "bg-surface-3 text-dim" : "bg-ink text-bg hover:opacity-90"}`}>
      {label}
    </button>
  );
}

export function DividendAlerts({ assets }: { assets: Asset[] }) {
  const { dividendOn, toggleDividend } = useAlertRules();
  const [lead, setLead] = useState(3);
  const payers = assets.filter((a) => a.div?.payer).sort((a, b) => (a.div?.next?.at ?? Infinity) - (b.div?.next?.at ?? Infinity));
  const on = payers.filter((a) => dividendOn(a.symbol)).length;
  return (
    <div className="panel overflow-hidden">
      <div className="panel-h">
        <span className="text-[13px] font-semibold text-ink">Dividend alerts{on ? <span className="num ml-1.5 text-[11px] font-normal text-lime">{on} on</span> : null}</span>
        <PushButton compact />
      </div>
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2 text-[11.5px] text-dim">
        <span>Remind me</span>
        <span className="flex rounded-md border border-line-2 p-0.5">
          {[1, 3, 7].map((d) => <button key={d} onClick={() => setLead(d)} className={`rounded px-2 py-0.5 ${lead === d ? "bg-surface-3 text-ink" : "text-dim"}`}>{d === 1 ? "1 day" : `${d} days`} before</button>)}
        </span>
      </div>
      <div className="max-h-[320px] overflow-y-auto">
        {payers.map((a) => {
          const active = dividendOn(a.symbol);
          return (
            <div key={a.symbol} className="flex items-center gap-2.5 border-b border-line px-3 py-2 last:border-0">
              <Logo symbol={a.symbol} size={24} />
              <Link href={`/app/asset/${a.symbol}`} className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-semibold text-ink">{a.ticker}</span>
                <span className="block text-[11px] text-dim">{a.div?.next ? `${a.div.next.kind === "estimated" ? "Est. " : ""}in ${untilText(a.div.next.at)}` : "No date yet"}</span>
              </Link>
              <button role="switch" aria-checked={active} aria-label={`Alert for ${a.ticker} dividend`} onClick={() => toggleDividend(a.symbol, lead)}
                className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${active ? "bg-lime" : "bg-surface-3"}`}>
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${active ? "left-[18px]" : "left-0.5"}`} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="px-3 py-2 text-[10.5px] leading-snug text-faint">You get a note like &quot;Buy the SPYx coupon before Fri&quot; ahead of each ex-date. <Link href="/app/alerts" className="text-lime hover:underline">All alerts</Link></div>
    </div>
  );
}
