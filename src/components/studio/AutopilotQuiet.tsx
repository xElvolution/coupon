"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { fmtDate } from "@/lib/dividends";
import type { Session } from "@/lib/hours";
import type { MixLeg } from "@/lib/studio/math";
import { pressSpring, usd, pct } from "./ui";
import { Coin, RollNum, blendYield, haptic, monthBuckets, nextPayout } from "./quiet/kit";
import { HeroCard } from "@/components/ui/HeroCard";
import { Donut, RING_COLORS } from "@/components/ui/Donut";

type Mix = { legs: MixLeg[]; couponCost: number; notional: number; monthly: number; worstCase: number };

/** Hero: no container. A label, the rolling figure (tap to edit), one sentence. */
export function QuietHero({ monthly, typed, onTyped, mix }: { monthly: number; typed: string; onTyped: (s: string) => void; mix: Mix | null }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);
  const ok = Number.isFinite(monthly) && monthly > 0;
  const legs = mix?.legs ?? [];
  const yld = legs.length ? blendYield(legs) : 0;
  const ring = legs.filter((l) => l.monthly > 0).slice(0, RING_COLORS.length);
  const ringTotal = ring.reduce((x, l) => x + l.monthly, 0);
  return (
    <HeroCard>
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <div className="text-[14px] text-white/60">{t("Monthly income")}</div>
          <div className="mt-3 flex items-baseline gap-1.5">
            {editing || !ok ? (
              <label className="flex items-baseline">
                <span className="display tab-num text-[48px] leading-none text-white">$</span>
                <input
                  ref={ref}
                  value={typed}
                  onChange={(e) => onTyped(e.target.value.replace(/[^0-9.]/g, ""))}
                  onFocus={() => setEditing(true)}
                  onBlur={() => setEditing(false)}
                  inputMode="decimal"
                  placeholder="0"
                  aria-label={t("Monthly income")}
                  className="display tab-num w-[3.6ch] bg-transparent text-[48px] leading-none text-white outline-none placeholder:text-white/30"
                />
              </label>
            ) : (
              <button type="button" onClick={() => setEditing(true)} aria-label={t("Edit monthly income")} className="min-h-11 text-left">
                <RollNum value={monthly} className="display tab-num text-[48px] leading-none text-white" />
              </button>
            )}
            <span className="text-[17px] font-medium text-white/50">/{t("mo")}</span>
          </div>
          <div className="mt-2.5 text-[14px] leading-snug text-white/55">
            {mix && legs.length > 0
              ? <>{usd(mix.couponCost, 0)} {t("in coupons")}</>
              : t("Tap the number to set a target")}
          </div>
        </div>
        {ring.length > 0 && (
          <div className="relative h-[108px] w-[108px] shrink-0">
            <Donut size={108} stroke={11} total={ringTotal} segments={ring.map((l, i) => ({ value: l.monthly, color: RING_COLORS[i] }))} delay={0.3} />
            <div className="absolute inset-0 grid place-items-center text-center">
              <div>
                <div className="fig text-[19px] font-semibold leading-none text-white">{pct(yld, 2)}</div>
                <div className="mt-1 text-[11px] text-white/50">{t("yield")}</div>
              </div>
            </div>
          </div>
        )}
      </div>
      {ring.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-x-3.5 gap-y-1.5">
          {ring.map((l, i) => (
            <div key={l.x} className="flex items-center gap-1.5 text-[13px] text-white/60">
              <span className="h-2 w-2 rounded-full" style={{ background: RING_COLORS[i] }} />
              {l.under}
              <span className="fig text-white">{usd(l.monthly, 0)}</span>
            </div>
          ))}
        </div>
      )}
    </HeroCard>
  );
}

/** Signature visual: cumulative income across the next 12 months, one lime stroke. */
export function IncomeLine12({ legs, session }: { legs: MixLeg[]; session: { session: Session; label: string } }) {
  const { t, lang } = useI18n();
  const reduced = useReducedMotion();
  const months = useMemo(() => monthBuckets(legs), [legs]);
  const locale = lang === "zh" ? "zh-Hans" : lang;
  const W = 358, H = 132, padT = 22, padB = 8;
  const cum: number[] = [0];
  for (const m of months) cum.push(cum[cum.length - 1] + m.total);
  const max = Math.max(1e-9, cum[cum.length - 1]);
  const x = (i: number) => (i / (cum.length - 1)) * W;
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  // Step line: income lands on payout months.
  let d = `M ${x(0)} ${y(0)}`;
  for (let i = 1; i < cum.length; i++) d += ` L ${x(i)} ${y(cum[i - 1])} L ${x(i)} ${y(cum[i])}`;
  const end = cum[cum.length - 1];
  const label = (i: number) => (months[i] ? new Date(months[i].year, months[i].month, 1).toLocaleDateString(locale, { month: "short" }) : "");
  return (
    <div className="-mx-3 sm:mx-0">
      <div className="flex items-baseline justify-between px-3 sm:px-0">
        <div className="text-[13px] text-dim">{t("Next 12 months")}</div>
        <div className="fig text-[13px] font-medium text-ink">{usd(end, 0)}</div>
      </div>
      <div className="relative mt-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-[132px] w-full" preserveAspectRatio="none" aria-label={t("Income over the next 12 months")}>
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--color-line-2)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <motion.path
          d={d}
          fill="none"
          stroke="var(--color-lime)"
          strokeWidth="1.75"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          initial={reduced ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        />
      </svg>
      <span className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-lime" style={{ left: "calc(100% - 4px)", top: `${(y(end) / H) * 100}%` }} aria-hidden />
      </div>
      <div className="flex justify-between px-3 text-[11px] text-dim sm:px-0">
        <span>{label(0)}</span>
        <span>{label(4)}</span>
        <span>{label(8)}</span>
        <span>{label(11)}</span>
      </div>
      {session.session !== "open" && (
        <div className="mt-3 flex items-center gap-1.5 px-3 text-[12px] text-dim sm:px-0">
          <span className="h-1.5 w-1.5 rounded-full bg-dim" />
          {t(session.label)}
        </div>
      )}
    </div>
  );
}

export function QuietPresets({ value, presets, onPick }: { value: string; presets: number[]; onPick: (n: number) => void }) {
  return (
    <div className="flex gap-1">
      {presets.map((p) => {
        const on = value === String(p);
        return (
          <motion.button
            key={p}
            type="button"
            whileTap={{ scale: 0.95 }}
            transition={pressSpring}
            onClick={() => { haptic(10); onPick(p); }}
            aria-pressed={on}
            className="flex h-11 flex-1 items-center justify-center"
          >
            <span className={`fig flex h-9 items-center rounded-full px-4 text-[14px] font-medium transition-colors ${on ? "bg-ink text-bg" : "bg-surface-3 text-dim"}`}>${p}</span>
          </motion.button>
        );
      })}
    </div>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-[24px] bg-surface">{children}</div>;
}

function Fact({ k, v, sub }: { k: string; v: ReactNode; sub?: string }) {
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

export function QuietFacts({ mix, cap, onCap }: { mix: Mix; cap: string; onCap: (s: string) => void }) {
  const { t } = useI18n();
  const months = useMemo(() => monthBuckets(mix.legs), [mix.legs]);
  const year = months.reduce((s, m) => s + m.total, 0);
  const nxt = nextPayout(mix.legs);
  return (
    <Group>
      <Fact k={t("Coupon cost")} v={usd(mix.couponCost)} />
      <Fact k={t("Expected this year")} v={usd(year, 0)} />
      <Fact k={t("Next payout")} v={nxt ? `${nxt.under} · ${fmtDate(nxt.at)}` : t("No date yet")} />
      <Fact k={t("Max loss")} v={usd(mix.worstCase)} sub={t("If no dividend is paid")} />
      <label className="flex min-h-[52px] items-center justify-between gap-4 px-4">
        <span className="text-[14px] text-dim">{t("Spend cap")}</span>
        <span className="flex items-baseline gap-0.5">
          {cap && <span className="fig text-[14px] font-medium text-ink">$</span>}
          <input
            value={cap}
            onChange={(e) => onCap(e.target.value.replace(/[^0-9.]/g, ""))}
            inputMode="decimal"
            placeholder={t("No cap")}
            aria-label={t("Spend cap")}
            className="fig w-24 bg-transparent text-right text-[14px] font-medium text-ink outline-none placeholder:text-dim"
          />
        </span>
      </label>
    </Group>
  );
}

export function QuietMix({ legs, priceOf }: { legs: MixLeg[]; priceOf: (x: string) => number | null }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">{t("The mix")}</h2>
        <span className="text-[13px] text-dim">{legs.length} {t("stocks")}</span>
      </div>
      <div className="mt-3">
        <Group>
          {legs.map((l, i) => {
            const px = priceOf(l.x);
            return (
              <motion.div
                key={l.x}
                initial={reduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.25, delay: 0.03 * i }}
                className="flex items-center gap-3 border-b border-line px-4 py-3.5 last:border-0"
              >
                <Coin under={l.under} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold text-ink">{l.under}</div>
                  <div className="truncate text-[13px] text-dim">
                    {l.nextAt ? `${t("Pays")} ${fmtDate(l.nextAt)}` : l.name}{px != null ? ` · ${usd(px)}` : ""}
                  </div>
                </div>
                <div className="text-right">
                  <div className="fig text-[15px] font-medium text-ink">{usd(l.couponCost)}</div>
                  <div className="text-[13px] text-dim">{pct(l.weight, 0)} {t("of mix")}</div>
                </div>
              </motion.div>
            );
          })}
        </Group>
      </div>
    </div>
  );
}

export function QuietRisks({ mix, session }: { mix: Mix; session: { session: Session; label: string } }) {
  const { t } = useI18n();
  return (
    <div>
      <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">{t("Risks")}</h2>
      <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-dim">
        <p>{t("If no dividend is paid this term, every coupon expires at zero and you lose")} <span className="fig font-medium text-ink">{usd(mix.worstCase)}</span>.</p>
        <p>{t("Start mix spends the coupon cost in USDC from your vault and needs shares the vault can split.")}</p>
        {session.session !== "open" && <p>{t(session.label)}. {t("Quotes may be quiet until the next US open.")}</p>}
      </div>
    </div>
  );
}

export function QuietLoading() {
  const { t } = useI18n();
  return (
    <div className="space-y-8 pt-2" aria-label={t("Loading live yields")}>
      <div>
        <div className="h-4 w-28 animate-pulse rounded bg-surface-3" />
        <div className="mt-3 h-14 w-44 animate-pulse rounded-lg bg-surface-3" />
        <div className="mt-3 h-4 w-60 animate-pulse rounded bg-surface-2" />
      </div>
      <div className="h-[132px] animate-pulse rounded-[24px] bg-surface" />
      <div className="h-[220px] animate-pulse rounded-[24px] bg-surface" />
    </div>
  );
}

export function QuietError({ message }: { message: string }) {
  const { t } = useI18n();
  return (
    <div className="pt-2">
      <div className="text-[15px] text-dim">{t("Monthly income")}</div>
      <div className="display mt-2 text-[28px] leading-[0.95] text-ink">{t("Live yields are unavailable")}</div>
      <div className="mt-2 text-[15px] text-dim">{message}</div>
    </div>
  );
}
