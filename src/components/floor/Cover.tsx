"use client";

import { useState, type ReactNode } from "react";
import { BottomSheet } from "@/components/perps/parts";
import { useI18n } from "@/lib/i18n";
import { explorerAddrUrl, explorerTxUrl } from "@/lib/network";
import { fmtDate } from "@/lib/dividends";
import type { FloorConfig } from "@/lib/floor/sdk";
import { money } from "@/components/studio/quiet/kit";
import { coverView, whatIf, type CoverPhase, type CoverView } from "./status";
import type { FloorLive } from "./useFloor";

export const NOT_INSURANCE = "This is an on-chain USDC reserve that pays by a public rule. It is not regulated insurance.";

function Shield({ on }: { on: boolean }) {
  return (
    <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${on ? "bg-lime text-[#ffffff]" : "bg-surface-3 text-ink"}`} aria-hidden>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" /></svg>
    </span>
  );
}

export function Chip({ children, tone = "plain" }: { children: ReactNode; tone?: "lime" | "plain" | "warn" | "down" }) {
  const cls = tone === "lime" ? "bg-lime text-[#ffffff]" : tone === "warn" ? "bg-warn/15 text-warn" : tone === "down" ? "bg-down/15 text-down" : "bg-surface-3 text-ink";
  return <span className={`inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-[12px] font-semibold ${cls}`}>{children}</span>;
}

/** Reserve behind all covers: vault USDC against the most it could owe on every open cover. */
export function ReserveMeter({ live, onOpen }: { live: FloorLive; onOpen?: () => void }) {
  const { t } = useI18n();
  const r = live.reserve, o = live.outstanding;
  if (r == null || o == null) return <div className="text-[13px] text-dim">{t("Reserve is loading")}</div>;
  const pct = o > 0 ? Math.min(1, r / o) : null;
  const tone = pct == null ? "" : pct >= 1 ? "bg-lime" : pct >= 0.5 ? "bg-warn" : "bg-down";
  const capacity = Math.max(0, r - o);
  const body = (
    <div className="w-full text-left">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="text-dim">{t("Reserve behind all covers")}</span>
        <span className="fig text-dim">{t("Capacity left")} <span className="font-semibold text-ink">{money(capacity)}</span></span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct == null ? 0 : Math.round(pct * 100)} aria-label={t("Reserve backing")}>
        {pct != null && <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(2, pct * 100)}%` }} />}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3 text-[13px]">
        <span className="fig"><span className="font-semibold text-ink">{money(r)}</span> <span className="text-dim">{t("in the reserve")}</span></span>
        <span className="fig text-right"><span className="font-semibold text-ink">{money(o)}</span> <span className="text-dim">{t("most owed")}</span></span>
      </div>
      <div className={`mt-1 text-[12px] ${pct == null ? "text-dim" : pct >= 1 ? "text-ink" : pct >= 0.5 ? "text-warn" : "text-down"}`}>
        {`${pct == null ? t("No covers open yet") : `${t("Backed")} ${Math.floor(pct * 100)}%`} · ${t("New covers are refused when the reserve is fully committed")}`}
      </div>
    </div>
  );
  return onOpen ? <button type="button" onClick={onOpen} className="block w-full">{body}</button> : body;
}

export function ReserveSheet({ open, onClose, live, vault }: { open: boolean; onClose: () => void; live: FloorLive; vault: string }) {
  const { t } = useI18n();
  const c = live.config;
  return (
    <BottomSheet always open={open} onClose={onClose} title={t("The reserve")}>
      <div className="space-y-4 pb-2 text-[13px] leading-relaxed text-dim">
        <ReserveMeter live={live} />
        <Rows rows={[
          [t("Reserve account"), <a key="v" className="fig font-medium text-ink underline underline-offset-2" href={explorerAddrUrl(vault)} target="_blank" rel="noreferrer">{vault.slice(0, 4)}…{vault.slice(-4)}</a>],
          [t("Open covers"), c ? String(c.openCount) : "-"],
          [t("Paid out so far"), c ? money(Number(c.totalPaid) / 1e6) : "-"],
          [t("Fees taken in"), c ? money(Number(c.totalFees) / 1e6) : "-"],
          [t("New covers"), c ? (c.paused ? t("Paused") : t("Open")) : "-"],
        ]} />
        <p>{t("A new cover is refused on chain unless the reserve, plus its fee, can pay the most every open cover could claim. Nothing above that can be withdrawn.")}</p>
        <p className="text-[12px]">{t(NOT_INSURANCE)}</p>
      </div>
    </BottomSheet>
  );
}

function Rows({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <div className="overflow-hidden rounded-[20px] bg-surface-2">
      {rows.map(([k, v], i) => (
        <div key={i} className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 text-[14px] last:border-0">
          <span className="text-dim">{k}</span><span className="fig text-right font-medium text-ink">{v}</span>
        </div>
      ))}
    </div>
  );
}

/** How your floor works: steps, covered, not covered, who decides, examples from the live form. */
export function HowItWorksSheet({ open, onClose, example, live }: { open: boolean; onClose: () => void; example: { floor: number; shares: number; fee: number } | null; live: FloorLive }) {
  const { t } = useI18n();
  const cfg = live.config;
  const graceDays = cfg ? Math.round(cfg.grace / 86_400) : null;
  const steps: [string, string][] = [
    [t("Pick a floor and shares"), t("Choose the least you want per share on the next dividend, and how many shares to cover.")],
    [t("Pay one fee"), t("It goes into a USDC reserve on Solana. It is not refunded, except when a split ends the cover.")],
    [t("The dividend is read on chain"), t("xStocks pay dividends by raising the token's multiplier. The cover reads that rise itself. Nobody types in the amount.")],
    [t("The gap is paid"), t("If the dividend is below your floor, the difference times your shares goes to your wallet in USDC. Anyone can trigger it, you included, and it can only pay you.")],
  ];
  const ex = example && example.floor > 0 && example.shares > 0 ? example : null;
  const low = ex ? Math.round(ex.floor * 0.65 * 100) / 100 : 0;
  const high = ex ? Math.round(ex.floor * 1.5 * 100) / 100 : 0;
  return (
    <BottomSheet always open={open} onClose={onClose} title={t("How your floor works")}>
      <div className="space-y-5 pb-2 text-[13px] leading-relaxed">
        <ol className="space-y-3">
          {steps.map(([h, p], i) => (
            <li key={h} className="flex gap-3">
              <span className="fig grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-3 text-[12px] font-semibold text-ink">{i + 1}</span>
              <div><div className="font-semibold text-ink">{h}</div><div className="text-dim">{p}</div></div>
            </li>
          ))}
        </ol>
        <div className="grid gap-3 sm:grid-cols-2">
          <List title={t("Covered")} items={[
            t("A dividend that comes in below your floor"),
            graceDays != null ? `${t("No dividend at all: once the expected date plus")} ${graceDays} ${t("days has passed, the full floor is paid")}` : t("No dividend at all by the expected date: the full floor is paid"),
          ]} />
          <List title={t("Not covered")} items={[
            t("A falling share price"),
            t("A dividend at or above your floor"),
            t("Shares you did not enter"),
            t("A split or similar change: the cover ends and your fee comes back"),
          ]} />
        </div>
        <div className="rounded-[20px] bg-surface-2 px-4 py-3">
          <div className="font-semibold text-ink">{t("Who decides")}</div>
          <p className="mt-1 text-dim">{t("The dividend comes from the token itself. COUPON's keeper only posts the share price used to turn it into dollars, and the program limits how far that price can move. Every payout is a public transaction.")}</p>
        </div>
        {ex && (
          <div className="rounded-[20px] bg-surface-2 px-4 py-3">
            <div className="font-semibold text-ink">{t("With your numbers")}</div>
            <p className="fig mt-1 text-dim">
              {t("Floor")} {money(ex.floor)}, {ex.shares} {t("shares")}, {t("fee")} {money(ex.fee)}. {t("A dividend of")} {money(low)} {t("pays")} {money(whatIf(ex.floor, ex.shares, low))}. {t("A dividend of")} {money(high)} {t("pays")} {money(0)}.
            </p>
          </div>
        )}
        <p className="fig text-[12px] text-dim">
          {t("Reserve at")} {new Date(live.at || Date.now()).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}: {money(live.reserve)}. {t("Open covers")}: {cfg ? String(cfg.openCount) : "-"}. {t(NOT_INSURANCE)}
        </p>
      </div>
    </BottomSheet>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-[20px] bg-surface-2 px-4 py-3">
      <div className="font-semibold text-ink">{title}</div>
      <ol className="mt-1.5 space-y-1 text-dim">
        {items.map((x, i) => <li key={x} className="flex gap-2"><span className="fig text-ink">{i + 1}.</span><span>{x}</span></li>)}
      </ol>
    </div>
  );
}

const ORDER: CoverPhase[] = ["active", "due", "recording", "paid"];
/** The cover's timeline: where it is now, and what each state means. */
export function Timeline({ v, start, exTs }: { v: CoverView; start: number; exTs: number }) {
  const { t } = useI18n();
  const ended = v.phase === "paid" || v.phase === "nothing" || v.phase === "ended-nodiv" || v.phase === "ended-corporate";
  const at = ended ? 3 : v.phase === "recording" || v.phase === "settle-now" || v.phase === "delayed" ? 2 : v.phase === "due" ? 1 : 0;
  const last =
    v.phase === "nothing" ? t("No payout needed") :
    v.phase === "ended-nodiv" ? t("Ended, no dividend: full floor paid") :
    v.phase === "ended-corporate" ? t("Ended: fee refunded") : t("Paid");
  const third = v.phase === "settle-now" ? t("No dividend: ready to settle") : v.phase === "delayed" ? t("Delayed") : t("Recording");
  const labels = [`${t("Active since")} ${fmtDate(start * 1000)}`, `${t("Dividend expected")} ${fmtDate(exTs * 1000)}`, third, last];
  return (
    <ol className="relative space-y-3 pl-6">
      <span className="absolute bottom-2 left-[7px] top-2 w-px bg-line-2" aria-hidden />
      {labels.map((l, i) => (
        <li key={ORDER[i]} className="relative text-[13px]">
          <span className={`absolute -left-6 top-[3px] h-[15px] w-[15px] rounded-full border-2 ${i < at ? "border-ink bg-ink" : i === at ? "border-ink bg-lime" : "border-line-2 bg-surface"}`} aria-hidden />
          <span className={i <= at ? "font-medium text-ink" : "text-dim"}>{l}</span>
        </li>
      ))}
    </ol>
  );
}

function sentence(v: CoverView, t: (s: string) => string) {
  switch (v.phase) {
    case "recording": return v.dividend != null ? `${t("Dividend of")} ${money(v.dividend)} ${t("per share recorded on chain. Your payout of")} ${money(whatIf(v.floor, v.shares, v.dividend))} ${t("is being sent.")}` : t("A dividend was recorded on chain. Your payout is being worked out.");
    case "paid": return `${t("You received")} ${money(v.payout)}. ${t("The dividend was")} ${money(v.dividend)} ${t("per share.")}`;
    case "nothing": return `${t("The dividend of")} ${money(v.dividend)} ${t("was at or above your floor. Nothing owed. The fee stays in the reserve.")}`;
    case "ended-nodiv": return `${t("No dividend came by the expected date plus grace, so the full floor was paid:")} ${money(v.payout)}.`;
    case "ended-corporate": return `${t("The stock split or changed in a way that is not a dividend. The cover ended and your fee of")} ${money(v.payout)} ${t("came back.")}`;
    case "settle-now": return `${t("No dividend came by the expected date. The full floor of")} ${money(v.max)} ${t("is ready to be paid. Anyone can settle it, you included.")}`;
    case "delayed": return `${t("Settling is late. The full floor of")} ${money(v.max)} ${t("is owed. Settle it yourself below, or ask support.")}`;
    default: return `${t("You get at least")} ${money(v.floor)} ${t("per share on the next dividend. If it pays less, the reserve pays the difference.")}`;
  }
}

export function CoverCard({
  cover, live, symbol, under, onSettle, busy, onHow,
}: {
  cover: FloorLive["covers"][number]; live: FloorLive; symbol: string; under: string;
  onSettle?: () => void; busy?: boolean; onHow?: () => void;
}) {
  const { t } = useI18n();
  const s = live.series.find((x) => x.address.equals(cover.series));
  const v = coverView(cover, s, live.config, s ? live.mult[s.xMint.toBase58()] : undefined, Math.floor(Date.now() / 1000));
  const [div, setDiv] = useState(() => Math.round(v.floor * 0.65 * 100) / 100);
  const [open, setOpen] = useState(false);
  const tone = v.chip === "Active" ? "lime" : v.phase === "delayed" ? "warn" : "plain";
  const live0 = v.phase === "active" || v.phase === "due";
  return (
    <div className="rounded-[24px] bg-surface p-3">
      <div className="flex items-center gap-2.5">
        <Shield on={v.chip === "Active"} />
        <div className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{t("Dividend Floor on")} {under}</div>
        <Chip tone={tone}>{t(v.chip)}</Chip>
      </div>
      <p className="mt-2 text-[14px] leading-snug text-ink">{sentence(v, t)}</p>
      <div className="fig mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[13px]">
        <Num k={t("Floor")} v={`${money(v.floor)} ${t("per share")}`} />
        <Num k={t("Shares covered")} v={String(v.shares)} />
        <Num k={t("Most you can receive")} v={money(v.max)} />
        <Num k={t("You paid")} v={money(v.fee)} />
        <Num k={t("Cover ends")} v={fmtDate(cover.maturity * 1000, true)} />
        <Num k={t("Expected dividend")} v={fmtDate(cover.exTs * 1000, true)} />
      </div>
      {live0 && v.floor > 0 && (
        <div className="mt-3 rounded-[18px] bg-surface-2 px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-2 text-[13px]">
            <span className="text-dim">{t("If the dividend is")} <span className="fig font-semibold text-ink">{money(div)}</span></span>
            <span className="text-dim">{t("you receive")} <span className="fig font-semibold text-ink">{money(whatIf(v.floor, v.shares, div))}</span></span>
          </div>
          <input type="range" min={0} max={v.floor} step={Math.max(0.01, v.floor / 100)} value={div} onChange={(e) => setDiv(Number(e.target.value))} aria-label={t("What-if dividend")} className="mt-2 w-full accent-[var(--color-ink)]" />
          <div className="text-[11px] text-dim">{t("What-if, not a forecast")}</div>
        </div>
      )}
      {v.settleable && onSettle && (
        <button type="button" disabled={busy} onClick={onSettle} className="mt-3 flex h-11 w-full items-center justify-center rounded-full bg-ink text-[14px] font-semibold text-bg disabled:opacity-40">
          {busy ? t("Signing") : t("Settle now")}
        </button>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        <button type="button" onClick={() => setOpen(true)} className="font-medium text-ink underline underline-offset-2">{t("Timeline")}</button>
        {onHow && <button type="button" onClick={onHow} className="font-medium text-ink underline underline-offset-2">{t("How it works")}</button>}
        <a href={explorerAddrUrl(cover.address.toBase58())} target="_blank" rel="noreferrer" className="font-medium text-ink underline underline-offset-2">{t("View cover on explorer")}</a>
      </div>
      <BottomSheet always open={open} onClose={() => setOpen(false)} title={`${symbol} ${t("cover")}`}>
        <div className="space-y-4 pb-2">
          <Timeline v={v} start={cover.start} exTs={cover.exTs} />
          <p className="text-[13px] text-dim">{sentence(v, t)}</p>
          <p className="text-[12px] text-dim">{t("No claim form. Payout is automatic, and anyone can trigger it.")} {t(NOT_INSURANCE)}</p>
        </div>
      </BottomSheet>
    </div>
  );
}

function Num({ k, v }: { k: string; v: string }) {
  return <div className="min-w-0"><div className="truncate text-dim">{k}</div><div className="truncate font-medium text-ink">{v}</div></div>;
}

export const txLink = (sig: string) => explorerTxUrl(sig);
export type { FloorConfig };
