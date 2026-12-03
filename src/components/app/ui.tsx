"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** Fixed layers render into body so page transitions never become their containing block. */
function Portal({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.body), []);
  return el ? createPortal(children, el) : null;
}
import type { MarketSnapshot } from "@/lib/types";
import type { TxState } from "../useVault";
import { explorerTx } from "@/lib/vault/deployment";
import { units, short } from "@/lib/format";
import { NetGrid } from "@/components/ui/NetGrid";
import { ReceiptTick } from "@/components/ui/ReceiptTick";

export function PageHead({ kicker, title, accent, sub, right }: { kicker: string; title: string; accent?: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-6">
      <div>
        <div className="micro !text-[9px] text-lime sm:!text-[10px]">{kicker}</div>
        <h1 className="display mt-1 text-[22px] leading-[1.06] sm:mt-3 sm:text-[clamp(2.2rem,4.5vw,3.5rem)] sm:leading-[0.98]">{title} {accent && <em className="text-lime">{accent}</em>}</h1>
        {sub && <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-dim sm:mt-3 sm:text-base">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

import { TOKEN_LOGOS } from "@/lib/token-logos";
const LOGOS = new Set(Object.keys(TOKEN_LOGOS));

/** Official xStock logo (public/tokens, from each mint's metadata), with a small p or d badge for the split tokens. */
export function TokenDot({ m, size = 36, badge }: { m: Pick<MarketSnapshot, "x" | "under" | "hue">; size?: number; badge?: "p" | "d" }) {
  const b = Math.max(12, Math.round(size * 0.42));
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {LOGOS.has(m.x) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={TOKEN_LOGOS[m.x]} alt={m.x} width={size} height={size} className="rounded-full border border-line-2" style={{ width: size, height: size }} />
      ) : (
        <span className="relative inline-flex h-full w-full items-center justify-center rounded-full border border-line-2 bg-surface-2 text-[10px] font-semibold text-ink">
          <span className="absolute inset-[3px] rounded-full opacity-35" style={{ background: m.hue }} />
          <span className="relative num">{m.under.slice(0, 4)}</span>
        </span>
      )}
      {badge && (
        <span
          className={`num absolute -bottom-0.5 -right-1 inline-flex items-center justify-center rounded-full border-2 border-bg font-semibold leading-none ${badge === "d" ? "bg-lime text-bg" : "bg-share text-bg"}`}
          style={{ width: b, height: b, fontSize: Math.max(8, Math.round(b * 0.6)) }}
        >
          {badge}
        </span>
      )}
    </span>
  );
}

export function TickerChips({ markets, value, onChange, page = false }: { markets: MarketSnapshot[]; value: string; onChange: (x: string) => void; page?: boolean }) {
  return (
    <div className={`no-scrollbar flex snap-x gap-1.5 overflow-x-auto pb-1 ${page ? "-mx-4 scroll-px-4 px-4" : "-mx-5 scroll-px-5 px-5"} [mask-image:linear-gradient(90deg,transparent,#000_16px,#000_calc(100%-28px),transparent)] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:[mask-image:none]`}>
      {markets.map((m) => (
        <button key={m.x} onClick={() => onChange(m.x)} aria-pressed={value === m.x} className={`relative flex h-11 shrink-0 snap-start items-center rounded-full border px-4 text-sm transition-colors sm:h-9 sm:px-3.5 ${value === m.x ? "border-transparent text-bg" : "border-transparent bg-surface-3 text-dim hover:text-ink"}`}>
          {value === m.x && <motion.span layoutId="chip" className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
          <span className="relative inline-flex items-center gap-2">{LOGOS.has(m.x) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={TOKEN_LOGOS[m.x]} alt="" width={18} height={18} className="rounded-full" style={{ width: 18, height: 18 }} />
          )}<span className="num">{m.x}</span></span>
        </button>
      ))}
    </div>
  );
}

export function Seg<T extends string>({ options, value, onChange }: { options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex w-full rounded-full bg-surface-3 p-1 sm:inline-flex sm:w-auto">
      {options.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} aria-pressed={value === k} className={`relative h-10 flex-1 whitespace-nowrap rounded-full px-3.5 text-xs transition-colors sm:h-9 sm:flex-none sm:px-4 sm:text-sm ${value === k ? "text-bg" : "text-dim hover:text-ink"}`}>
          {value === k && <motion.span layoutId={`seg-${options.map((o) => o[0]).join("")}`} className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
          <span className="relative">{l}</span>
        </button>
      ))}
    </div>
  );
}

export function AmountField({ label, value, onChange, max, suffix }: { label: string; value: string; onChange: (v: string) => void; max: number; suffix: string }) {
  return (
    <div className="coupon-hero on-dark relative min-w-0 overflow-hidden rounded-[28px] p-5">
      <NetGrid size={260} />
      <div className="relative">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-[14px] text-dim">{label}</span>
        <button onClick={() => onChange(String(Math.floor(max * 1e4) / 1e4))} className="-my-2 -mr-2 flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] text-dim transition-colors hover:text-lime">
          <span className="num whitespace-nowrap">{units(max, 4)}</span>
          <span className="rounded-full bg-white/10 px-2.5 py-1 font-semibold text-ink">Max</span>
        </button>
      </div>
      <div className="mt-2 flex min-w-0 items-center gap-3">
        <input inputMode="decimal" size={1} aria-label={label} value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" className="display tab-num h-14 min-w-0 flex-1 bg-transparent text-[44px] text-ink outline-none placeholder:text-faint sm:text-4xl" />
        <span className="num shrink-0 whitespace-nowrap rounded-full bg-white/10 px-3 py-1.5 text-sm text-ink">{suffix}</span>
      </div>
      </div>
    </div>
  );
}

export function Row({ k, v, accent }: { k: string; v: React.ReactNode; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-xs sm:py-2.5 sm:text-sm">
      <span className="min-w-0 text-dim">{k}</span>
      <span className={`num shrink-0 whitespace-nowrap text-right ${accent ? "text-lime" : "text-ink"}`}>{v}</span>
    </div>
  );
}

/** Clear label for the devnet mock assets. */
export function TestNote({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex gap-3 rounded-[18px] bg-surface-2 px-4 py-3 text-[13px] leading-relaxed text-dim">
      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-share" />
      <span>{children ?? "Settles on Solana. Dividends follow each xStock's onchain multiplier."}</span>
    </div>
  );
}

/** Shown when the wallet has no devnet SOL for fees. */
export function GasNote({ sol }: { sol: number | null }) {
  if (sol == null || sol >= 0.002) return null;
  return (
    <div className="flex flex-col gap-2 rounded-[18px] bg-surface-2 px-4 py-3 text-[13px] text-ink sm:flex-row sm:items-center sm:justify-between">
      <span>This wallet has {sol === 0 ? "no" : "almost no"} SOL for network fees.</span>
      <a href="https://faucet.solana.com" target="_blank" rel="noreferrer" className="inline-flex h-11 shrink-0 items-center font-semibold text-lime hover:underline sm:h-auto">Get SOL ↗</a>
    </div>
  );
}

export function TxModal({ tx, onClose }: { tx: TxState; onClose: () => void }) {
  const r = tx.receipt;
  const open = tx.state !== "idle";
  return (
    <Portal><AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(22,22,20,0.4)] p-3 backdrop-blur-[10px]" onClick={tx.state === "ok" || tx.state === "err" ? onClose : undefined}>
          <motion.div initial={{ y: 24, scale: 0.97, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ y: 12, opacity: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} onClick={(e) => e.stopPropagation()} className="no-scrollbar relative max-h-[calc(100svh-32px)] w-full max-w-md overflow-y-auto">
            {(tx.state === "signing" || tx.state === "confirming") && (
              <div className="rounded-[36px] bg-surface p-7">
                <span className="text-[13px] text-dim">{tx.state === "signing" ? "Approve in your wallet" : "Confirming"}</span>
                <div className="display mt-4 text-3xl">{tx.label}</div>
                <div className="mt-6 flex items-center gap-3 text-sm text-dim"><span className="live-dot h-2 w-2 rounded-full bg-lime" />{tx.state === "signing" ? "Waiting for your signature…" : "Transaction sent. Waiting for confirmation…"}</div>
              </div>
            )}
            {tx.state === "err" && (
              <div className="rounded-[36px] bg-surface p-7">
                <span className="text-[13px] text-dim">Transaction not sent</span>
                <div className="display mt-4 text-3xl">{tx.label}</div>
                <p className="mt-4 text-sm leading-relaxed text-ink">{tx.error}</p>
                <button onClick={onClose} className="mt-6 h-12 w-full rounded-full bg-surface-3 text-[15px] font-semibold text-ink">Close</button>
              </div>
            )}
            {tx.state === "ok" && r && (
              <div className="coupon-hero on-dark relative overflow-hidden rounded-[36px] p-6 text-white">
                <NetGrid size={360} place="bottom" />
                <div className="relative flex flex-col items-center pt-2 text-center">
                  <ReceiptTick />
                  <span className="mt-4 text-[13px] text-white/55">Confirmed on Solana</span>
                  <div className="mt-1.5 flex items-center gap-2.5 text-[30px] font-semibold leading-tight tracking-[-0.04em] text-white">{LOGOS.has(r.symbol) && <TokenDot m={{ x: r.symbol, under: r.symbol, hue: "#333" }} size={30} badge={r.badge} />}{r.title}</div>
                </div>
                <div className="relative mt-5 divide-y divide-white/[0.07] rounded-[22px] bg-white/[0.06] px-4 py-1">
                  {r.lines.map(([k, v], i) => <Row key={k} k={k} v={v} accent={i === r.lines.length - 1} />)}
                  <Row k="Time" v={new Date(r.at).toLocaleString()} />
                </div>
                <a href={explorerTx(r.sig)} target="_blank" rel="noreferrer" className="num relative mt-3 flex min-h-11 items-center justify-between gap-3 px-1 text-[13px] text-white/75 hover:underline"><span>{short(r.sig, 10, 10)}</span><span>View on Explorer ↗</span></a>
                <button onClick={onClose} className="relative mt-3 h-14 w-full rounded-full bg-lime text-[16px] font-semibold text-[#121a02]">Done</button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence></Portal>
  );
}

/** Mobile only: the primary action docks above the tab bar so the ticket is always reachable. */
export function StickyAction({ label, value, accent, children }: { label: string; value: string; accent?: boolean; children: React.ReactNode }) {
  return (
    <Portal><div className="fixed inset-x-0 above-dock z-30 px-3 md:hidden">
      <div className="rounded-2xl border border-line-2 bg-surface/95 p-2.5 shadow-[0_-12px_40px_-12px_rgba(0,0,0,.8)] backdrop-blur-[14px]">
        <div className="flex items-center justify-between gap-3 px-2 pb-2">
          <span className="micro !text-[9px] text-dim">{label}</span>
          <span className={`num whitespace-nowrap text-base ${accent ? "text-lime" : "text-ink"}`}>{value}</span>
        </div>
        {children}
      </div>
    </div></Portal>
  );
}
