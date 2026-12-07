"use client";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { Logo } from "@/components/perps/parts";

/** Spacing and type tokens taken from the seanaiux / Daily / Finora frames at 390px. */
export const UI = {
  margin: 20,
  section: 32,
  cardPad: 16,
  gap: 12,
  heroRadius: 28,
  rowRadius: 22,
  pill: 999,
  title: 19,
  body: 15,
  sub: 12,
  heroNum: 52,
  row: 64,
  navClear: 132,
} as const;

const ease = [0.16, 1, 0.3, 1] as const;

export function SectionHeader({ title, href, link, info }: { title: ReactNode; href?: string; link?: string; info?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
      <div className="flex items-center gap-2">
        {info}
        {href && link && (
          <Link href={href} className="text-[14px] font-medium text-dim hover:text-ink">
            {link}
          </Link>
        )}
      </div>
    </div>
  );
}

export function ListRow({
  href, logo, title, sub, value, hint, onClick, tone,
}: {
  href?: string;
  logo?: string;
  title: ReactNode;
  sub?: ReactNode;
  value?: ReactNode;
  hint?: ReactNode;
  onClick?: () => void;
  tone?: "up" | "down" | "muted";
}) {
  const inner = (
    <>
      {logo ? <Logo symbol={logo} size={40} /> : null}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold tracking-[-0.015em] text-ink">{title}</div>
        {sub != null && <div className="mt-0.5 truncate text-[12px] text-dim">{sub}</div>}
      </div>
      {(value != null || hint != null) && (
        <div className="shrink-0 text-right">
          {value != null && <div className={`fig text-[15px] font-semibold tabular-nums ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}>{value}</div>}
          {hint != null && <div className={`fig mt-0.5 text-[12px] ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-dim"}`}>{hint}</div>}
        </div>
      )}
    </>
  );
  const cls = "list-row flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left";
  if (href) return <Link href={href} className={cls}>{inner}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={cls}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

export function ListCard({ children }: { children: ReactNode }) {
  return <div className="list-card overflow-hidden rounded-[22px] bg-surface">{children}</div>;
}

export function ScrollCards({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div
      className="no-scrollbar -mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 sm:mx-0 sm:px-0"
      aria-label={label}
    >
      {children}
    </div>
  );
}

export function AccountCard({
  href, logo, name, amount, change, action, actionHref,
}: {
  href?: string;
  logo?: string;
  name: string;
  amount: ReactNode;
  change?: ReactNode;
  changeUp?: boolean;
  action?: string;
  actionHref?: string;
}) {
  const body = (
    <div className="flex h-full flex-col rounded-[22px] bg-surface p-4" style={{ width: 168, minHeight: 132 }}>
      <div className="flex items-center gap-2">
        {logo && <Logo symbol={logo} size={28} />}
        {!logo && <span data-fallback="logo" className="grid h-7 w-7 place-items-center rounded-lg bg-surface-3 text-[11px] font-semibold text-ink">{name.slice(0, 1)}</span>}
        <div className="truncate text-[13px] font-semibold text-ink">{name}</div>
      </div>
      <div className="fig mt-3 text-[22px] font-semibold leading-none tracking-[-0.03em] text-ink">{amount}</div>
      {change != null && <div className="mt-1.5 text-[12px] font-medium">{change}</div>}
      {action && <div className="mt-auto pt-3 text-[12px] font-semibold text-dim">{action}</div>}
    </div>
  );
  const wrap = "snap-start shrink-0";
  if (href) return <Link href={href} className={wrap}>{body}</Link>;
  if (actionHref) return <Link href={actionHref} className={wrap}>{body}</Link>;
  return <div className={wrap}>{body}</div>;
}

export function PillTabs<T extends string>({
  value, onChange, items, id,
}: {
  id: string;
  value: T;
  onChange: (v: T) => void;
  items: readonly (readonly [T, string])[];
}) {
  return (
    <div className="row-c flex gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label={id}>
      {items.map(([k, l]) => {
        const on = value === k;
        return (
          <button
            key={k}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(k)}
            className={`relative h-10 shrink-0 rounded-full px-4 text-[13.5px] font-semibold ${on ? "text-white" : "text-dim"}`}
          >
            {on && (
              <motion.span layoutId={`${id}-pill`} className="absolute inset-0 rounded-full bg-[#110a26]" transition={{ type: "spring", stiffness: 420, damping: 32 }} />
            )}
            {!on && <span className="absolute inset-0 rounded-full bg-surface-3" />}
            <span className="relative">{l}</span>
          </button>
        );
      })}
    </div>
  );
}

export function riseProps(i = 0, reduced?: boolean | null) {
  if (reduced) return {};
  return {
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.45, delay: Math.min(i * 0.07, 0.35), ease },
  };
}

export function useRise() {
  const reduced = useReducedMotion();
  return (i = 0) => riseProps(i, reduced);
}

/** loading state shaped like a detail screen: hero, actions, rows, so the screen is filled while data arrives */
export function PageSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading">
      <div className="h-[260px] animate-pulse rounded-[28px] bg-surface-3" />
      <div className="grid grid-cols-2 gap-2">
        <div className="h-12 animate-pulse rounded-full bg-surface-3" />
        <div className="h-12 animate-pulse rounded-full bg-surface-3" />
      </div>
      <div className="overflow-hidden rounded-[22px] bg-surface">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex min-h-16 items-center gap-3 px-4 py-3">
            <span className="h-10 w-10 animate-pulse rounded-full bg-surface-3" />
            <span className="h-3.5 flex-1 animate-pulse rounded-full bg-surface-3" />
            <span className="h-3.5 w-16 animate-pulse rounded-full bg-surface-3" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** true once every source has answered, or after a grace period so a silent source never leaves a skeleton up */
export function useSettled(done: boolean, graceMs = 8000) {
  const [late, setLate] = useState(false);
  useEffect(() => { const id = setTimeout(() => setLate(true), graceMs); return () => clearTimeout(id); }, [graceMs]);
  return done || late;
}

/** a bar standing in for a number that has not arrived yet; tone "dark" for charcoal heroes */
export function SkelBar({ w, h = 14, tone = "auto", className = "" }: { w: number | string; h?: number; tone?: "auto" | "dark"; className?: string }) {
  return <span aria-hidden className={`block animate-pulse rounded-full ${tone === "dark" ? "bg-white/12" : "bg-surface-3"} ${className}`} style={{ width: w, height: h }} />;
}
