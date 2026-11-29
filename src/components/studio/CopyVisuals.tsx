"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Logo, Portal } from "@/components/perps/parts";
import { Spark } from "@/components/ui/kit";
import { useI18n } from "@/lib/i18n";
import { fmtDate } from "@/lib/dividends";
import type { Session } from "@/lib/hours";
import type { MixLeg } from "@/lib/studio/math";
import { solscanAddrUrl } from "@/lib/network";
import { pressSpring, usd, pct } from "./ui";
import { RollingDigits, haptic, monthBuckets, nextPayout, type MonthBucket } from "./AutopilotVisuals";

export type LeaderHolding = { x: string; under: string; coupons: number; shares: number; cpx: number; cost: number; monthly: number };

export type Leader = {
  wallet: string;
  alias: string;
  handle: string;
  rank: number;
  holdings: number;
  book: number;
  monthly: number;
  payout12: number;
  holds: LeaderHolding[];
  legs: MixLeg[];
  spark?: number[];
  change7d: number | null;
};

/* ---------- identity: deterministic alias and gradient avatar from the wallet ---------- */

const ADJ = ["Cobalt", "Amber", "Quiet", "Golden", "Lucid", "Silver", "Velvet", "Brisk", "Coral", "Steady", "Polar", "Crimson", "Jade", "Solar", "Misty", "Iron", "Bold", "Ivory", "Swift", "Lunar", "Emerald", "Rapid", "Noble", "Hazel", "Arctic", "Copper", "Indigo", "Saffron", "Onyx", "Cedar", "Prism", "Opal"];
const NOUN = ["Heron", "Falcon", "Otter", "Lynx", "Orca", "Fox", "Raven", "Bison", "Ibis", "Marten", "Puma", "Crane", "Kestrel", "Wolf", "Hare", "Osprey", "Panda", "Badger", "Stag", "Owl", "Gecko", "Moose", "Swan", "Tern", "Yak", "Koi", "Mako", "Robin", "Viper", "Bear", "Eagle", "Seal"];

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function aliasOf(wallet: string): { alias: string; handle: string } {
  const h = hash(wallet);
  const a = ADJ[h % ADJ.length];
  const n = NOUN[(h >>> 7) % NOUN.length];
  return { alias: `${a} ${n}`, handle: `@${a.toLowerCase()}${n.toLowerCase()}` };
}

export function LeaderAvatar({ wallet, alias, size = 44, ring = false }: { wallet: string; alias: string; size?: number; ring?: boolean }) {
  const h = hash(wallet);
  const h1 = h % 360;
  const h2 = (h1 + 50 + ((h >>> 9) % 90)) % 360;
  const h3 = (h1 + 180 + ((h >>> 17) % 60)) % 360;
  const initials = alias.split(" ").map((w) => w[0]).join("").slice(0, 2);
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full font-bold text-white ${ring ? "ring-2 ring-lime ring-offset-2 ring-offset-[#121c10]" : "ring-1 ring-white/15"}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(11, size * 0.34),
        background: `radial-gradient(circle at 28% 24%, hsl(${h1} 95% 72%) 0%, transparent 52%), radial-gradient(circle at 78% 82%, hsl(${h3} 90% 58%) 0%, transparent 58%), linear-gradient(140deg, hsl(${h2} 75% 48%), hsl(${h1} 65% 24%))`,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35), inset 0 -8px 16px rgba(0,0,0,0.25)",
        textShadow: "0 1px 2px rgba(0,0,0,0.45)",
      }}
      aria-hidden
    >
      <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(160deg,rgba(255,255,255,0.28),transparent_45%)]" />
      <span className="relative tracking-tight">{initials}</span>
    </span>
  );
}

/* ---------- holdings: one round coin per ticker, never stacked ---------- */

const FUND_HUE: Record<string, string> = { SPY: "#1F5C45", QQQ: "#6B3FA0" };

export function HoldingCoin({ under, size = 22 }: { under: string; size?: number }) {
  const hue = FUND_HUE[under];
  if (hue) {
    return (
      <span
        className="grid shrink-0 place-items-center rounded-full font-bold tracking-tight text-white ring-1 ring-white/15"
        style={{ width: size, height: size, background: hue, fontSize: Math.max(7, size * 0.3) }}
        aria-hidden
      >
        {under}
      </span>
    );
  }
  return <Logo symbol={under} size={size} />;
}

export function HoldingChips({ holds, max = 4 }: { holds: { under: string }[]; max?: number }) {
  const shown = holds.slice(0, max);
  const more = holds.length - shown.length;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((h) => (
        <span key={h.under} className="flex h-7 items-center gap-1.5 rounded-full bg-white/[0.06] py-1 pl-1 pr-2.5">
          <HoldingCoin under={h.under} size={20} />
          <span className="text-[11px] font-semibold text-ink">{h.under}</span>
        </span>
      ))}
      {more > 0 && <span className="flex h-7 items-center rounded-full bg-white/[0.06] px-2.5 text-[11px] font-semibold text-dim">+{more}</span>}
    </div>
  );
}

/* ---------- hero ---------- */

function Proof({ k, v, lime = false }: { k: string; v: ReactNode; lime?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl bg-black/25 px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink/60">{k}</div>
      <div className={`mt-0.5 truncate text-[13px] font-semibold ${lime ? "text-lime" : "text-ink"}`}>{v}</div>
    </div>
  );
}

function PayoutBars({ months }: { months: MonthBucket[] }) {
  const reduced = useReducedMotion();
  const max = Math.max(1e-9, ...months.map((m) => m.total));
  const { lang } = useI18n();
  const locale = lang === "zh" ? "zh-Hans" : lang;
  return (
    <div className="flex h-14 items-end gap-[3px]">
      {months.map((m, i) => {
        const label = new Date(m.year, m.month, 1).toLocaleDateString(locale, { month: "narrow" });
        const h = m.total > 0 ? Math.max(8, (m.total / max) * 100) : 3;
        return (
          <div key={`${m.year}-${m.month}`} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex h-11 w-full items-end justify-center">
              <motion.div
                className="w-full max-w-[18px] rounded-t-[3px] bg-lime"
                style={{ boxShadow: m.total > 0 ? "0 0 10px rgba(200,245,96,0.45)" : "none", originY: 1 }}
                initial={false}
                animate={{ height: `${h}%`, opacity: m.total > 0 ? 1 : 0.35 }}
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 22, delay: 0.03 * i }}
              />
            </div>
            <div className={`text-[9px] font-semibold uppercase ${m.total > 0 ? "text-ink/70" : "text-ink/40"}`}>{label}</div>
          </div>
        );
      })}
    </div>
  );
}

function HeroShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative">
      <div className="pointer-events-none absolute -inset-x-8 -top-10 h-[22rem]" aria-hidden>
        <div className="absolute left-1/2 top-6 h-52 w-52 -translate-x-1/2 rounded-full bg-lime/20 blur-3xl" />
        <div className="absolute right-0 top-28 h-36 w-36 rounded-full bg-[#9ed62a]/15 blur-3xl" />
      </div>
      <div className="relative">
        <div className="ap-hero-slab absolute inset-x-1 top-2 -bottom-1.5 rounded-[28px]" aria-hidden />
        <div className="ap-hero relative overflow-hidden rounded-[28px] px-4 pb-4 pt-4">
          <div className="ap-carpet pointer-events-none absolute inset-0" />
          <div className="ap-grain pointer-events-none absolute inset-0" />
          <div className="ap-sheen pointer-events-none absolute inset-0" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(200,245,96,0.28),transparent_62%)]" />
          <div className="relative">{children}</div>
        </div>
      </div>
    </div>
  );
}

export function CopyHero({ leader, total, session }: { leader: Leader; total: number; session: { session: Session; label: string } }) {
  const { t } = useI18n();
  const months = useMemo(() => monthBuckets(leader.legs), [leader.legs]);
  const nxt = nextPayout(leader.legs);
  const edge = leader.book > 0 ? leader.payout12 / leader.book - 1 : null;
  return (
    <HeroShell>
      <div className="flex items-center gap-3">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={leader.wallet} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} transition={pressSpring}>
            <LeaderAvatar wallet={leader.wallet} alias={leader.alias} size={52} />
          </motion.div>
        </AnimatePresence>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] font-semibold text-ink">{leader.alias}</div>
          <div className="truncate text-[12px] font-semibold text-ink/60">{leader.handle}</div>
        </div>
        <div className="shrink-0 rounded-full bg-lime px-2.5 py-1 text-[11px] font-bold text-bg shadow-[0_6px_16px_-6px_rgba(200,245,96,0.9)]">
          #{leader.rank} {t("of")} {total}
        </div>
        <a
          href={solscanAddrUrl(leader.wallet)}
          target="_blank"
          rel="noreferrer"
          aria-label={t("View wallet on Solscan")}
          className="-mr-1 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-black/25 text-ink/80 transition-colors hover:text-lime"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
        </a>
      </div>

      <div className="mt-5 text-center">
        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink/60">{t("Their income")}</div>
        <div className="mt-1.5 flex items-baseline justify-center gap-1.5">
          <RollingDigits value={leader.monthly >= 10 ? Math.round(leader.monthly) : Number(leader.monthly.toFixed(2))} className="text-[44px] text-ink" />
          <span className="text-[15px] font-semibold text-ink/70">{t("a month")}</span>
        </div>
        <div className="mt-1.5 text-[12px] font-semibold text-ink/60">
          {t("from")} {usd(leader.book, 0)} {t("of coupons")}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Proof k={t("Holdings")} v={usd(leader.holdings, 0)} />
        <Proof k={t("12 mo payout")} v={usd(leader.payout12, 0)} lime />
        <Proof k={t("Return if paid")} v={edge != null ? `${edge >= 0 ? "+" : ""}${pct(edge, 0)}` : "-"} lime />
        <Proof k={t("At risk")} v={usd(leader.book, 0)} />
        <Proof k={t("Next payout")} v={nxt ? `${nxt.under} ${fmtDate(nxt.at)}` : t("No date yet")} />
        {leader.change7d != null ? (
          <Proof k={t("Holdings 7d")} v={<span className={leader.change7d >= 0 ? "text-up" : "text-down"}>{`${leader.change7d >= 0 ? "+" : ""}${pct(leader.change7d, 1)}`}</span>} />
        ) : (
          <Proof k={t("Pays")} v={leader.holds.length > 3 ? `${leader.holds.slice(0, 3).map((h) => h.under).join(", ")} +${leader.holds.length - 3}` : leader.holds.map((h) => h.under).join(", ")} />
        )}
      </div>

      <div className="mt-4 flex items-baseline justify-between">
        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink/60">{t("Payouts, next 12 months")}</div>
        <div className="text-[11px] font-semibold text-ink/60">{leader.holds.length} {leader.holds.length === 1 ? t("stock") : t("stocks")}</div>
      </div>
      <div className="mt-2">
        <PayoutBars months={months} />
      </div>
      {session.session !== "open" && (
        <div className="mt-3 rounded-full bg-black/25 px-3 py-1.5 text-center text-[11px] font-semibold text-ink/80">{t(session.label)}</div>
      )}
    </HeroShell>
  );
}

export function CopyHeroLoading() {
  const { t } = useI18n();
  return (
    <HeroShell>
      <div className="flex items-center gap-3">
        <div className="h-[52px] w-[52px] animate-pulse rounded-full bg-lime/20" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-32 animate-pulse rounded-full bg-white/10" />
          <div className="h-3 w-20 animate-pulse rounded-full bg-white/[0.07]" />
        </div>
      </div>
      <div className="mt-6 flex flex-col items-center gap-2">
        <div className="h-3 w-24 animate-pulse rounded-full bg-white/10" />
        <div className="h-10 w-44 animate-pulse rounded-2xl bg-lime/15" />
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-[52px] animate-pulse rounded-2xl bg-black/25" />)}
      </div>
      <div className="mt-4 text-center text-[13px] font-semibold text-ink/70">{t("Reading leader wallets")}</div>
    </HeroShell>
  );
}

export function CopyEmpty() {
  const { t } = useI18n();
  return (
    <HeroShell>
      <div className="flex flex-col items-center py-6 text-center">
        <div className="grid h-16 w-16 place-items-center rounded-full bg-lime/15 text-lime shadow-[0_0_30px_rgba(200,245,96,0.35)]">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19c.8-3 3-4.6 5.5-4.6s4.7 1.6 5.5 4.6" /><path d="M16 5.5a3 3 0 0 1 0 5.6M18 14.6c1.3.7 2.2 2 2.6 4.1" /></svg>
        </div>
        <div className="mt-4 text-[17px] font-semibold text-ink">{t("No leaders yet")}</div>
        <div className="mt-1 max-w-[240px] text-[12.5px] text-ink/65">{t("Wallets show up here once they hold coupons.")}</div>
      </div>
    </HeroShell>
  );
}

export function CopyError({ message }: { message: string }) {
  const { t } = useI18n();
  return (
    <HeroShell>
      <div className="flex flex-col items-center py-6 text-center">
        <div className="grid h-16 w-16 place-items-center rounded-full bg-down/15 text-down shadow-[0_0_30px_rgba(255,90,110,0.25)]">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M12 3l9 16H3z" /><path d="M12 10v4M12 17v.01" /></svg>
        </div>
        <div className="mt-4 text-[17px] font-semibold text-ink">{t("Could not load leaders")}</div>
        <div className="mt-1 max-w-[250px] text-[12.5px] text-ink/65">{message}</div>
      </div>
    </HeroShell>
  );
}

/* ---------- leader cards ---------- */

export function LeaderCard({ leader, active, index, onView, onCopy }: { leader: Leader; active: boolean; index: number; onView: () => void; onCopy: () => void }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 380, damping: 28, delay: 0.05 * index }}
    >
      <div className={`ap-leg relative overflow-hidden rounded-[22px] transition-shadow ${active ? "ring-2 ring-lime/70" : ""}`}>
        <motion.button
          type="button"
          onClick={onView}
          whileTap={{ scale: 0.98 }}
          transition={pressSpring}
          aria-pressed={active}
          className="block w-full p-3.5 pb-0 text-left"
        >
          <div className="flex items-center gap-3">
            <LeaderAvatar wallet={leader.wallet} alias={leader.alias} size={44} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[15px] font-semibold text-ink">{leader.alias}</span>
                {active && <span className="shrink-0 rounded-full bg-lime/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-lime">{t("Viewing")}</span>}
              </div>
              <div className="truncate text-[11.5px] text-dim">{leader.handle}</div>
            </div>
            <div className="text-right">
              <div className="fig text-[16px] font-semibold text-ink">{usd(leader.holdings, 0)}</div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-dim">{t("Holdings")}</div>
            </div>
          </div>
          <div className="mt-3">
            <HoldingChips holds={leader.holds} />
          </div>
        </motion.button>
        <div className="mt-3 flex items-center gap-3 border-t border-white/[0.07] px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="fig text-[15px] font-semibold text-lime">{usd(leader.monthly)}<span className="text-[11px] text-dim"> / {t("mo")}</span></div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-dim">{t("Income")}</div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-end">
            {leader.spark && leader.change7d != null && (
              <>
                <Spark data={leader.spark} w={72} h={24} />
                <div className={`fig text-[10px] font-semibold ${leader.change7d >= 0 ? "text-up" : "text-down"}`}>
                  {`${leader.change7d >= 0 ? "+" : ""}${pct(leader.change7d, 1)}`} 7d
                </div>
              </>
            )}
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            transition={pressSpring}
            onClick={() => { haptic(14); onCopy(); }}
            className="flex h-11 shrink-0 items-center justify-center rounded-full bg-lime px-5 text-[13px] font-bold text-bg shadow-[0_8px_20px_-8px_rgba(200,245,96,0.85)]"
          >
            {t("Copy")}
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}

export function LeaderCardSkeleton() {
  return (
    <div className="ap-leg rounded-[22px] p-3.5">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 animate-pulse rounded-full bg-white/10" />
        <div className="flex-1 space-y-2">
          <div className="h-3.5 w-28 animate-pulse rounded-full bg-white/10" />
          <div className="h-3 w-16 animate-pulse rounded-full bg-white/[0.06]" />
        </div>
        <div className="h-4 w-16 animate-pulse rounded-full bg-white/10" />
      </div>
      <div className="mt-3 flex gap-1.5">
        {Array.from({ length: 3 }, (_, i) => <div key={i} className="h-7 w-16 animate-pulse rounded-full bg-white/[0.06]" />)}
      </div>
      <div className="mt-3 h-11 animate-pulse rounded-full bg-white/[0.04]" />
    </div>
  );
}

/* ---------- risk ---------- */

export function CopyRiskCard({ alias, session }: { alias: string; session: { session: Session; label: string } }) {
  const { t } = useI18n();
  const closed = session.session === "closed";
  return (
    <div className="ap-risk rounded-[22px] px-4 py-4">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--color-lime)" strokeWidth="2" strokeLinecap="round"><path d="M12 3l9 16H3z" /><path d="M12 10v4M12 17v.01" /></svg>
        {t("What could go wrong")}
      </div>
      <ul className="mt-2.5 space-y-2.5 text-[12.5px] leading-snug text-dim">
        <li><span className="font-semibold text-ink">{t("Worst case")}. </span>{t("If no dividend is paid this term, copied coupons expire at zero. You lose what you put in.")}</li>
        <li><span className="font-semibold text-ink">{t("One-time copy")}. </span>{t("You buy today's mix. Later trades by")} {alias} {t("are not mirrored.")}</li>
        <li><span className="font-semibold text-ink">{t("Price")}. </span>{t("Each buy accepts at most 1% fewer coupons than quoted, or it fails.")}</li>
        <li>
          <span className="font-semibold text-ink">{t(session.label)}. </span>
          {closed ? t("Coupon pools stay open, but quotes may be quiet until the US cash open.") : t("Prices can move while the copy fills.")}
        </li>
      </ul>
    </div>
  );
}

/* ---------- copy amount sheet ---------- */

function AmountLine({ value, typed, onTyped, label }: { value: number; typed: string; onTyped: (s: string) => void; label: string }) {
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focused) ref.current?.focus(); }, [focused]);
  const ok = Number.isFinite(value) && value > 0;
  return (
    <div className="flex items-baseline justify-center gap-1.5">
      {focused || !ok ? (
        <label className="flex items-baseline gap-0.5">
          <span className="fig text-[26px] font-semibold text-lime">$</span>
          <input
            ref={ref}
            value={typed}
            onChange={(e) => onTyped(e.target.value.replace(/[^0-9.]/g, ""))}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            inputMode="decimal"
            placeholder="0"
            aria-label={label}
            className="fig w-[5ch] bg-transparent text-center text-[46px] font-semibold leading-none tracking-tight text-ink outline-none placeholder:text-dim"
          />
        </label>
      ) : (
        <button type="button" onClick={() => setFocused(true)} aria-label={label} className="min-h-11">
          <RollingDigits value={value} className="text-[46px] text-ink" />
        </button>
      )}
      <span className="text-[14px] font-semibold text-dim">USDC</span>
    </div>
  );
}

export function CopySheet({
  leader,
  open,
  onClose,
  typed,
  onTyped,
  presets,
  connected,
  busy,
  error,
  onConfirm,
}: {
  leader: Leader;
  open: boolean;
  onClose: () => void;
  typed: string;
  onTyped: (s: string) => void;
  presets: number[];
  connected: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const amount = Number(typed);
  const ok = Number.isFinite(amount) && amount > 0;
  const scale = ok && leader.book > 0 ? amount / leader.book : 0;
  const monthly = leader.monthly * scale;
  const payout = leader.payout12 * scale;
  const match = Math.round(leader.book * 100) / 100;
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-[80]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button type="button" aria-label={t("Close")} onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={`${t("Copy")} ${leader.alias}`}
              className="absolute inset-x-0 bottom-0 mx-auto max-h-[92dvh] max-w-[520px] overflow-y-auto rounded-t-[30px] border-t border-lime/25 bg-[linear-gradient(180deg,#141d12,#0a0e0b_40%)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 shadow-[0_-30px_80px_-20px_rgba(200,245,96,0.25)]"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36 }}
            >
              <div className="mx-auto h-1.5 w-10 rounded-full bg-white/20" />
              <div className="mt-3 flex items-center gap-3">
                <LeaderAvatar wallet={leader.wallet} alias={leader.alias} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold text-ink">{t("Copy")} {leader.alias}</div>
                  <div className="text-[11.5px] text-dim">{t("Their mix, sized to you")}</div>
                </div>
                <button type="button" onClick={onClose} aria-label={t("Close")} className="grid h-11 w-11 place-items-center rounded-full bg-white/[0.06] text-ink">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>

              <div className="mt-5 text-center text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">{t("You put in")}</div>
              <div className="mt-1.5">
                <AmountLine value={ok ? amount : 0} typed={typed} onTyped={onTyped} label={t("You put in")} />
              </div>

              <div className="mt-4 flex gap-1.5">
                {presets.map((p) => {
                  const on = typed === String(p);
                  return (
                    <motion.button key={p} type="button" whileTap={{ scale: 0.95 }} transition={pressSpring} onClick={() => { haptic(14); onTyped(String(p)); }}
                      className={`flex h-11 min-w-0 flex-1 items-center justify-center rounded-full text-[13px] font-semibold ${on ? "bg-lime text-bg shadow-[0_8px_20px_-8px_rgba(200,245,96,0.85)]" : "border border-line-2 text-ink"}`}>
                      ${p}
                    </motion.button>
                  );
                })}
                {match > 0 && (
                  <motion.button type="button" whileTap={{ scale: 0.95 }} transition={pressSpring} onClick={() => { haptic(14); onTyped(String(match)); }}
                    className={`flex h-11 min-w-0 flex-[1.3] items-center justify-center rounded-full text-[13px] font-semibold ${typed === String(match) ? "bg-lime text-bg shadow-[0_8px_20px_-8px_rgba(200,245,96,0.85)]" : "border border-line-2 text-ink"}`}>
                    {t("Match")}
                  </motion.button>
                )}
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2">
                <div className="rounded-2xl bg-white/[0.05] px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-dim">{t("Monthly")}</div>
                  <div className="fig mt-0.5 truncate text-[14px] font-semibold text-lime">{usd(monthly)}</div>
                </div>
                <div className="rounded-2xl bg-white/[0.05] px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-dim">{t("12 mo")}</div>
                  <div className="fig mt-0.5 truncate text-[14px] font-semibold text-lime">{usd(payout)}</div>
                </div>
                <div className="rounded-2xl bg-white/[0.05] px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-dim">{t("Max loss")}</div>
                  <div className="fig mt-0.5 truncate text-[14px] font-semibold text-ink">{usd(ok ? amount : 0)}</div>
                </div>
              </div>

              <div className="mt-4 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">{t("You buy")}</div>
              <div className="mt-2 divide-y divide-white/[0.06] rounded-2xl bg-white/[0.03]">
                {leader.holds.map((h) => {
                  const w = leader.book > 0 ? h.cost / leader.book : 0;
                  return (
                    <div key={h.x} className="flex items-center gap-3 px-3 py-2.5">
                      <HoldingCoin under={h.under} size={30} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[13px] font-semibold text-ink">{h.under}</span>
                          <span className="fig text-[13px] font-semibold text-ink">{usd(h.cost * scale)}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                            <motion.div className="h-full rounded-full bg-lime" initial={false} animate={{ width: `${Math.max(0, w) * 100}%` }} transition={{ type: "spring", stiffness: 280, damping: 24 }} />
                          </div>
                          <span className="fig w-[86px] shrink-0 text-right text-[11px] text-dim">{(h.coupons * scale).toLocaleString("en-US", { maximumFractionDigits: 2 })} {t("coupons")}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {error && <div className="mt-3 rounded-2xl border border-down/30 bg-down/10 px-3 py-2.5 text-[12.5px] text-ink">{error}</div>}

              <motion.button
                type="button"
                disabled={busy || !ok}
                whileTap={busy || !ok ? undefined : { scale: 0.95 }}
                transition={pressSpring}
                onClick={onConfirm}
                className={`btn btn-lime ap-cta mt-5 flex h-12 w-full items-center justify-center text-[14px] font-semibold ${busy || !ok ? "pointer-events-none opacity-40" : ""}`}
              >
                {!ok ? t("Enter an amount") : connected ? (busy ? t("Signing") : `${t("Copy")} ${usd(amount)}`) : t("Connect wallet")}
              </motion.button>
              <div className="mt-2.5 text-center text-[11px] text-dim">{t("One signature. Settles on Solana.")}</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );
}
