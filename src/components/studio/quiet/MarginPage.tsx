"use client";

import { motion } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { useTotals } from "@/components/ui/useTotals";
import { HAIRCUT, haircutValue } from "@/lib/studio/math";
import { useStudio } from "../useStudio";
import { usd } from "../ui";
import { QCta, QFact, QGroup, QHero, QPage, QRisks, QSection, RollNum, useEdge } from "./kit";

type Kind = "usdc" | "share" | "coupon" | "perp" | "predict";
const KINDS: { kind: Kind; label: string }[] = [
  { kind: "usdc", label: "Cash" },
  { kind: "share", label: "Vault shares" },
  { kind: "coupon", label: "Coupons" },
  { kind: "perp", label: "Perps equity" },
  { kind: "predict", label: "Predict tickets" },
];

/** Signature visual: what counts. Each asset class keeps its haircut share, the rest is cut off. */
function Haircuts({ values }: { values: Record<Kind, number> | null }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const max = values ? Math.max(1, ...KINDS.map((k) => values[k.kind])) : 1;
  return (
    <div className="space-y-3 rounded-[24px] bg-surface px-4 py-4">
      {KINDS.map((k, i) => {
        const cut = HAIRCUT[k.kind] ?? 0;
        const full = values ? values[k.kind] / max : 1;
        return (
          <div key={k.kind}>
            <div className="flex items-baseline justify-between text-[13px]">
              <span className="text-ink">{t(k.label)}</span>
              <span className="fig text-dim">{values ? `${usd(haircutValue(k.kind, values[k.kind]))} ${t("of")} ${usd(values[k.kind])}` : `${Math.round(cut * 100)}% ${t("counts")}`}</span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface-3/60">
              <motion.div className="flex h-2" initial={reduced ? false : { width: 0 }} animate={{ width: `${full * 100}%` }} transition={{ delay: i * 0.06, duration: 0.5 }}>
                <span className="h-2 rounded-l-full bg-ink/45" style={{ width: `${cut * 100}%` }} />
                <span className="h-2 flex-1 bg-down/40" />
              </motion.div>
            </div>
          </div>
        );
      })}
      <div className="flex gap-4 pt-1 text-[12px] text-dim">
        <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-full bg-ink/45" />{t("Counts as margin")}</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-full bg-down/40" />{t("Haircut")}</span>
      </div>
    </div>
  );
}

export function MarginPage() {
  const { t } = useI18n();
  const totals = useTotals();
  const { data } = useStudio();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const edge = useEdge();
  const connected = w.connected || edge === "connected";
  const values: Record<Kind, number> = {
    usdc: totals.cash ?? 0,
    share: totals.vaultHold ?? 0,
    coupon: totals.couponValue ?? 0,
    perp: totals.perpEquity ?? 0,
    predict: totals.predValue ?? 0,
  };
  const equity = totals.total ?? 0;
  const buying = KINDS.reduce((n, k) => n + haircutValue(k.kind, values[k.kind]), 0);
  const pool = data?.perps.poolNav;
  return (
    <QPage
      title="One Margin"
      info={<><p>{t("Shares, coupons, perps equity and Predict positions are valued together. Haircuts: stocks 95%, shares 90%, coupons 70%, Predict 80%.")}</p><p>{t("Posting non-USDC as perps margin uses the same account. Max loss on isolated perps stays the collateral you add.")}</p></>}
      cta={connected ? <QCta href="/app/perps">{t("Add collateral")}</QCta> : <QCta onClick={() => setVisible(true)}>{t("Connect wallet")}</QCta>}
    >
      {connected ? (
        <QHero
          label={t("Buying power")}
          figure={<RollNum value={buying} />}
          sentence={<>{t("From")} {usd(equity)} {t("account equity, after haircuts")}</>}
        />
      ) : (
        <QHero label={t("Every $100 in coupons counts as")} figure={<RollNum value={haircutValue("coupon", 100)} decimals={0} />} sentence={t("Connect a wallet to see your own buying power.")} />
      )}
      <QSection title={t("What counts")}>
        <Haircuts values={connected && equity > 0 ? values : null} />
      </QSection>
      <QGroup>
        {connected && <QFact k={t("Account equity")} v={usd(equity)} />}
        <QFact k={t("Isolated perps")} v={t("Max loss is the margin")} />
        {pool != null && Number.isFinite(pool) && <QFact k={t("Perps pool")} v={usd(pool)} />}
      </QGroup>
      <QRisks>
        <p>{t("Haircuts can change, and a fall in any one asset lowers buying power for all of them.")}</p>
        <p>{t("Coupons count at 70% because they can expire at zero if no dividend is paid.")}</p>
      </QRisks>
    </QPage>
  );
}
