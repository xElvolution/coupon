"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { Logo } from "@/components/perps/parts";
import { Spark } from "@/components/ui/kit";
import { useI18n } from "@/lib/i18n";
import { fmtDate } from "@/lib/dividends";
import { usSession, type Session } from "@/lib/hours";
import type { MixLeg } from "@/lib/studio/math";
import { pressSpring, usd, pct } from "./ui";

const MONTH_MS = 30.437 * 86_400_000;

export type MonthBucket = { at: number; year: number; month: number; total: number };

/** Place each leg's expected payouts in the next 12 calendar months from live next dates and cadence. Legs without a date contribute their modeled monthly amount. */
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
      while (t < endMs && guard++ < 48) {
        add(t, amount);
        t += cadenceMs;
      }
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
  const upcoming = legs
    .filter((l) => l.nextAt != null && l.nextAt > 0)
    .map((l) => ({ at: l.nextAt as number, under: l.under }))
    .sort((a, b) => a.at - b.at);
  return upcoming[0] ?? null;
}

export function haptic(ms = 12) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(ms);
  } catch {
    /* no haptic hardware */
  }
}

/** Signature rolling-digit counter. Each numeral spins to the new value on a spring. */
export function RollingDigits({ value, className = "" }: { value: number; className?: string }) {
  const reduced = useReducedMotion();
  const safe = Number.isFinite(value) ? value : 0;
  const text = Math.abs(safe).toLocaleString("en-US", {
    minimumFractionDigits: Math.abs(safe % 1) > 0.0005 ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return (
    <span className={`fig inline-flex items-baseline font-semibold leading-none tracking-tight ${className}`}>
      {safe < 0 && <span>-</span>}
      <span className="text-lime">$</span>
      {text.split("").map((ch, i) =>
        ch >= "0" && ch <= "9" ? (
          <span key={`${i}-${text.length}`} className="relative inline-block h-[1em] overflow-hidden align-baseline" style={{ width: "0.65em" }}>
            <motion.span
              className="absolute left-0 top-0 flex w-full flex-col"
              initial={false}
              animate={{ y: reduced ? `${-Number(ch)}em` : `${-Number(ch)}em` }}
              transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 280, damping: 28, delay: i * 0.028 }}
            >
              {Array.from({ length: 10 }, (_, d) => (
                <span key={d} className="flex h-[1em] items-center justify-center">
                  {d}
                </span>
              ))}
            </motion.span>
          </span>
        ) : (
          <span key={`${i}-${ch}`} className="px-[0.04em]">
            {ch}
          </span>
        ),
      )}
    </span>
  );
}

function IncomeLine({
  value,
  typed,
  onTyped,
  onCommit,
  label,
}: {
  value: number;
  typed: string;
  onTyped: (s: string) => void;
  onCommit: () => void;
  label: string;
}) {
  const { t } = useI18n();
  const [focused, setFocused] = useState(false);
  const ok = Number.isFinite(value) && value > 0;
  return (
    <div className="flex flex-nowrap items-baseline justify-center gap-x-1.5">
      {focused || !ok ? (
        <label className="flex items-baseline gap-0.5">
          <span className="fig text-[22px] font-semibold text-lime">$</span>
          <input
            value={typed}
            onChange={(e) => onTyped(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => { setFocused(false); onCommit(); }}
            inputMode="decimal"
            aria-label={label}
            autoFocus={focused}
            className="fig w-[4.6ch] bg-transparent text-[34px] font-semibold leading-none tracking-tight text-ink outline-none sm:text-[38px]"
          />
        </label>
      ) : (
        <button
          type="button"
          onClick={() => setFocused(true)}
          aria-label={label}
          className="fig text-[34px] font-semibold leading-none tracking-tight text-ink sm:text-[38px]"
        >
          <RollingDigits value={value} />
        </button>
      )}
      <span className="shrink-0 text-[15px] font-semibold text-ink/70">{t("a month")}</span>
    </div>
  );
}

function IncomeRing({ months, children }: { months: MonthBucket[]; children: ReactNode }) {
  const reduced = useReducedMotion();
  const max = Math.max(1, ...months.map((m) => m.total));
  const now = new Date();
  const size = 200;
  const c = size / 2;
  const r = 86;
  const segs = 12;
  const gap = 0.12;
  const sweep = (Math.PI * 2) / segs;
  return (
    <div className="relative mx-auto grid h-[200px] w-[200px] place-items-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0">
        <defs>
          <filter id="ap-ring-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="3.2" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {months.map((m, i) => {
          const start = -Math.PI / 2 + i * sweep + gap / 2;
          const end = start + sweep - gap;
          const x1 = c + r * Math.cos(start);
          const y1 = c + r * Math.sin(start);
          const x2 = c + r * Math.cos(end);
          const y2 = c + r * Math.sin(end);
          const strength = m.total > 0 ? 0.35 + 0.65 * (m.total / max) : 0.16;
          const isNow = m.month === now.getMonth() && m.year === now.getFullYear();
          return (
            <motion.path
              key={`${m.year}-${m.month}`}
              d={`M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`}
              fill="none"
              stroke="var(--color-lime)"
              strokeWidth={isNow ? 7 : 5}
              strokeLinecap="round"
              filter="url(#ap-ring-glow)"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: strength }}
              transition={reduced ? { duration: 0 } : { delay: 0.05 * i, duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            />
          );
        })}
      </svg>
      <div className="relative z-10 px-8 text-center">{children}</div>
    </div>
  );
}

function MonthBars({ months }: { months: MonthBucket[] }) {
  const reduced = useReducedMotion();
  const max = Math.max(1, ...months.map((m) => m.total));
  const { lang } = useI18n();
  const locale = lang === "zh" ? "zh-Hans" : lang;
  return (
    <div className="mt-2 flex h-14 items-end gap-[3px]">
      {months.map((m, i) => {
        const label = new Date(m.year, m.month, 1).toLocaleDateString(locale, { month: "narrow" });
        const h = m.total > 0 ? Math.max(8, (m.total / max) * 100) : 3;
        return (
          <div key={`${m.year}-${m.month}`} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex h-11 w-full items-end justify-center">
              <motion.div
                className="w-full max-w-[18px] rounded-t-[3px] bg-lime"
                style={{ boxShadow: m.total > 0 ? "0 0 10px rgba(200,245,96,0.45)" : "none", originY: 1 }}
                initial={{ height: 0 }}
                animate={{ height: `${h}%` }}
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 22, delay: 0.05 * i }}
              />
            </div>
            <div className={`text-[9px] font-semibold uppercase ${m.total > 0 ? "text-dim" : "text-faint"}`}>{label}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Lime income-pulse payout timeline: upcoming coupon dates from the live mix, with a pulse on the next one. */
export function PulseTimeline({ legs }: { legs: MixLeg[] }) {
  const { t } = useI18n();
  const events = useMemo(() => {
    return legs
      .filter((l) => l.nextAt != null)
      .map((l) => ({ under: l.under, at: l.nextAt as number, monthly: l.monthly }))
      .sort((a, b) => a.at - b.at)
      .slice(0, 6);
  }, [legs]);
  if (!events.length) return null;
  return (
    <div className="mt-4">
      <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-dim">{t("Next payouts")}</div>
      <div className="relative mt-2">
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {events.map((e, i) => (
            <div key={`${e.under}-${e.at}`} className="flex shrink-0 items-center gap-2 rounded-full bg-white/[0.06] px-2.5 py-1.5">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${i === 0 ? "ap-pulse bg-lime" : "bg-lime/50"}`} />
              <span className="text-[11px] font-semibold text-ink">{e.under}</span>
              <span className="text-[11px] text-dim">{fmtDate(e.at)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AutopilotHero({
  monthly,
  typed,
  onTyped,
  mix,
  session,
}: {
  monthly: number;
  typed: string;
  onTyped: (s: string) => void;
  mix: { legs: MixLeg[]; couponCost: number; notional: number; monthly: number; worstCase: number } | null;
  session: { session: Session; label: string };
}) {
  const { t } = useI18n();
  const legs = mix?.legs ?? [];
  const months = useMemo(() => (legs.length ? monthBuckets(legs) : []), [legs]);
  const year = months.reduce((s, m) => s + m.total, 0);
  const yld = legs.length ? blendYield(legs) : 0;
  const nxt = nextPayout(legs);
  const payers = legs.map((l) => l.under);
  return (
    <div className="relative">
      <div className="pointer-events-none absolute -inset-x-8 -top-10 h-[22rem]" aria-hidden>
        <div className="absolute left-1/2 top-6 h-52 w-52 -translate-x-1/2 rounded-full bg-lime/20 blur-3xl" />
        <div className="absolute right-0 top-28 h-36 w-36 rounded-full bg-[#9ed62a]/15 blur-3xl" />
        <div className="absolute left-2 top-24 h-24 w-24 rounded-full bg-lime/10 blur-3xl" />
      </div>
      <div className="relative">
        <div className="ap-hero-slab absolute inset-x-1 top-2 -bottom-1.5 rounded-[28px]" aria-hidden />
        <div className="ap-hero relative overflow-hidden rounded-[28px] px-4 pb-4 pt-3">
        <div className="ap-carpet pointer-events-none absolute inset-0" />
        <div className="ap-grain pointer-events-none absolute inset-0" />
        <div className="ap-sheen pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(200,245,96,0.28),transparent_62%)]" />
        <div className="relative">
          <IncomeRing months={months.length ? months : Array.from({ length: 12 }, (_, i) => ({ at: 0, year: 0, month: i, total: 0 }))}>
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink/55">{t("Monthly income")}</div>
            <div className="mt-1">
              <IncomeLine
                value={monthly}
                typed={typed}
                onTyped={onTyped}
                onCommit={() => {}}
                label={t("Monthly income")}
              />
            </div>
          </IncomeRing>
          {mix && legs.length > 0 && (
            <>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <Proof k={t("Blend yield")} v={pct(yld, 2)} />
                <Proof k={t("This year")} v={usd(year, 0)} lime />
                <Proof k={t("Expected")} v={`${usd(mix.monthly)} / ${t("mo")}`} lime />
                <Proof k={t("At risk")} v={usd(mix.worstCase, 0)} />
                <Proof k={t("Pays")} v={payers.length > 3 ? `${payers.slice(0, 3).join(", ")} +${payers.length - 3}` : payers.join(", ")} />
                <Proof k={t("Next payout")} v={nxt ? `${nxt.under} ${fmtDate(nxt.at)}` : t("No date yet")} />
              </div>
              <MonthBars months={months} />
              {session.session !== "open" && (
                <div className="mt-3 rounded-full bg-black/25 px-3 py-1.5 text-center text-[11px] font-semibold text-ink/80">
                  {t(session.label)}
                </div>
              )}
            </>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}

function Proof({ k, v, lime = false }: { k: string; v: ReactNode; lime?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl bg-black/25 px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink/55">{k}</div>
      <div className={`mt-0.5 truncate text-[13px] font-semibold ${lime ? "text-lime" : "text-ink"}`}>{v}</div>
    </div>
  );
}

export function PresetChips({ value, presets, onPick }: { value: string; presets: number[]; onPick: (n: number) => void }) {
  return (
    <div className="flex gap-1.5">
      {presets.map((p) => {
        const on = value === String(p);
        return (
          <motion.button
            type="button"
            key={p}
            whileTap={{ scale: 0.95 }}
            transition={pressSpring}
            onClick={() => { haptic(14); onPick(p); }}
            className={`flex h-11 min-w-0 flex-1 items-center justify-center rounded-full text-[13px] font-semibold ${on ? "bg-lime text-bg shadow-[0_8px_20px_-8px_rgba(200,245,96,0.85)]" : "border border-line text-ink"}`}
          >
            ${p}
          </motion.button>
        );
      })}
    </div>
  );
}

export function BudgetField({
  value,
  onChange,
  suggested,
}: {
  value: string;
  onChange: (s: string) => void;
  suggested: number | null;
}) {
  const { t } = useI18n();
  const hint = suggested != null && suggested > 0 ? suggested.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "optional";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-dim">{t("USDC budget")}</div>
        <div className="text-[11px] text-dim">{t("optional")}</div>
      </div>
      <label className="mt-2 flex items-baseline gap-1.5 border-b border-line pb-2 transition-colors focus-within:border-lime">
        <span className="fig text-[18px] text-dim">$</span>
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode="decimal"
          aria-label={t("USDC budget")}
          placeholder={hint}
          className="fig w-full bg-transparent text-[22px] font-semibold leading-none tracking-tight text-ink outline-none placeholder:text-dim"
        />
      </label>
      {suggested != null && suggested > 0 && !value && (
        <div className="mt-1.5 text-[11px] text-dim">{t("Suggested")} {usd(suggested, 0)} {t("to fund this mix")}</div>
      )}
    </div>
  );
}

export function AllocationBar({ legs }: { legs: MixLeg[] }) {
  const reduced = useReducedMotion();
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-3 ring-1 ring-white/10">
        {legs.map((l, i) => (
          <motion.div
            key={l.x}
            className="h-full bg-lime"
            title={`${l.under} ${pct(l.weight, 0)}`}
            initial={false}
            animate={{ width: `${Math.max(l.weight, 0) * 100}%`, opacity: Math.max(0.55, 1 - i * 0.1) }}
            transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 280, damping: 24 }}
          />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {legs.map((l, i) => (
          <div key={l.x} className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-lime" style={{ opacity: Math.max(0.55, 1 - i * 0.1) }} />
            <span>{l.under}</span>
            <span className="fig text-dim">{pct(l.weight, 0)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AutopilotLogo({ under, size = 48 }: { under: string; size?: number }) {
  if (under === "SPY" || under === "QQQ") {
    const hue = under === "SPY" ? "#1F5C45" : "#6B3FA0";
    return (
      <span
        className="grid shrink-0 place-items-center rounded-2xl font-bold tracking-tight text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
        style={{ width: size, height: size, background: hue, fontSize: Math.max(10, size * 0.28) }}
        aria-hidden
      >
        {under}
      </span>
    );
  }
  return <Logo symbol={under} size={size} />;
}

function WeightRing({ weight, size = 56 }: { weight: number; size?: number }) {
  const reduced = useReducedMotion();
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-line-2)" strokeWidth="4" />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--color-lime)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={c}
        initial={false}
        animate={{ strokeDashoffset: c * (1 - Math.max(0, Math.min(1, weight))) }}
        transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 280, damping: 24 }}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

function TiltCard({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const rxRaw = useMotionValue(0);
  const ryRaw = useMotionValue(0);
  const rx = useSpring(rxRaw, { stiffness: 260, damping: 20 });
  const ry = useSpring(ryRaw, { stiffness: 260, damping: 20 });
  return (
    <motion.div
      style={reduced ? undefined : { rotateX: rx, rotateY: ry, transformPerspective: 800 }}
      onPointerMove={(e) => {
        if (reduced || e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        ryRaw.set(((e.clientX - r.left) / r.width - 0.5) * 7);
        rxRaw.set((0.5 - (e.clientY - r.top) / r.height) * 7);
      }}
      onPointerLeave={() => { rxRaw.set(0); ryRaw.set(0); }}
      className="ap-leg relative overflow-hidden rounded-[22px] p-3.5"
    >
      {children}
    </motion.div>
  );
}

export function LegCard({
  leg,
  price,
  spark,
  index,
}: {
  leg: MixLeg;
  price: number | null;
  spark: number[] | undefined;
  index: number;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const hasSpark = spark && spark.length >= 2;
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 380, damping: 28, delay: 0.05 * index }}
    >
      <TiltCard>
        <div className="flex items-start gap-3">
          <AutopilotLogo under={leg.under} size={48} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[16px] font-semibold text-ink">{leg.under}</div>
                <div className="truncate text-[11px] text-dim">{leg.name}</div>
              </div>
              <div className="text-right">
                <div className="fig text-[16px] font-semibold text-ink">{usd(leg.couponCost)} {t("allocated")}</div>
                <div className="fig text-[11px] text-dim">{price != null ? `${usd(price)} ${t("share")}` : t("No print")}</div>
              </div>
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-3 ring-1 ring-white/10">
                <motion.div
                  className="h-full rounded-full bg-lime"
                  initial={false}
                  animate={{ width: `${Math.max(leg.weight, 0) * 100}%` }}
                  transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 280, damping: 24 }}
                  style={{ boxShadow: "0 0 8px rgba(200,245,96,0.55)" }}
                />
              </div>
              <span className="fig w-10 shrink-0 text-right text-[12px] font-semibold text-ink">{pct(leg.weight, 0)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold text-dim">
                {leg.nextAt ? `${t("Pays")} ${fmtDate(leg.nextAt)}` : t("No date yet")}
              </div>
              {hasSpark ? <Spark data={spark} w={84} h={28} /> : <WeightRing weight={leg.weight} size={28} />}
            </div>
          </div>
        </div>
      </TiltCard>
    </motion.div>
  );
}

export function RiskCard({
  mix,
  session,
}: {
  mix: { couponCost: number; worstCase: number; monthly: number };
  session: { session: Session; label: string };
}) {
  const { t } = useI18n();
  const closed = session.session === "closed";
  return (
    <div className="ap-risk rounded-[22px] px-4 py-4">
      <div className="text-[13px] font-semibold text-ink">{t("What could go wrong")}</div>
      <ul className="mt-2.5 space-y-2.5 text-[12.5px] leading-snug text-dim">
        <li>
          <span className="font-semibold text-ink">{t("Worst case")}. </span>
          {t("If no dividend is paid this term, every coupon expires at zero, so you lose")} {usd(mix.worstCase)}.
        </li>
        <li>
          <span className="font-semibold text-ink">{t("Collateral")}. </span>
          {t("The mix spends")} {usd(mix.couponCost)} {t("of USDC from your vault. You need that balance, plus shares the vault can split, before Start mix can run.")}
        </li>
        <li>
          <span className="font-semibold text-ink">{t(session.label)}. </span>
          {closed
            ? t("Coupon prices may be quiet until the next US cash open. The mix still uses the latest live yield and ask.")
            : session.session === "open"
              ? t("The US cash session is open. Prices can still move as the mix fills.")
              : t("The US cash session is in an extended hour. Prices can still move as the mix fills.")}
        </li>
      </ul>
    </div>
  );
}

export function AutopilotLoading() {
  const { t } = useI18n();
  return (
    <div className="relative">
      <div className="ap-hero-slab absolute inset-x-1 top-2 -bottom-1.5 rounded-[28px]" aria-hidden />
      <div className="ap-hero relative overflow-hidden rounded-[28px] px-4 py-10 text-center">
        <div className="ap-grain pointer-events-none absolute inset-0" />
        <div className="mx-auto h-36 w-36 animate-pulse rounded-full border-[5px] border-lime/30" />
        <div className="relative mt-4 text-[13px] font-semibold text-ink/70">{t("Loading live yields")}</div>
      </div>
    </div>
  );
}

export function AutopilotError({ message }: { message: string }) {
  const { t } = useI18n();
  return (
    <div className="ap-risk rounded-[22px] px-4 py-4">
      <div className="text-[13px] font-semibold text-ink">{t("Could not load live data")}</div>
      <div className="mt-1.5 text-[12.5px] leading-snug text-dim">{message || t("Markets did not respond. Try again in a moment.")}</div>
    </div>
  );
}

export function ScrollCue() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center gap-1 pt-1 text-dim" aria-hidden>
      <div className="text-[10px] font-semibold uppercase tracking-[0.14em]">{t("The mix")}</div>
      <motion.span
        animate={{ y: [0, 4, 0] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
        className="text-[13px] leading-none"
      >
        ▾
      </motion.span>
    </div>
  );
}

export function useClockSession(ms = 30_000) {
  const [s, setS] = useState(() => usSession());
  useEffect(() => {
    const id = setInterval(() => setS(usSession()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return s;
}

export { usSession };
