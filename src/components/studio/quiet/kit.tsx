"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { Logo } from "@/components/perps/parts";
import { useI18n } from "@/lib/i18n";
import { usSession, type Session } from "@/lib/hours";
import type { MixLeg } from "@/lib/studio/math";
import type { TxReceipt } from "@/components/useVault";
import { StudioHeader, pressSpring } from "../ui";
import { HeroCard } from "@/components/ui/HeroCard";
import { useProfileOf } from "@/lib/profile";
import { Avatar } from "@/components/profile/Avatar";

/* ---------- small utilities shared by every product page ---------- */

const MONTH_MS = 30.437 * 86_400_000;
export type MonthBucket = { at: number; year: number; month: number; total: number };

/** Place each leg's expected payouts in the next 12 calendar months from live next dates and cadence. */
export function monthBuckets(legs: MixLeg[], now = Date.now()): MonthBucket[] {
  const start = new Date(now);
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const startMs = start.getTime();
  const months: MonthBucket[] = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(start);
    d.setMonth(start.getMonth() + i);
    return { at: d.getTime(), year: d.getFullYear(), month: d.getMonth(), total: 0 };
  });
  const end = new Date(start);
  end.setMonth(start.getMonth() + 12);
  const endMs = end.getTime();
  const add = (at: number, amount: number) => {
    if (at < startMs || at >= endMs || !(amount > 0)) return;
    const d = new Date(at);
    const idx = (d.getFullYear() - start.getFullYear()) * 12 + (d.getMonth() - start.getMonth());
    if (idx >= 0 && idx < 12) months[idx].total += amount;
  };
  for (const leg of legs) {
    const days = leg.cadenceDays && leg.cadenceDays > 0 ? leg.cadenceDays : null;
    const cadenceMs = days ? days * 86_400_000 : MONTH_MS;
    const amount = leg.monthly * (cadenceMs / MONTH_MS);
    if (leg.nextAt && days) {
      let t = leg.nextAt;
      let guard = 0;
      while (t < startMs && guard++ < 48) t += cadenceMs;
      guard = 0;
      while (t < endMs && guard++ < 48) { add(t, amount); t += cadenceMs; }
    } else if (leg.nextAt && leg.nextAt >= startMs && leg.nextAt < endMs) {
      add(leg.nextAt, amount);
    } else {
      for (const m of months) m.total += leg.monthly;
    }
  }
  return months;
}

export function blendYield(legs: MixLeg[]): number {
  return legs.reduce((s, l) => s + l.weight * l.yield, 0);
}

export function nextPayout(legs: MixLeg[]): { at: number; under: string } | null {
  const up = legs.filter((l) => l.nextAt != null && l.nextAt > 0).map((l) => ({ at: l.nextAt as number, under: l.under })).sort((a, b) => a.at - b.at);
  return up[0] ?? null;
}

export function haptic(ms = 12) {
  try { if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(ms); } catch { /* none */ }
}

export function useClockSession(ms = 30_000) {
  const [s, setS] = useState(() => usSession());
  useEffect(() => { const id = setInterval(() => setS(usSession()), ms); return () => clearInterval(id); }, [ms]);
  return s;
}

/** Local preview of edge states: ?edge=loading|error|connected|empty on localhost only. */
export function useEdge() {
  const [edge, setEdge] = useState<"loading" | "error" | "connected" | "empty" | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hostname !== "127.0.0.1" && window.location.hostname !== "localhost") return;
    const q = new URLSearchParams(window.location.search).get("edge");
    if (q === "loading" || q === "error" || q === "connected" || q === "empty") setEdge(q);
  }, []);
  return edge;
}

export function receipt(action: TxReceipt["action"], symbol: string, title: string, sig: string, lines: [string, string][] = []): TxReceipt {
  return { action, symbol, title, lines, sig, at: Date.now() };
}

export function walletLabel(addr: string) {
  return `Wallet ${addr.slice(0, 4)}`;
}

export function money(n: number | null | undefined, d = 2) {
  if (n == null || !Number.isFinite(n)) return "-";
  const abs = Math.abs(n);
  const digits = abs >= 1000 ? 0 : abs > 0 && abs < 0.1 ? 4 : d;
  return `${n < 0 ? "-" : ""}$${abs.toLocaleString("en-US", { minimumFractionDigits: abs >= 1000 ? 0 : Math.min(digits, 2), maximumFractionDigits: digits })}`;
}

/* ---------- the signature: rolling digits ---------- */

export function RollNum({ value, prefix = "$", suffix = "", decimals, className = "" }: { value: number; prefix?: string; suffix?: string; decimals?: number; className?: string }) {
  const reduced = useReducedMotion();
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const dec = decimals ?? (abs >= 1000 ? 0 : Math.abs(safe % 1) > 0.0005 ? 2 : 0);
  const text = abs.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return (
    <span className={`fig inline-flex items-baseline leading-none ${className}`}>
      <span className="sr-only">{`${safe < 0 ? "-" : ""}${prefix}${text}${suffix}`}</span>
      <span aria-hidden className="inline-flex items-baseline">
      {safe < 0 && <span>-</span>}
      {prefix && <span>{prefix}</span>}
      {text.split("").map((ch, i) =>
        ch >= "0" && ch <= "9" ? (
          <span key={`${i}-${text.length}`} className="relative inline-block h-[1em] overflow-hidden" style={{ width: "0.6em" }}>
            <motion.span
              className="absolute left-0 top-0 flex w-full flex-col"
              initial={false}
              animate={{ y: `${-Number(ch)}em` }}
              transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 280, damping: 28, delay: i * 0.025 }}
            >
              {Array.from({ length: 10 }, (_, d) => <span key={d} className="flex h-[1em] items-center justify-center">{d}</span>)}
            </motion.span>
          </span>
        ) : (
          <span key={`${i}-${ch}`}>{ch}</span>
        ),
      )}
      {suffix && <span>{suffix}</span>}
      </span>
    </span>
  );
}

/* ---------- identity ---------- */

/** Fund and stock coins always use the real token logo (SPY and QQQ use their xStock icons). */
export function Coin({ under, size = 40 }: { under: string; size?: number }) {
  return <Logo symbol={under} size={size} />;
}

/** Wallet avatar: a deterministic gradient orb from the address (no text). */
function hash32(str: string) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function WalletAvatar({ addr, size = 40 }: { addr: string; size?: number }) {
  const mine = useProfileOf(addr);
  const h = hash32(addr || "?");
  // a wallet with a saved profile picture on this device shows it instead of the orb
  if (mine.avatar || mine.avatarSrc) {
    const src = mine.avatar?.startsWith("preset:") ? mine.avatar : mine.avatarSrc;
    return <Avatar src={src} size={size} />;
  }
  // hues stay in the blue to violet to magenta band so no avatar reads green
  const a = 200 + (h % 140), b = 200 + ((a - 200 + 30 + ((h >>> 9) % 80)) % 140), c3 = 200 + ((b - 200 + 20) % 140);
  const x = 20 + ((h >>> 3) % 60), y = 20 + ((h >>> 11) % 60);
  const id = `wa${h.toString(36)}`;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className="shrink-0 rounded-full" aria-hidden>
      <defs>
        <radialGradient id={id} cx={`${x}%`} cy={`${y}%`} r="85%">
          <stop offset="0" stopColor={`hsl(${a} 78% 66%)`} />
          <stop offset="0.55" stopColor={`hsl(${b} 62% 44%)`} />
          <stop offset="1" stopColor={`hsl(${c3} 55% 22%)`} />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="20" fill={`url(#${id})`} />
      <circle cx="20" cy="20" r="19.5" fill="none" stroke="rgba(255,255,255,0.14)" />
    </svg>
  );
}

/** One pill track, adjacent segments, a sliding thumb. */
export function QSeg<T extends string>({ value, items, onPick, id }: { value: T; items: { id: T; label: ReactNode }[]; onPick: (v: T) => void; id: string }) {
  return (
    <div role="tablist" className="q-seg relative mx-auto grid w-full max-w-[360px] rounded-full p-1" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button key={it.id} type="button" role="tab" aria-selected={on} onClick={() => { haptic(10); onPick(it.id); }} className="relative flex min-h-[44px] items-center justify-center rounded-full text-[14px] font-semibold">
            {on && <motion.span layoutId={`seg-${id}`} className="q-seg-thumb absolute inset-0 rounded-full" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
            <span className={`relative ${on ? "q-seg-on" : "q-seg-off"}`}>{it.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------- layout ---------- */

export function QPage({ title, info, children, cta, wide }: { title: string; info: ReactNode; children: ReactNode; cta?: ReactNode; wide?: boolean }) {
  return (
    <div className={`pb-28 md:mx-auto ${wide ? "md:max-w-[1120px]" : "md:max-w-[760px]"}`}>
      <StudioHeader title={title} info={info} />
      <div className="mt-4 space-y-8">{children}</div>
      {cta ? (
        <>
          <div className="q-cta-room" aria-hidden />
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 md:static md:inset-auto md:bottom-auto md:pointer-events-auto">
            <div className="pointer-events-none h-12 bg-gradient-to-t from-bg to-transparent md:hidden" />
            <div className="pointer-events-auto mx-auto max-w-[1440px] bg-bg px-3 pt-1 pb-[calc(7.75rem+env(safe-area-inset-bottom))] md:bg-transparent md:px-0 md:pt-2 md:pb-0">{cta}</div>
          </div>
        </>
      ) : (
        <div className="-mb-12 md:mb-0" aria-hidden />
      )}
    </div>
  );
}

export function QCta({ children, onClick, href, disabled, note }: { children: ReactNode; onClick?: () => void; href?: string; disabled?: boolean; note?: ReactNode }) {
  const cls = `flex h-[56px] w-full items-center justify-center rounded-full bg-lime text-[16px] font-semibold text-[#ffffff] ${disabled ? "pointer-events-none opacity-40" : ""}`;
  return (
    <>
      {note && <div className="mb-2 text-center text-[12px] text-dim">{note}</div>}
      {href && !disabled ? (
        <motion.div whileTap={{ scale: 0.97 }} transition={pressSpring}><Link href={href} className={cls}>{children}</Link></motion.div>
      ) : (
        <motion.button type="button" disabled={disabled} whileTap={disabled ? undefined : { scale: 0.97 }} transition={pressSpring} onClick={onClick} className={cls}>{children}</motion.button>
      )}
    </>
  );
}

/** Hero: the charcoal card with the animated net, a label, one big tabular figure and one line. */
export function QHero({ label, figure, unit, sentence, aside, children, dense = false }: { label: ReactNode; figure: ReactNode; unit?: ReactNode; sentence?: ReactNode; aside?: ReactNode; children?: ReactNode; dense?: boolean }) {
  return (
    <HeroCard pad={dense ? "px-5 py-3.5" : "p-5"}>
      <div className={dense ? "lg:flex lg:items-end lg:justify-between lg:gap-8" : ""}>
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 text-[14px] text-white/60">{label}</div>
            {aside}
          </div>
          <div className={`mt-2 flex flex-wrap items-baseline gap-x-2 ${dense ? "lg:mt-1.5" : "mt-3"}`}>
            <div className={`display tab-num leading-none text-white ${dense ? "text-[40px] lg:text-[42px]" : "text-[52px]"}`}>{figure}</div>
            {unit && <span className="text-[18px] font-medium text-white/50">{unit}</span>}
          </div>
        </div>
        {sentence && <div className={`text-[14px] leading-snug text-white/55 ${dense ? "mt-2 lg:mt-0 lg:max-w-[26rem] lg:pb-0.5 lg:text-right" : "mt-2.5"}`}>{sentence}</div>}
      </div>
      {children}
    </HeroCard>
  );
}

/** Tap-to-edit hero figure with the rolling digits. */
export function EditableFigure({ value, typed, onTyped, label, decimals }: { value: number; typed: string; onTyped: (s: string) => void; label: string; decimals?: number }) {
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);
  const ok = Number.isFinite(value) && value > 0;
  if (editing || !ok) {
    return (
      <label className="flex items-baseline">
        <span className="fig">$</span>
        <input
          ref={ref}
          value={typed}
          onChange={(e) => onTyped(e.target.value.replace(/[^0-9.]/g, ""))}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          inputMode="decimal"
          placeholder="0"
          aria-label={label}
          className="fig w-[4.2ch] bg-transparent leading-none tracking-[-0.04em] text-ink outline-none placeholder:text-faint"
        />
      </label>
    );
  }
  return (
    <button type="button" onClick={() => setEditing(true)} aria-label={label} className="min-h-11 text-left">
      <RollNum value={value} decimals={decimals} />
    </button>
  );
}

export function QSection({ title, aside, children }: { title?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {title && (
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
          {aside && <span className="text-[13px] text-dim">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

export function QGroup({ children }: { children: ReactNode }) {
  return <div className="q-group overflow-hidden rounded-[24px] bg-surface">{children}</div>;
}

export function QRow({ left, title, sub, value, valueSub, href, external, onClick, active }: {
  left?: ReactNode; title: ReactNode; sub?: ReactNode; value?: ReactNode; valueSub?: ReactNode; href?: string; external?: boolean; onClick?: () => void; active?: boolean;
}) {
  const body = (
    <>
      {left}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold text-ink">{title}</div>
        {sub && <div className="truncate text-[13px] text-dim">{sub}</div>}
      </div>
      {(value != null || valueSub != null) && (
        <div className="shrink-0 text-right">
          {value != null && <div className="fig text-[15px] font-medium text-ink">{value}</div>}
          {valueSub != null && <div className="text-[13px] text-dim">{valueSub}</div>}
        </div>
      )}
    </>
  );
  const cls = `q-row flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left ${active ? "bg-surface-2" : ""} ${href || onClick ? "transition-colors active:bg-surface-2" : ""}`;
  if (href && external) return <a href={href} target="_blank" rel="noreferrer" className={cls}>{body}</a>;
  if (href) return <Link href={href} className={cls}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} aria-pressed={active} className={cls}>{body}</button>;
  return <div className={cls}>{body}</div>;
}

export function QFact({ k, v, sub }: { k: ReactNode; v: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3.5 last:border-0">
      <div className="min-w-0">
        <div className="text-[14px] text-dim">{k}</div>
        {sub && <div className="mt-0.5 text-[12px] text-faint">{sub}</div>}
      </div>
      <div className="fig shrink-0 text-right text-[14px] font-medium text-ink">{v}</div>
    </div>
  );
}

/** Flat chips: inactive is plain dim text, active is a grey pill. 44px hit area. */
export function QChips<T extends string | number>({ value, items, onPick, scroll = false }: { value: T; items: { id: T; label: ReactNode; icon?: ReactNode }[]; onPick: (v: T) => void; scroll?: boolean }) {
  return (
    <div className={`row-c flex gap-1 ${scroll ? "no-scrollbar -mx-3 overflow-x-auto px-3" : ""}`}>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <motion.button
            key={String(it.id)}
            type="button"
            whileTap={{ scale: 0.95 }}
            transition={pressSpring}
            onClick={() => { haptic(10); onPick(it.id); }}
            aria-pressed={on}
            className={`flex h-11 items-center justify-center ${scroll ? "shrink-0" : "flex-1"}`}
          >
            <span className={`fig flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[14px] font-medium transition-colors ${on ? "bg-ink text-bg" : "bg-surface-3 text-dim"}`}>
              {it.icon}
              {it.label}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

export function QRisks({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <QSection title={t("Risks")}>
      <div className="space-y-2 text-[13px] leading-relaxed text-dim">{children}</div>
    </QSection>
  );
}

export function QLoading({ label }: { label: string }) {
  return (
    <div className="space-y-8 pt-2" aria-label={label}>
      <div>
        <div className="h-4 w-28 animate-pulse rounded bg-surface-3" />
        <div className="mt-3 h-14 w-44 animate-pulse rounded-lg bg-surface-3" />
        <div className="mt-3 h-4 w-60 animate-pulse rounded bg-surface-2" />
      </div>
      <div className="h-[132px] animate-pulse rounded-[28px] bg-surface-3" />
      <div className="h-[200px] animate-pulse rounded-[24px] bg-surface" />
    </div>
  );
}

export function QError({ label, title, message }: { label: string; title: string; message: string }) {
  return (
    <div className="pt-2">
      <div className="text-[15px] text-dim">{label}</div>
      <div className="display mt-2 text-[28px] leading-[0.95] text-ink">{title}</div>
      <div className="mt-2 text-[15px] text-dim">{message}</div>
    </div>
  );
}

export function QEmpty({ title, message }: { title: string; message: string }) {
  return (
    <div className="rounded-[24px] bg-surface px-4 py-6">
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      <div className="mt-1 text-[13px] text-dim">{message}</div>
    </div>
  );
}

/** Market session dot line, used under visuals when the US cash market is not open. */
export function SessionNote({ session }: { session: { session: Session; label: string } }) {
  const { t } = useI18n();
  if (session.session === "open") return null;
  return (
    <div className="mt-3 flex items-center gap-1.5 text-[12px] text-dim">
      <span className="h-1.5 w-1.5 rounded-full bg-dim" />
      {t(session.label)}
    </div>
  );
}

/** On a cold start the studio read can land before the market reads warm up. The stock list is never empty once warm, so an empty list means still loading. */
export function marketsWarming(data: { markets: unknown[] } | null | undefined) {
  return !!data && data.markets.length === 0;
}
