"use client";

import { useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Logo } from "@/components/perps/parts";
import { useI18n } from "@/lib/i18n";
import { dividendInfo, fmtDate } from "@/lib/dividends";
import type { MarketSnapshot } from "@/lib/types";
import type { Session } from "@/lib/hours";
import { RollingDigits, haptic } from "./AutopilotVisuals";
import { pressSpring, usd } from "./ui";

export type FloorPayout = { at: number; perShare: number };

/** Past dividends per xStock from the mainnet multiplier steps, newest last. */
export function floorPayouts(m: MarketSnapshot | undefined, max = 6): FloorPayout[] {
  if (!m) return [];
  return dividendInfo(m)
    .events.filter((e) => e.perShare != null && Number.isFinite(e.perShare) && (e.perShare as number) > 0)
    .map((e) => ({ at: e.at, perShare: e.perShare as number }))
    .slice(-max);
}

/** Next payout from the mainnet mint: a scheduled multiplier step, or an estimate from the stock's own cadence. */
export function floorNext(m: MarketSnapshot | undefined): { at: number; kind: "scheduled" | "estimated" } | null {
  if (!m) return null;
  const n = dividendInfo(m).next;
  return n ? { at: n.at, kind: n.kind } : null;
}

/** Exact USD with cents, also above $1,000 (reserves read from the chain). */
export function usdExact(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "-";
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function money(n: number) {
  return usd(n, n > 0 && n < 0.1 ? 4 : 2);
}

export function FloorLogo({ under, size = 44 }: { under: string; size?: number }) {
  if (under === "SPY" || under === "QQQ") {
    const hue = under === "SPY" ? "#1F5C45" : "#6B3FA0";
    return (
      <span
        className="grid shrink-0 place-items-center font-bold tracking-tight text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
        style={{ width: size, height: size, background: hue, fontSize: Math.max(8, size * 0.28), borderRadius: size >= 36 ? 16 : size * 0.32 }}
        aria-hidden
      >
        {under}
      </span>
    );
  }
  return <Logo symbol={under} size={size} />;
}

function FloorLine({ value, typed, onTyped, label }: { value: number; typed: string; onTyped: (s: string) => void; label: string }) {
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
            onBlur={() => setFocused(false)}
            inputMode="decimal"
            aria-label={label}
            placeholder="0.20"
            autoFocus={focused}
            className="fig w-[4.2ch] bg-transparent text-[40px] font-semibold leading-none tracking-tight text-ink outline-none placeholder:text-ink/40"
          />
        </label>
      ) : (
        <button type="button" onClick={() => setFocused(true)} aria-label={label} className="fig min-h-[44px] text-[40px] font-semibold leading-none tracking-tight text-ink">
          <RollingDigits value={value} />
        </button>
      )}
      <span className="shrink-0 text-[15px] font-semibold text-ink/70">{t("per share")}</span>
    </div>
  );
}

/** Signature chart: each past payout as a bar against the glowing floor line. Any gap below the line is what the vault adds. */
function FloorChart({ payouts, floor }: { payouts: FloorPayout[]; floor: number }) {
  const { t, lang } = useI18n();
  const reduced = useReducedMotion();
  const locale = lang === "zh" ? "zh-Hans" : lang;
  const f = Number.isFinite(floor) && floor > 0 ? floor : 0;
  const top = Math.max(f, ...payouts.map((p) => p.perShare), 0.01) * 1.22;
  const linePct = (f / top) * 100;
  const spring = reduced ? { duration: 0 } : { type: "spring" as const, stiffness: 260, damping: 26 };
  return (
    <div className="mt-3 rounded-2xl bg-black/25 px-3 pb-2 pt-3">
      <div className="flex items-center justify-between">
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink/60">{t("Past payouts")}</div>
        <div className="flex items-center gap-2.5 text-[10px] font-semibold text-ink/75">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-lime" />{t("Paid")}</span>
          <span className="flex items-center gap-1"><span className="h-0 w-3 border-t-2 border-dashed border-lime" />{t("Floor")}</span>
          {payouts.some((p) => p.perShare < f) && (
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] border border-lime/80" style={{ background: "repeating-linear-gradient(135deg, rgba(200,245,96,.7) 0 2px, transparent 2px 4px)" }} />{t("Vault adds")}</span>
          )}
        </div>
      </div>
      <div className="relative mt-2 h-[118px]">
        <motion.div className="absolute inset-x-0 bottom-0 rounded-b-md bg-lime/[0.09]" initial={false} animate={{ height: `${linePct}%` }} transition={spring} />
        <div className="absolute inset-0 flex items-end gap-2 px-1">
          {payouts.length === 0 && (
            <div className="grid h-full w-full place-items-center text-[12px] font-semibold text-ink/70">{t("No payouts yet")}</div>
          )}
          {payouts.map((p, i) => {
            const h = (p.perShare / top) * 100;
            const gap = f > p.perShare ? ((f - p.perShare) / top) * 100 : 0;
            return (
              <div key={p.at} className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                <div className="fig mb-1 text-[10px] font-semibold text-ink/85">{money(p.perShare)}</div>
                {gap > 0 && (
                  <motion.div
                    className="w-full max-w-[30px] rounded-t-[4px] border border-b-0 border-lime/80"
                    style={{ background: "repeating-linear-gradient(135deg, rgba(200,245,96,.55) 0 3px, transparent 3px 6px)" }}
                    initial={false}
                    animate={{ height: `${gap}%` }}
                    transition={spring}
                  />
                )}
                <motion.div
                  className={`w-full max-w-[30px] bg-lime ${gap > 0 ? "" : "rounded-t-[4px]"}`}
                  style={{ boxShadow: "0 0 12px rgba(200,245,96,0.45)", originY: 1 }}
                  initial={reduced ? false : { height: 0 }}
                  animate={{ height: `${h}%` }}
                  transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 24, delay: 0.06 * i }}
                />
              </div>
            );
          })}
        </div>
        <motion.div className="pointer-events-none absolute inset-x-0" initial={false} animate={{ bottom: `${linePct}%` }} transition={spring}>
          <div className="h-0 border-t-2 border-dashed border-lime" style={{ filter: "drop-shadow(0 0 4px rgba(200,245,96,.9))" }} />
        </motion.div>
      </div>
      <div className="mt-1 flex gap-2 px-1">
        {payouts.map((p) => (
          <div key={p.at} className="min-w-0 flex-1 text-center text-[10px] font-semibold text-ink/60">
            {new Date(p.at).toLocaleDateString(locale, { month: "short" })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Proof({ k, v, lime = false }: { k: string; v: ReactNode; lime?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl bg-black/25 px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink/60">{k}</div>
      <div className={`mt-0.5 truncate text-[13px] font-semibold ${lime ? "text-lime" : "text-ink"}`}>{v}</div>
    </div>
  );
}

export function FloorHero({
  under,
  name,
  floor,
  typed,
  onTyped,
  payouts,
  quote,
  shares,
  total,
  next,
  session,
}: {
  under: string;
  name: string;
  floor: number;
  typed: string;
  onTyped: (s: string) => void;
  payouts: FloorPayout[];
  quote: { fee: number; expected: number; samples: number } | null;
  shares: number;
  total: number | null;
  next: { at: number; kind: "scheduled" | "estimated" | null } | null;
  session: { session: Session; label: string };
}) {
  const { t } = useI18n();
  const f = Number.isFinite(floor) && floor > 0 ? floor : 0;
  const s = Number.isFinite(shares) && shares > 0 ? shares : 0;
  const below = payouts.filter((p) => p.perShare < f).length;
  return (
    <div className="relative">
      <div className="pointer-events-none absolute -inset-x-8 -top-10 h-[22rem]" aria-hidden>
        <div className="absolute left-1/2 top-6 h-52 w-52 -translate-x-1/2 rounded-full bg-lime/20 blur-3xl" />
        <div className="absolute right-0 top-28 h-36 w-36 rounded-full bg-[#9ed62a]/15 blur-3xl" />
        <div className="absolute left-2 top-24 h-24 w-24 rounded-full bg-lime/10 blur-3xl" />
      </div>
      <div className="relative">
        <div className="ap-hero-slab absolute inset-x-1 top-2 -bottom-1.5 rounded-[28px]" aria-hidden />
        <div className="ap-hero relative overflow-hidden rounded-[28px] px-4 pb-4 pt-4">
          <div className="ap-carpet pointer-events-none absolute inset-0" />
          <div className="ap-grain pointer-events-none absolute inset-0" />
          <div className="ap-sheen pointer-events-none absolute inset-0" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(200,245,96,0.28),transparent_62%)]" />
          <div className="relative">
            <div className="flex items-center justify-center gap-2">
              <FloorLogo under={under} size={26} />
              <span className="text-[13px] font-semibold text-ink">{under}</span>
              <span className="truncate text-[12px] text-ink/60">{name}</span>
            </div>
            <div className="mt-3 text-center text-[10px] font-semibold uppercase tracking-[0.08em] text-ink/60">{t("Payout floor")}</div>
            <div className="mt-1.5">
              <FloorLine value={f} typed={typed} onTyped={onTyped} label={t("Floor per share")} />
            </div>
            <FloorChart payouts={payouts} floor={f} />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Proof k={t("Min payout")} v={s > 0 && f > 0 ? usd(f * s) : "-"} lime />
              <Proof k={t("Total fee")} v={total != null ? money(total) : "-"} lime />
              <Proof k={t("Fee / share")} v={quote ? money(quote.fee) : "-"} />
              <Proof k={t("Avg payout")} v={quote ? money(quote.expected) : "-"} />
              <Proof k={t("Below floor")} v={payouts.length ? `${below} ${t("of")} ${payouts.length}` : t("No history")} />
              <Proof k={t("Next payout")} v={next ? `${fmtDate(next.at)}${next.kind === "estimated" ? ` ${t("est.")}` : ""}` : t("No date yet")} />
            </div>
            {session.session !== "open" && (
              <div className="mt-3 rounded-full bg-black/25 px-3 py-1.5 text-center text-[11px] font-semibold text-ink/80">{t(session.label)}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function StockChips({ value, items, onPick }: { value: string; items: { id: string; under: string }[]; onPick: (id: string) => void }) {
  return (
    <div className="relative -mx-3 sm:mx-0">
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 pb-1 sm:px-0">
        {items.map((it) => {
          const on = it.id === value;
          return (
            <motion.button
              type="button"
              key={it.id}
              whileTap={{ scale: 0.95 }}
              transition={pressSpring}
              onClick={() => { haptic(14); onPick(it.id); }}
              className={`flex h-11 shrink-0 items-center gap-2 rounded-full pl-1.5 pr-3.5 text-[13px] font-semibold ${on ? "bg-lime text-bg shadow-[0_8px_20px_-8px_rgba(200,245,96,0.85)]" : "border border-line text-ink"}`}
            >
              <FloorLogo under={it.under} size={30} />
              {it.under}
            </motion.button>
          );
        })}
      </div>
      <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-bg to-transparent sm:hidden" />
    </div>
  );
}

export function FloorPresets({ value, presets, onPick }: { value: string; presets: number[]; onPick: (n: number) => void }) {
  const cur = Number(value);
  return (
    <div className="flex gap-1.5">
      {presets.map((p) => {
        const on = Number.isFinite(cur) && Math.abs(cur - p) < 1e-9;
        return (
          <motion.button
            type="button"
            key={p}
            whileTap={{ scale: 0.95 }}
            transition={pressSpring}
            onClick={() => { haptic(14); onPick(p); }}
            className={`flex h-11 min-w-0 flex-1 items-center justify-center rounded-full text-[13px] font-semibold ${on ? "bg-lime text-bg shadow-[0_8px_20px_-8px_rgba(200,245,96,0.85)]" : "border border-line text-ink"}`}
          >
            ${p.toFixed(2)}
          </motion.button>
        );
      })}
    </div>
  );
}

export function SharesField({ value, onChange, x }: { value: string; onChange: (s: string) => void; x: string }) {
  const { t } = useI18n();
  const n = Number(value);
  const step = (d: number) => {
    haptic(10);
    const base = Number.isFinite(n) ? n : 0;
    const nextN = Math.max(1, Math.round((base + d) * 1e6) / 1e6);
    onChange(String(nextN));
  };
  const btn = "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line text-[20px] font-semibold text-ink";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-dim">{t("Shares to cover")}</div>
        <div className="text-[11px] font-semibold text-dim">{x}</div>
      </div>
      <div className="mt-2 flex items-center gap-2 border-b border-line pb-2 transition-colors focus-within:border-lime">
        <motion.button type="button" whileTap={{ scale: 0.92 }} transition={pressSpring} onClick={() => step(-1)} aria-label={t("Fewer shares")} className={btn}>−</motion.button>
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode="decimal"
          aria-label={t("Shares to cover")}
          placeholder="1"
          className="fig h-11 min-w-0 flex-1 bg-transparent text-center text-[22px] font-semibold leading-none tracking-tight text-ink outline-none placeholder:text-dim"
        />
        <motion.button type="button" whileTap={{ scale: 0.92 }} transition={pressSpring} onClick={() => step(1)} aria-label={t("More shares")} className={btn}>+</motion.button>
      </div>
    </div>
  );
}

function Card({ children, index }: { children: ReactNode; index: number }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 380, damping: 28, delay: 0.05 * index }}
      className="ap-leg relative overflow-hidden rounded-[22px] p-3.5"
    >
      {children}
    </motion.div>
  );
}

function FloorBar({ value, floor, top }: { value: number; floor: number; top: number }) {
  const reduced = useReducedMotion();
  const w = Math.min(1, value / top) * 100;
  const tick = Math.min(1, floor / top) * 100;
  return (
    <div className="relative h-2 overflow-visible rounded-full bg-surface-3 ring-1 ring-white/10">
      <motion.div
        className="h-full rounded-full bg-lime"
        initial={false}
        animate={{ width: `${w}%` }}
        transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 280, damping: 24 }}
        style={{ boxShadow: "0 0 8px rgba(200,245,96,0.55)" }}
      />
      {floor > 0 && (
        <motion.span
          className="absolute -top-1 h-4 w-[3px] -translate-x-1/2 rounded-full bg-ink"
          initial={false}
          animate={{ left: `${tick}%` }}
          transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 280, damping: 24 }}
        />
      )}
    </div>
  );
}

export function PayoutCard({ under, payout, floor, shares, top, index }: { under: string; payout: FloorPayout; floor: number; shares: number; top: number; index: number }) {
  const { t } = useI18n();
  const gap = Math.max(0, floor - payout.perShare);
  const s = Number.isFinite(shares) && shares > 0 ? shares : 0;
  return (
    <Card index={index}>
      <div className="flex items-start gap-3">
        <FloorLogo under={under} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[16px] font-semibold text-ink">{under}</div>
              <div className="truncate text-[11px] text-dim">{fmtDate(payout.at, true)}</div>
            </div>
            <div className="text-right">
              <div className="fig text-[16px] font-semibold text-ink">{money(payout.perShare)} {t("paid")}</div>
              <div className="fig text-[11px] text-dim">{t("per share")}</div>
            </div>
          </div>
          <div className="mt-3"><FloorBar value={payout.perShare} floor={floor} top={top} /></div>
          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] font-semibold">
            <span className="flex items-center gap-1.5 text-dim"><span className="h-3 w-[3px] rounded-full bg-ink" aria-hidden />{t("Floor")} {floor > 0 ? money(floor) : "-"}</span>
            {gap > 0
              ? <span className="text-lime">{t("Vault adds")} {money(gap * (s || 1))}</span>
              : <span className="text-ink/80">{t("Above floor")}</span>}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function VaultCard({ reserves, address, href, maxPayout, index }: { reserves: number | null | undefined; address: string | null | undefined; href: string | null | undefined; maxPayout: number; index: number }) {
  const { t } = useI18n();
  const r = reserves ?? 0;
  const ok = r > 0 && maxPayout > 0 && r >= maxPayout;
  return (
    <Card index={index}>
      <div className="flex items-start gap-3">
        <Logo symbol="USDC" size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[16px] font-semibold text-ink">{t("Floor vault")}</div>
              {address ? (
                <a href={href ?? "#"} target="_blank" rel="noreferrer" className="fig -my-3 inline-flex min-h-[44px] items-center text-[11px] text-dim underline decoration-white/20 underline-offset-2">
                  {address.slice(0, 4)}…{address.slice(-4)}
                </a>
              ) : (
                <div className="text-[11px] text-dim">{t("USDC reserves")}</div>
              )}
            </div>
            <div className="text-right">
              <div className="fig text-[16px] font-semibold text-ink">{reserves != null ? usdExact(reserves) : "-"}</div>
              <div className="fig text-[11px] text-dim">{t("USDC reserves")}</div>
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] font-semibold">
            <span className="text-dim">{t("Max payout")} {maxPayout > 0 ? usd(maxPayout) : "-"}</span>
            {r > 0 ? <span className={ok ? "text-ink/80" : "text-[#ff8a7a]"}>{ok ? t("Fully covered") : t("Not enough reserves")}</span> : <span className="text-dim">{t("No reserves")}</span>}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function FloorRisk({ total, reserves, estimated, session }: { total: number | null; reserves: number | null | undefined; estimated: boolean; session: { session: Session; label: string } }) {
  const { t } = useI18n();
  const closed = session.session === "closed";
  return (
    <div className="ap-risk rounded-[22px] px-4 py-4">
      <div className="text-[13px] font-semibold text-ink">{t("What could go wrong")}</div>
      <ul className="mt-2.5 space-y-2.5 text-[12.5px] leading-snug text-dim">
        <li>
          <span className="font-semibold text-ink">{t("Fee is spent")}. </span>
          {t("You pay")} {total != null ? money(total) : t("the fee")} {t("up front. If every payout stays above the floor, it is not returned.")}
        </li>
        <li>
          <span className="font-semibold text-ink">{t("Vault limit")}. </span>
          {t("Top ups come from")} {reserves != null ? usdExact(reserves) : t("the vault")} {t("of USDC. The vault can only pay what it holds.")}
        </li>
        {estimated && (
          <li>
            <span className="font-semibold text-ink">{t("Estimated date")}. </span>
            {t("The next payout date is projected from past dates and can move.")}
          </li>
        )}
        <li>
          <span className="font-semibold text-ink">{t(session.label)}. </span>
          {closed
            ? t("Prices may be quiet until the next US cash open. The fee uses past payouts, so it does not change.")
            : session.session === "open"
              ? t("The US cash session is open. Payout values move with the share price.")
              : t("The US cash session is in an extended hour. Payout values move with the share price.")}
        </li>
      </ul>
    </div>
  );
}

export function FloorLoading() {
  const { t } = useI18n();
  return (
    <div className="relative">
      <div className="ap-hero-slab absolute inset-x-1 top-2 -bottom-1.5 rounded-[28px]" aria-hidden />
      <div className="ap-hero relative overflow-hidden rounded-[28px] px-4 py-8">
        <div className="ap-grain pointer-events-none absolute inset-0" />
        <div className="relative mx-auto h-9 w-36 animate-pulse rounded-xl bg-lime/15" />
        <div className="relative mt-5 flex h-[110px] items-end gap-2 rounded-2xl bg-black/25 px-4 pb-3">
          {[46, 70, 58, 82, 64, 76].map((h, i) => (
            <div key={i} className="flex-1 animate-pulse rounded-t-[4px] bg-lime/20" style={{ height: `${h}%`, animationDelay: `${i * 90}ms` }} />
          ))}
        </div>
        <div className="relative mt-4 text-center text-[13px] font-semibold text-ink/70">{t("Loading payouts")}</div>
      </div>
    </div>
  );
}

export function FloorNote({ title, message }: { title: string; message: string }) {
  return (
    <div className="ap-risk rounded-[22px] px-4 py-4">
      <div className="text-[13px] font-semibold text-ink">{title}</div>
      <div className="mt-1.5 text-[12.5px] leading-snug text-dim">{message}</div>
    </div>
  );
}

export function SectionCue({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-1 pt-1 text-dim" aria-hidden>
      <div className="text-[10px] font-semibold uppercase tracking-[0.14em]">{label}</div>
      <motion.span animate={{ y: [0, 4, 0] }} transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }} className="text-[13px] leading-none">
        ▾
      </motion.span>
    </div>
  );
}
