"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { StudioHeader, pressSpring } from "./ui";
import { mixForTarget } from "@/lib/studio/math";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import FlatIcon, { type FlatName } from "@/components/v3/FlatIcon";
import { HeroCard } from "@/components/ui/HeroCard";
import { MeshMark, NetGrid } from "@/components/ui/NetGrid";
import { buildAutopilot } from "./buildTx";
import { blendYield, receipt, useClockSession } from "./quiet/kit";
import { IncomeLine12, QuietError, QuietFacts, QuietHero, QuietLoading, QuietMix, QuietPresets, QuietRisks } from "./AutopilotQuiet";

function Shell({ title, info, children, cta, hero }: { title: string; info: ReactNode; children: ReactNode; cta?: ReactNode; hero?: ReactNode }) {
  return (
    <div className="space-y-3 pb-28">
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 380, damping: 28 }}>
        <StudioHeader title={title} info={info} />
      </motion.div>
      {hero ? (
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 380, damping: 28, delay: 0.07 }}>
          {hero}
        </motion.div>
      ) : null}
      {/* Keep this wrapper transform-free so the sticky CTA stays tappable above the dock. */}
      <div className="space-y-3">{children}</div>
      {cta}
    </div>
  );
}

const GROUPS: { title: string; items: { href: string; title: string; icon: FlatName }[] }[] = [
  { title: "Liquidity", items: [
    { href: "/app/pools", title: "Liquidity Pools", icon: "layers" },
    { href: "/app/farms", title: "Farms", icon: "pulse" },
    { href: "/app/earn", title: "Earn vaults", icon: "earn" },
    { href: "/app/coupons", title: "Fixed yield coupons", icon: "earn" },
    { href: "/app/perps", title: "Perps LP pool", icon: "perps" },
  ] },
  { title: "Earn", items: [
    { href: "/app/autopilot", title: "Income Autopilot", icon: "earn" },
    { href: "/app/floor", title: "Dividend Floor", icon: "lock" },
    { href: "/app/preipo", title: "Pre-IPO coupons", icon: "gift" },
    { href: "/app/copilot", title: "Stoq Copilot", icon: "spark" },
    { href: "/app/borrow", title: "Coupon Loans", icon: "lock" },
  ] },
  { title: "Trade", items: [
    { href: "/app/strips", title: "Coupon Strips", icon: "split" },
    { href: "/app/strategies", title: "Strategy Blocks", icon: "layers" },
    { href: "/app/leverage", title: "Capped Leverage", icon: "perps" },
    { href: "/app/div-predict", title: "Dividend Predict", icon: "predict" },
    { href: "/app/trade/orders", title: "Order Desk", icon: "list" },
  ] },
  { title: "Safety", items: [
    { href: "/app/margin", title: "One Margin", icon: "grid" },
    { href: "/app/proof", title: "Live Proof Board", icon: "list" },
    { href: "/app/alerts", title: "Alerts", icon: "bell" },
  ] },
  { title: "Social", items: [
    { href: "/app/copy", title: "Copy a Portfolio", icon: "copy" },
    { href: "/app/leaderboard", title: "Holder Leaderboard", icon: "trophy" },
    { href: "/app/competitions", title: "Competitions", icon: "spark" },
    { href: "/app/whats-new", title: "What's new", icon: "pulse" },
  ] },
];

export function ProductsHub() {
  const { t } = useI18n();
  const { data: snap } = useMarkets();
  const yld = useMemo(() => {
    if (!snap?.markets.length) return null;
    const mix = mixForTarget(1, snap.markets);
    if (!mix.legs.length) return null;
    const v = blendYield(mix.legs);
    return Number.isFinite(v) && v > 0 ? v : null;
  }, [snap]);
  return (
    <div className="space-y-6 pb-28">
      <StudioHeader
        title="Products"
        info={
          <>
            <p>{t("Tools built on live Pyth prices, the coupon vault, perps and Predict. Every number is read from the chain or the oracle.")}</p>
            {GROUPS.map((g) => (
              <p key={g.title}>{t(g.title)}: {g.items.map((i) => t(i.title)).join(", ")}</p>
            ))}
          </>
        }
      />
      <HeroCard pad="p-4 md:px-6 md:py-5" netClass="md:hidden">
        <div className="md:flex md:items-center md:gap-8">
          <div className="min-w-0 md:flex-1">
            {yld != null ? (
              <>
                <div className="text-[14px] text-white/60">{t("Income Autopilot")}</div>
                <div className="mt-2 flex items-baseline gap-2 md:mt-1.5">
                  <span className="display tab-num text-[52px] leading-none text-white md:text-[40px]">{(yld * 100).toFixed(2)}</span>
                  <span className="text-[20px] font-medium text-white/50 md:text-[17px]">% {t("a year")}</span>
                </div>
                <div className="mt-2 text-[14px] leading-snug text-white/55 md:mt-1.5">{t("Blend of live trailing yields.")}</div>
              </>
            ) : (
              <div className="display text-[32px] leading-[1.05] tracking-[-0.04em] text-white md:text-[28px]">{t("Income Autopilot")}</div>
            )}
            <motion.div whileTap={{ scale: 0.96 }} transition={pressSpring} className="mt-4 md:mt-3.5 md:inline-block">
              <Link href="/app/autopilot" className="flex h-12 items-center justify-center gap-2 rounded-full bg-lime text-[15px] font-semibold text-[#ffffff] md:h-11 md:px-6">
                {t("Start with Income Autopilot")}
              </Link>
            </motion.div>
          </div>
          <div className="relative hidden h-[128px] w-[34%] shrink-0 items-center justify-center md:flex">
            <MeshMark size={150} opacity={0.5} />
          </div>
        </div>
      </HeroCard>
      {GROUPS.map((g, gi) => (
        <section key={g.title}>
          <h2 className="mb-3 text-[19px] font-semibold tracking-[-0.02em] text-ink">{t(g.title)}</h2>
          <div className="grid grid-cols-1 gap-2 lg:grid-cols-3 lg:gap-3">
            {g.items.map((p, i) => (
              <motion.div
                key={p.href}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: gi * 0.05 + i * 0.04, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              >
                <Link href={p.href} className="group block">
                  <motion.div
                    whileTap={{ scale: 0.96 }}
                    transition={pressSpring}
                    className="product-tile relative overflow-hidden rounded-[24px] bg-surface p-4 transition-colors group-hover:bg-surface-2 lg:flex lg:min-h-[176px] lg:flex-col lg:justify-between lg:p-5"
                  >
                    <NetGrid place="corner" size={200} className="md:hidden" />
                    <div className="relative flex items-center gap-3 lg:items-start lg:justify-between">
                      <div className="product-chip grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-[#110a26] text-white">
                        <FlatIcon name={p.icon} size={20} />
                      </div>
                      <div className="min-w-0 flex-1 text-[15px] font-semibold leading-tight tracking-[-0.015em] text-ink lg:hidden">{t(p.title)}</div>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-faint lg:mt-1" aria-hidden><path d="M7 17 17 7M8 7h9v9" /></svg>
                    </div>
                    <div className="relative hidden text-[16px] font-semibold leading-tight tracking-[-0.015em] text-ink lg:block">{t(p.title)}</div>
                  </motion.div>
                </Link>
              </motion.div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}


export { StripsPage } from "./quiet/StripsPage";

export { FloorPage } from "./quiet/FloorPage";

export { ProofPage } from "./quiet/ProofPage";


function useRunMix() {
  const { t } = useI18n();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const { data: snap } = useMarkets();
  const run = async (monthly: number, cap?: number) => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !snap) return;
    const mix = mixForTarget(monthly, snap.markets, cap);
    const legs = mix.legs.map((l) => {
      const px = snap.markets.find((m) => m.x === l.x)?.xPrice;
      const sharesUi = px && px > 0 ? l.notional / px : 0;
      const couponUsd = snap.markets.find((m) => m.x === l.x)?.ask ?? snap.markets.find((m) => m.x === l.x)?.fair ?? null;
      return { x: l.x, sharesUi, couponUsd };
    });
    const { ixs, skipped } = buildAutopilot(v.vault, v.owner, legs, v.positions);
    if (!ixs.length) return "empty";
    await v.run(t("Start mix"), ixs, (sig) => receipt("autopilot", legs[0]?.x ?? "", t("Mix submitted"), sig, skipped.length ? [[t("Skipped"), skipped.join(", ")]] : []));
    return "ok";
  };
  return { run, v, w, setVisible };
}

export function AutopilotPage() {
  const { t } = useI18n();
  const { data: snap, loading, error } = useMarkets();
  const [monthly, setMonthly] = useState("200");
  const [budget, setBudget] = useState("");
  const n = Number(monthly);
  const cap = budget ? Number(budget) : undefined;
  const mix = useMemo(() => (snap && Number.isFinite(n) && n > 0 ? mixForTarget(n, snap.markets, cap && Number.isFinite(cap) ? cap : undefined) : null), [snap, n, cap]);
  const { run, v, w } = useRunMix();
  const [empty, setEmpty] = useState(false);
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const presets = [50, 100, 200, 500];
  const disabled = busy || !mix?.legs.length;
  const session = useClockSession();
  const [edge, setEdge] = useState<"loading" | "error" | "connected" | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hostname !== "127.0.0.1" && window.location.hostname !== "localhost") return;
    const q = new URLSearchParams(window.location.search).get("edge");
    if (q === "loading" || q === "error" || q === "connected") setEdge(q);
  }, []);
  const connected = w.connected || edge === "connected";
  const priceOf = (x: string) => snap?.markets.find((m) => m.x === x)?.xPrice ?? null;
  const ready = edge !== "loading" && edge !== "error" && (snap || (!loading && !error));
  const showLoading = edge === "loading" || (loading && !snap && edge !== "error");
  const showError = edge === "error" || (!loading && !!error && !snap);
  return (
    <Shell
      title="Income Autopilot"
      info={
        <>
          <p>{t("Deposit USDC and pick a monthly income target. The vault mix is built from live trailing yields and coupon prices, then buys, splits and sells the coupons.")}</p>
          <p>{t("Worst case assumes no dividend is paid this term, so every coupon expires at zero.")}</p>
        </>
      }
    >
      <div className="space-y-8">
        {showLoading && <QuietLoading />}
        {showError && <QuietError message={error || t("Markets did not respond. Try again in a moment.")} />}
        {ready && !showLoading && !showError && (
          <>
            <QuietHero monthly={Number.isFinite(n) ? n : 0} typed={monthly} onTyped={setMonthly} mix={mix} />
            {mix && mix.legs.length > 0 && <IncomeLine12 legs={mix.legs} session={session} />}
            <div className="-mt-4">
              <QuietPresets value={monthly} presets={presets} onPick={(p) => setMonthly(String(p))} />
            </div>
            {mix && mix.legs.length > 0 && <QuietFacts mix={mix} cap={budget} onCap={setBudget} />}
            {mix && mix.legs.length > 0 && <QuietMix legs={mix.legs} priceOf={priceOf} />}
            {mix && mix.legs.length > 0 && <QuietRisks mix={mix} session={session} />}
            {mix && mix.legs.length === 0 && <p className="text-[15px] text-dim">{t("No live yields to build a mix")}</p>}
          </>
        )}
        {(empty || v.tx.state === "err") && <p className="text-[14px] text-down">{empty ? t("Need shares to run") : v.tx.error}</p>}
      </div>

      {/* The page already pads for the dock; cancel the Shell padding so the last section ends just above the CTA. */}
      <div className="-mb-28 h-10 md:mb-0 md:h-6" aria-hidden />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 md:static md:inset-auto md:bottom-auto md:pointer-events-auto">
        <div className="pointer-events-none h-12 bg-gradient-to-t from-bg to-transparent md:hidden" />
        <div className="pointer-events-auto mx-auto max-w-[1440px] bg-bg px-3 pt-1 pb-[calc(7.75rem+env(safe-area-inset-bottom))] md:bg-transparent md:px-0 md:pt-2 md:pb-0">
          <motion.button
            type="button"
            disabled={(disabled || showLoading) && !showError}
            whileTap={(disabled || showLoading) && !showError ? undefined : { scale: 0.97 }}
            transition={pressSpring}
            onClick={async () => { if (showError) { window.location.reload(); return; } setEmpty(false); const r = await run(n, cap && Number.isFinite(cap) ? cap : undefined); if (r === "empty") setEmpty(true); }}
            className={`flex h-[52px] w-full items-center justify-center rounded-full bg-lime text-[16px] font-semibold text-white ${(disabled || showLoading) && !showError ? "pointer-events-none opacity-40" : ""}`}
          >
            {showError ? t("Try again") : connected ? (busy ? t("Signing") : t("Start mix")) : t("Connect wallet")}
          </motion.button>
        </div>
      </div>
    </Shell>
  );
}

export { PreIpoPage } from "./quiet/PreIpoPage";

export { CopyPage } from "./quiet/CopyPage";

export { MarginPage } from "./quiet/MarginPage";

export { StrategiesPage } from "./quiet/StrategiesPage";

export { CopilotPage } from "./quiet/CopilotPage";

export { DivPredictPage } from "./quiet/DivPredictPage";

export { LeveragePage } from "./quiet/LeveragePage";

export { LeaderboardPage } from "./quiet/LeaderboardPage";
