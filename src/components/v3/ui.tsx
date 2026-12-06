"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";

/** a sheet that rises from the bottom on phones and floats centered on desktop */
export function Sheet({ open, onClose, title, header, children, wide = false, tall = false, opaque = false }: { open: boolean; onClose: () => void; title?: React.ReactNode; header?: React.ReactNode; children: React.ReactNode; wide?: boolean; tall?: boolean; opaque?: boolean }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.body), []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!el) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[120] flex items-end justify-center bg-black/55 backdrop-blur-[6px] md:items-center md:p-6" onClick={onClose}>
          <motion.div
            initial={{ y: 40, opacity: 0, scale: 0.98 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 40, opacity: 0, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 36 }}
            drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.35 }} onDragEnd={(_, i) => i.offset.y > 110 && onClose()}
            onClick={(e) => e.stopPropagation()}
            className={`${opaque ? "sheet-opaque" : "glass-strong"} stoq-sheet relative flex ${tall ? "h-[92svh] max-h-[92svh]" : "max-h-[86svh]"} w-full flex-col overflow-hidden rounded-t-[28px] pt-3 md:rounded-[32px] ${wide ? "md:max-w-[560px]" : "md:max-w-[440px]"}`}
          >
            <div className="shrink-0 px-5">
              <div className="sheet-grip mx-auto mb-3 h-[5px] w-12 rounded-full bg-white/35 md:hidden" />
              {title && <div className="mb-4 text-center text-[15px] font-semibold text-ink">{title}</div>}
              {header}
            </div>
            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-[max(24px,env(safe-area-inset-bottom))] md:pb-6">
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    el,
  );
}

/** (i): the only place long explanations live */
export function Info({ title, children, className = "", size = 16, compact = false }: { title: string; children: React.ReactNode; className?: string; size?: number; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const hit = compact ? Math.max(20, size + 6) : Math.max(44, size + 8);
  return (
    <>
      <button type="button" aria-label={`About ${title}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }} className={`inline-grid shrink-0 place-items-center rounded-full text-dim transition-colors hover:text-lime ${className}`} style={{ width: hit, height: hit }}>
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.01" strokeLinecap="round" /></svg>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        <div className="space-y-3 text-[13.5px] leading-relaxed text-dim">{children}</div>
        <button onClick={() => setOpen(false)} className="mt-5 h-12 w-full rounded-full bg-surface-3 text-[14px] font-semibold text-ink">Got it</button>
      </Sheet>
    </>
  );
}

/** label / value row for detail sheets */
export function Fact({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-4 border-b border-white/[0.06] py-2.5 last:border-0"><span className="text-dim">{k}</span><span className="num text-right text-ink">{v}</span></div>;
}

export function Title({ title, sub, info, right }: { title: React.ReactNode; sub?: React.ReactNode; info?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="relative mb-6 text-center">
      <h1 className="display inline-flex items-center gap-1.5 text-[30px] leading-none text-ink sm:text-[36px]">{title}{info}</h1>
      {sub && <p className="mx-auto mt-1 max-w-md truncate text-[13px] text-dim">{sub}</p>}
      {right && <div className="absolute right-0 top-1 hidden md:block">{right}</div>}
    </div>
  );
}

/** centered segmented control with a sliding glass thumb */
export function Segment<T extends string>({ value, onChange, items, id, size = "md", className = "" }: { value: T; onChange: (v: T) => void; items: readonly (readonly [T, React.ReactNode])[]; id: string; size?: "sm" | "md"; className?: string }) {
  return (
    <div className={`flex justify-center ${className}`}>
      <div className="seg-track glass no-scrollbar inline-flex max-w-full gap-0.5 overflow-x-auto rounded-full p-1">
        {items.map(([k, l]) => (
          <button key={k} onClick={() => onChange(k)} className={`relative shrink-0 whitespace-nowrap rounded-full ${size === "sm" ? "h-8 px-3.5 text-[12px]" : "h-9 px-4 text-[13px]"} font-semibold transition-colors ${value === k ? "text-bg" : "text-dim hover:text-ink"}`}>
            {value === k && <motion.span layoutId={`seg3-${id}`} className="seg-thumb absolute inset-0 rounded-full bg-lime" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
            <span className="relative">{l}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Orb({ label, d, href, onClick, soon, primary }: { label: string; d: string; href?: string; onClick?: () => void; soon?: boolean; primary?: boolean }) {
  const body = (
    <motion.span whileHover={{ y: -3 }} whileTap={{ scale: 0.92 }} className="flex flex-col items-center gap-2">
      <span className={`relative grid h-[54px] w-[54px] place-items-center rounded-full ${primary ? "bg-lime text-white shadow-[0_12px_30px_-10px_rgba(153,69,255,0.7)]" : "glass text-ink"} ${soon ? "opacity-50" : ""}`}>
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
        {soon && <span className="absolute -bottom-1 rounded-full bg-surface-3 px-1.5 text-[8.5px] font-bold text-dim">SOON</span>}
      </span>
      <span className={`text-[12px] font-medium ${soon ? "text-faint" : "text-ink"}`}>{label}</span>
    </motion.span>
  );
  return href && !soon ? <Link href={href}>{body}</Link> : <button type="button" onClick={onClick}>{body}</button>;
}

/** shows a value, or dots when the eye is closed */
export function useHidden() {
  const [hide, setHide] = useState(false);
  useEffect(() => {
    setHide(localStorage.getItem("coupon.hide") === "1");
    const on = () => setHide(localStorage.getItem("coupon.hide") === "1");
    window.addEventListener("coupon:hide", on);
    return () => window.removeEventListener("coupon:hide", on);
  }, []);
  const toggle = () => { localStorage.setItem("coupon.hide", hide ? "0" : "1"); window.dispatchEvent(new Event("coupon:hide")); };
  return { hide, toggle };
}

export function Eye({ hide, onClick }: { hide: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={hide ? "Show balances" : "Hide balances"} className="grid h-7 w-7 place-items-center rounded-full text-dim hover:text-ink">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">{hide ? <path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4.4-1" /> : <><path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><circle cx="12" cy="12" r="2.6" /></>}</svg>
    </button>
  );
}

export const money = (n: number | null | undefined, hide = false, d = 2) => (hide ? "••••••" : n == null || !isFinite(n) ? "" : `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`);
export const pctS = (n: number | null | undefined, d = 2) => (n == null ? "" : `${n >= 0 ? "\u25B2\u2009" : ""}${(n * 100).toFixed(d)}%`);

export function Card({ children, className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={`card-v3 rounded-[24px] border border-white/[0.07] bg-white/[0.025] ${className}`} {...rest}>{children}</div>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-10 text-center text-[13px] text-faint">{children}</div>;
}
