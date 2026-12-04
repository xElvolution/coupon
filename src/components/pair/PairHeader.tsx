"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import { Logo } from "@/components/perps/parts";

/** Compact Bybit-style pair header: back, logo, pair name with a caret that opens the pair list, a second line for the session
 *  and name, and quick actions on the right. Sized from the dense tokens (--d-hdr, --d-logo, --d-pair). */
export function PairHeader({ symbol, pair, onPairs, back, line2, actions }: {
  symbol: string;
  pair: string;
  onPairs: () => void;
  back: { href?: string; onClick?: () => void; label: string };
  line2: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const cls = "ap-chip -ml-1 grid h-11 w-9 shrink-0 place-items-center rounded-full";
  const chev = <svg width="9" height="15" viewBox="0 0 9 15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 1.5 1.8 7.5 7 13.5" /></svg>;
  return (
    <div className="ap flex items-center gap-2" style={{ minHeight: "var(--d-hdr)" }}>
      {back.href ? <Link href={back.href} aria-label={back.label} className={cls}>{chev}</Link> : <button type="button" onClick={back.onClick} aria-label={back.label} className={cls}>{chev}</button>}
      <Logo symbol={symbol} size="hdr" />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onPairs} aria-label={`${pair}, switch pair`} className="ap-v flex items-center gap-1.5 font-semibold leading-[1.15] tracking-[-0.02em] text-[length:var(--d-pair)]">
          {pair}<svg width="10" height="10" viewBox="0 0 12 12" aria-hidden><path d="M2 4l4 4 4-4z" fill="currentColor" /></svg>
        </button>
        <div className="mt-[3px] flex min-w-0 items-center gap-1.5">{line2}</div>
      </div>
      {actions && <div className="flex shrink-0 items-center">{actions}</div>}
    </div>
  );
}

/** Underline tabs, dense: text from --d-tab, row height from --d-tab-h. */
export function PairTabs<T extends string>({ items, value, onChange, id, className = "" }: { items: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void; id: string; className?: string }) {
  return (
    <div role="tablist" className={`ap-rule flex gap-5 border-b ${className}`}>
      {items.map(([k, l]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)} style={{ minHeight: "var(--d-tab-h)" }} className={`relative font-semibold text-[length:var(--d-tab)] ${value === k ? "ap-v" : "ap-k"}`}>
          {l}{value === k && <motion.span layoutId={id} className="ap-tab-bar absolute inset-x-0 -bottom-px h-[2px] rounded-full" />}
        </button>
      ))}
    </div>
  );
}

/** One stat: small grey label over a value. Dense tokens set both sizes. */
export function StatCell({ k, children, right, className = "" }: { k: string; children: React.ReactNode; right?: boolean; className?: string }) {
  return (
    <div className={`min-w-0 ${right ? "text-right" : ""} ${className}`}>
      <div className="ap-k truncate text-[length:var(--d-lbl)] leading-[1.25]">{k}</div>
      <div className="num mt-px truncate font-medium leading-[1.25] text-[length:var(--d-val)]">{children}</div>
    </div>
  );
}
