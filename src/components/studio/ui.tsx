"use client";
import { Info } from "@/components/v3/ui";
import { useI18n } from "@/lib/i18n";
import { ageLabel, type BandStatus } from "@/lib/studio/band";
import type { ReactNode } from "react";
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
  const { t } = useI18n();
  const band = price != null && conf != null && price > 0 ? conf / price : null;
  const pill = status === "live" ? "text-lime" : status === "wide" ? "text-warn" : "text-faint";
  const label = status === "live" ? "Live" : status === "wide" ? "Wide band" : status === "stale" ? "Stale" : "Paused";
  if (price == null) return <div className="text-[12px] text-faint">{t("No Pyth print")}</div>;
  return (
    <div className={`num text-[12px] leading-snug text-dim ${compact ? "" : "mt-1"}`}>
      <span className="text-ink">${price.toLocaleString("en-US", { maximumFractionDigits: price >= 100 ? 2 : 4 })}</span>
      {conf != null && <span> ± {conf.toLocaleString("en-US", { maximumFractionDigits: conf >= 1 ? 2 : 4 })}</span>}
      {band != null && <span className="text-faint"> ({(band * 100).toFixed(2)}%)</span>}
      <span className={`ms-2 font-semibold ${pill}`}>{t(label)}</span>
      {publish != null && <span className="ms-2 text-faint">{ageLabel(publish)}</span>}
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
  return <div className={`rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4 ${className}`}>{children}</div>;
}

export function Cta({ children, onClick, href, disabled }: { children: ReactNode; onClick?: () => void; href?: string; disabled?: boolean }) {
  const cls = `btn btn-lime flex h-12 w-full items-center justify-center text-[14px] font-semibold ${disabled ? "pointer-events-none opacity-40" : ""}`;
  if (href && !disabled) return <Link href={href} className={cls}>{children}</Link>;
  return <button type="button" disabled={disabled} onClick={onClick} className={cls}>{children}</button>;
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
