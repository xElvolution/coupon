"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import type { StudioProof } from "@/lib/studio/types";
import { useStudio } from "../useStudio";
import { usd } from "../ui";
import { QChips, QEmpty, QError, QGroup, QHero, QLoading, QPage, QRisks, QRow, QSection, RollNum, useEdge } from "./kit";

const KIND: Record<StudioProof["kind"], string> = {
  dividend: "Dividend", exercise: "Exercise", liquidation: "Liquidation", trade: "Trade", split: "Split", claim: "Claim", resolve: "Predict settle", floor: "Floor",
};

function KindDot({ kind }: { kind: StudioProof["kind"] }) {
  return (
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-3 text-[13px] font-semibold text-ink" aria-hidden>
      {KIND[kind].slice(0, 1)}
    </span>
  );
}

/** Signature visual: an activity tape. Transactions per day over the last two weeks, today in lime. */
function Tape({ rows }: { rows: StudioProof[] }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const DAYS = 14;
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const day0 = start.getTime() - (DAYS - 1) * 86_400_000;
  const counts = Array.from({ length: DAYS }, () => 0);
  let earlier = 0;
  for (const r of rows) {
    if (!(r.ts > 0)) continue;
    const k = Math.floor((r.ts - day0) / 86_400_000);
    if (k >= 0 && k < DAYS) counts[k] += 1; else if (k < 0) earlier += 1;
  }
  const max = Math.max(1, ...counts);
  const fmt = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return (
    <div className="rounded-[24px] bg-surface px-4 pb-3 pt-4">
      <div className="flex h-16 items-end gap-1">
        {counts.map((c, i) => (
          <div key={i} className="flex h-full flex-1 items-end">
            <motion.div className={`w-full rounded-[3px] ${c === 0 ? "bg-surface-3/70" : i === DAYS - 1 ? "bg-lime" : "bg-ink/40"}`}
              style={{ height: c === 0 ? 3 : `${Math.max(10, (c / max) * 100)}%`, transformOrigin: "bottom" }}
              initial={reduced ? false : { scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: i * 0.03, duration: 0.35 }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-faint">
        <span>{fmt(day0)}</span>
        <span>{earlier > 0 ? `${earlier} ${t("earlier")} · ` : ""}{t("Today")} {counts[DAYS - 1]}</span>
      </div>
    </div>
  );
}

export function ProofPage() {
  const { t } = useI18n();
  const { data, error } = useStudio();
  const edge = useEdge();
  const all = edge === "empty" ? [] : data?.proofs ?? [];
  const kinds = useMemo(() => [...new Set(all.map((p) => p.kind))], [all]);
  const [kind, setKind] = useState<string>("all");
  const rows = kind === "all" ? all : all.filter((p) => p.kind === kind);
  const isLoading = edge === "loading" || (!data && !error && edge !== "error");
  const isError = edge === "error" || (!data && !!error);
  const pool = data?.perps.poolNav;
  return (
    <QPage
      title="Live Proof Board"
      info={<p>{t("Vault reserves, plus every dividend, exercise, liquidation and Predict settlement we can read, each linked to its Solana transaction.")}</p>}
    >
      {isLoading && <QLoading label={t("Reading the chain")} />}
      {isError && <QError label={t("Live Proof Board")} title={t("Proofs are unavailable")} message={t("The chain read did not respond. Retrying in a moment.")} />}
      {!isLoading && !isError && data && (
        <>
          <QHero
            label={t("Vault reserves")}
            figure={<RollNum value={data.vault.reservesUsdc} decimals={0} />}
            unit="USDC"
            sentence={<>{pool != null && Number.isFinite(pool) ? `${t("Perps pool")} ${usd(pool, 0)} · ` : ""}{all.length} {t("transactions")}</>}
          />
          {all.length > 0 ? <Tape rows={all} /> : null}
          {kinds.length > 1 && (
            <QChips scroll value={kind} onPick={setKind} items={[{ id: "all", label: t("All") }, ...kinds.map((k) => ({ id: k, label: t(KIND[k]) }))]} />
          )}
          {rows.length === 0 ? (
            <QEmpty title={t("No transactions to list yet")} message={t("Dividends, trades and settlements show up here as they land.")} />
          ) : (
            <QSection title={t("Transactions")} aside={`${rows.length}`}>
              <QGroup>
                {rows.map((p) => (
                  <QRow key={p.sig} href={p.href} external left={<KindDot kind={p.kind} />}
                    title={`${t(KIND[p.kind])}${p.symbol ? ` · ${p.symbol.replace(/x$/, "")}` : ""}`}
                    sub={p.ts ? new Date(p.ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : t(p.label)}
                    value={<span className="text-dim">{p.sig.slice(0, 4)}…{p.sig.slice(-4)}</span>} valueSub={t("View")} />
                ))}
              </QGroup>
            </QSection>
          )}
          <QRisks>
              <p>{t("This board lists what we can read. A transaction can land before it shows here.")}</p>
              <p>{t("Reserves are a live balance, not a promise of payout.")}</p>
            </QRisks>
        </>
      )}
    </QPage>
  );
}
