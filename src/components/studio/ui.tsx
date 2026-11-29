"use client";
import { Info } from "@/components/v3/ui";
import { CountUp } from "@/components/v3/Hero";
import { Logo } from "@/components/perps/parts";
import { localeOf, useI18n } from "@/lib/i18n";
import { updatedAt, type BandStatus } from "@/lib/studio/band";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { animate, motion } from "framer-motion";
import Link from "next/link";

export function StudioHeader({ title, info }: { title: string; info: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex items-start justify-between gap-3">
      <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-ink">{t(title)}</h1>
      <Info title={t(title)} size={16}>{info}</Info>
    </div>
  );
}

export function PriceBand({ price, conf, publish, status, compact = false }: { price: number | null; conf: number | null; publish: number | null; status: BandStatus; compact?: boolean }) {
  const { t, lang } = useI18n();
  const band = price != null && conf != null && price > 0 ? conf / price : null;
  const pill = status === "live" ? "text-lime" : status === "wide" ? "text-warn" : status === "paused" ? "text-faint" : "text-faint";
  const label = status === "live" ? "Live" : status === "wide" ? "Wide band" : status === "paused" ? "Paused" : null;
  const when = updatedAt(publish, localeOf(lang));
  if (price == null) return <div className="text-[12px] text-faint">{t("No Pyth print")}</div>;
  return (
    <div className={`num text-[12px] leading-snug text-dim ${compact ? "" : "mt-1"}`}>
      <span className="text-ink">${price.toLocaleString("en-US", { maximumFractionDigits: price >= 100 ? 2 : 4 })}</span>
      {conf != null && <span> ± {conf.toLocaleString("en-US", { maximumFractionDigits: conf >= 1 ? 2 : 4 })}</span>}
      {band != null && <span className="text-faint"> ({(band * 100).toFixed(2)}%)</span>}
      {label && <span className={`ms-2 font-semibold ${pill}`}>{t(label)}</span>}
      {when && <span className="ms-2 text-faint">{t("Updated")} {when}</span>}
    </div>
  );
}

export function Stat({ k, v, lime = false }: { k: string; v: ReactNode; lime?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-faint">{t(k)}</div>
      <div className={`num mt-0.5 truncate text-[16px] font-semibold ${lime ? "text-lime" : "text-ink"}`}>{v}</div>
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card p-4 ${className}`}>{children}</div>;
}

export const pressSpring = { type: "spring" as const, stiffness: 520, damping: 22 };

export function Cta({ children, onClick, href, disabled }: { children: ReactNode; onClick?: () => void; href?: string; disabled?: boolean }) {
  const cls = `btn btn-lime lime-glow flex h-12 w-full items-center justify-center text-[14px] font-semibold ${disabled ? "pointer-events-none opacity-40" : ""}`;
  const node = href && !disabled
    ? <Link href={href} className={cls}>{children}</Link>
    : <button type="button" disabled={disabled} onClick={onClick} className={cls}>{children}</button>;
  // Fixed on phones so the CTA stays above the Trade dock even when the page is long.
  return (
    <>
      <div className="h-16 md:hidden" aria-hidden />
      <div className="pointer-events-none fixed inset-x-0 bottom-[7.75rem] z-40 px-3 sm:px-5 md:static md:inset-auto md:bottom-auto md:px-0 md:pointer-events-auto">
        <div className="pointer-events-auto mx-auto max-w-[1440px] bg-gradient-to-t from-bg/90 via-bg/70 to-transparent pt-3 backdrop-blur-xl md:bg-transparent md:pt-0 md:backdrop-blur-none">
          <motion.div whileTap={disabled ? undefined : { scale: 0.95 }} transition={pressSpring}>{node}</motion.div>
        </div>
      </div>
    </>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-white/[0.08] px-4 py-8 text-center text-[13px] text-dim">{children}</div>;
}

export function WalletChip({ addr }: { addr: string }) {
  return <span className="num text-[12px] text-dim">{addr.slice(0, 4)}…{addr.slice(-4)}</span>;
}

export function usd(n: number | null | undefined, d = 2) {
  if (n == null || !Number.isFinite(n)) return "-";
  const abs = Math.abs(n);
  const digits = abs >= 1000 ? 0 : d;
  return `${n < 0 ? "-" : ""}$${abs.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: abs >= 1000 ? 0 : Math.min(d, 2) })}`;
}

export function pct(n: number | null | undefined, d = 2) {
  if (n == null || !Number.isFinite(n)) return "-";
  return `${(n * 100).toFixed(d)}%`;
}


export function RollInt({ v, className = "" }: { v: number; className?: string }) {
  const [n, setN] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    const c = animate(last.current, v, { duration: last.current === 0 ? 1 : 0.4, ease: [0.16, 1, 0.3, 1], onUpdate: (x) => setN(x) });
    last.current = v;
    return () => c.stop();
  }, [v]);
  return <span className={className}>{Math.round(n).toLocaleString("en-US")}</span>;
}

/** One bold hero figure with optional logos and a short hint. */
export function HeroFigure({ label, value, kind = "usd", digits = 2, hint, logos, suffix }: {
  label: string;
  value: number | null | undefined;
  kind?: "usd" | "int";
  digits?: number;
  hint?: ReactNode;
  logos?: string[];
  suffix?: string;
}) {
  const { t } = useI18n();
  const ready = value != null && Number.isFinite(value);
  return (
    <div className="glass flex flex-col items-start rounded-[22px] px-5 py-5">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">{t(label)}</div>
      <div className="fig mt-1.5 text-[40px] font-semibold leading-none tracking-tight text-ink sm:text-[48px]">
        {!ready ? "-" : kind === "usd" ? <CountUp v={value as number} hide={false} d={digits} /> : <><RollInt v={value as number} />{suffix ?? ""}</>}
      </div>
      {hint ? <div className="mt-2 text-[12px] text-dim">{hint}</div> : null}
      {logos && logos.length > 0 && (
        <div className="mt-3 flex items-center -space-x-1.5">
          {logos.slice(0, 6).map((s) => (
            <span key={s} className="inline-flex rounded-full ring-2 ring-bg">
              <Logo symbol={s} size={22} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Pills<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode; logo?: string }[] }) {
  return (
    <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
      {items.map((it) => (
        <motion.button
          key={it.id}
          type="button"
          whileTap={{ scale: 0.95 }}
          transition={pressSpring}
          onClick={() => onChange(it.id)}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold ${value === it.id ? "bg-lime text-bg shadow-[0_8px_20px_-8px_rgba(200,245,96,0.85)]" : "bg-white/[0.05] text-dim"}`}
        >
          {it.logo ? <Logo symbol={it.logo} size={16} /> : null}
          {it.label}
        </motion.button>
      ))}
    </div>
  );
}
