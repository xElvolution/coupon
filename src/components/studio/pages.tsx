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
import { HeroCard } from "@/components/ui/HeroCard";
import { MeshMark } from "@/components/ui/NetGrid";
import { ProductTile, useHubStats, usdShort, type HubItem } from "./hub";
import type { MarketSnapshot } from "@/lib/types";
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

const n = (v: number | null, one: string, many: string) => (v == null ? { v: null, k: many } : { v: String(v), k: v === 1 ? one : many });
const pctOr = (v: number | null) => (v == null || !Number.isFinite(v) ? null : `${(v * 100).toFixed(2)}%`);
function maxPct(m: MarketSnapshot[], f: (x: MarketSnapshot) => number) {
  const v = m.map(f).filter((x) => Number.isFinite(x));
  if (!v.length) return null;
  const top = Math.max(...v);
  return top > 0 ? `${(top * 100).toFixed(2)}%` : null;
}
const stocks = (m: MarketSnapshot[]) => n(m.length || null, "stock", "stocks");

const GROUPS: { title: string; items: HubItem[] }[] = [
  { title: "Liquidity", items: [
    { href: "/app/pools", title: "Liquidity Pools", icon: "layers", art: "rings", line: "Add coupons or shares with USDC and earn the swap fees.", stat: (s) => ({ v: usdShort(s.poolsTvl), k: "in the pools" }) },
    { href: "/app/farms", title: "Farms", icon: "pulse", art: "wave", line: "Stake your pool tokens and collect the dividend sweeps.", stat: (s) => n(s.farms, "farm", "farms") },
    { href: "/app/earn", title: "Earn vaults", icon: "earn", art: "donut", line: "One deposit that harvests and compounds for you.", stat: (s) => n(s.vaults, "vault", "vaults") },
    { href: "/app/coupons", title: "Fixed yield coupons", icon: "earn", art: "bars", line: "Lock a set rate on a stock's next year of dividends.", stat: (s) => ({ v: pctOr(s.fixedApy), k: "top fixed rate" }) },
    { href: "/app/perps", title: "Perps LP pool", icon: "perps", art: "candles", line: "Back the perps market and earn from trading fees.", stat: (s) => ({ v: usdShort(s.perpNav), k: "pool value" }) },
  ] },
  { title: "Earn", items: [
    { href: "/app/autopilot", title: "Income Autopilot", icon: "earn", art: "pie", line: "Pick a monthly income and get a coupon mix that pays it.", stat: (_s, m) => ({ v: pctOr(m.length ? autopilotYield(m) : null), k: "a year, blended" }) },
    { href: "/app/floor", title: "Dividend Floor", icon: "lock", art: "shield", line: "Keep upside on a stock with its dividends set aside as a floor.", stat: (_s, m) => ({ v: maxPct(m, (x) => x.trailingYield), k: "top trailing yield" }) },
    { href: "/app/preipo", title: "Pre-IPO coupons", icon: "gift", art: "spark", line: "Exposure to private companies before they list.", stat: (s) => n(s.preipoLive, "live listing", "live listings") },
    { href: "/app/copilot", title: "Stoq Copilot", icon: "spark", art: "orbit", line: "Ask in plain words and get a plan you can sign.", stat: (_s, m) => ({ v: m.length ? String(m.length) : null, k: "stocks it can plan" }) },
    { href: "/app/borrow", title: "Coupon Loans", icon: "lock", art: "link", line: "Borrow USDC against your coupons without selling them.", stat: (_s, m) => ({ v: m.length ? String(m.length) : null, k: "coupons accepted" }) },
  ] },
  { title: "Trade", items: [
    { href: "/app/strips", title: "Coupon Strips", icon: "split", art: "split", line: "Trade each future payout on its own.", stat: (_s, m) => ({ v: m.length ? String(m.reduce((a, x) => a + x.bumps.length, 0)) : null, k: "payouts on record" }) },
    { href: "/app/strategies", title: "Strategy Blocks", icon: "layers", art: "blocks", line: "Stack ready-made moves into one trade.", stat: (_s, m) => ({ v: maxPct(m, (x) => x.sinceLaunch), k: "best since launch" }) },
    { href: "/app/leverage", title: "Capped Leverage", icon: "perps", art: "gauge", line: "Leverage with a hard cap on what you can lose.", stat: (s) => n(s.perpMarkets, "live market", "live markets") },
    { href: "/app/div-predict", title: "Dividend Predict", icon: "predict", art: "dial", line: "Call the next payout and get paid if you're right.", stat: (s) => n(s.divMarkets, "open market", "open markets") },
    { href: "/app/trade/orders", title: "Order Desk", icon: "list", art: "ticket", line: "Limit, TWAP and recurring orders that fill on chain.", stat: (_s, m) => ({ v: m.length ? String(m.length) : null, k: "pairs to trade" }) },
  ] },
  { title: "Safety", items: [
    { href: "/app/margin", title: "One Margin", icon: "grid", art: "grid", line: "One balance backs every position you hold.", stat: (s) => ({ v: usdShort(s.perpNav), k: "perps pool value" }) },
    { href: "/app/proof", title: "Live Proof Board", icon: "list", art: "check", line: "Every reserve and payout, checked on chain.", stat: (s) => ({ v: usdShort(s.poolsTvl), k: "reserves shown" }) },
    { href: "/app/alerts", title: "Alerts", icon: "bell", art: "bell", line: "A ping for prices, payouts and loan health.", stat: (_s, m) => { const c = m.filter((x) => x.priceSource !== "none").length; return { v: c ? String(c) : null, k: "live price feeds" }; } },
  ] },
  { title: "Social", items: [
    { href: "/app/copy", title: "Copy a Portfolio", icon: "copy", art: "people", line: "Follow a leader's book with your own size.", stat: (s) => n(s.leaders, "leader", "leaders") },
    { href: "/app/leaderboard", title: "Holder Leaderboard", icon: "trophy", art: "podium", line: "See who holds and earns the most.", stat: () => ({ v: null, k: "top holders" }) },
    { href: "/app/competitions", title: "Competitions", icon: "spark", art: "flag", line: "Trade in a season and climb the board.", stat: () => ({ v: null, k: "this season" }) },
    { href: "/app/whats-new", title: "What's new", icon: "pulse", art: "pulse", line: "Every release, in plain words.", stat: () => ({ v: null, k: "release notes" }) },
  ] },
];

function autopilotYield(m: MarketSnapshot[]) {
  const mix = mixForTarget(1, m);
  if (!mix.legs.length) return null;
  const v = blendYield(mix.legs);
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function ProductsHub() {
  const { t } = useI18n();
  const { data: snap } = useMarkets();
  const stats = useHubStats();
  const markets = useMemo(() => snap?.markets ?? [], [snap]);
  const mix = useMemo(() => (markets.length ? mixForTarget(1, markets) : null), [markets]);
  const yld = useMemo(() => {
    if (!mix?.legs.length) return null;
    const v = blendYield(mix.legs);
    return Number.isFinite(v) && v > 0 ? v : null;
  }, [mix]);
  const legs = useMemo(() => (mix?.legs ?? []).slice().sort((a, b) => b.weight - a.weight).slice(0, 3), [mix]);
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
      <HeroCard pad="p-4 md:p-5" netClass="md:hidden">
        <div className="relative md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,340px)] md:items-center md:gap-6">
          <div className="min-w-0">
            <div className="text-[14px] text-white/60">{t("Income Autopilot")}</div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="display tab-num text-[44px] leading-none text-white md:text-[40px]">{yld != null ? (yld * 100).toFixed(2) : "\u2013"}</span>
              <span className="text-[17px] font-medium text-white/55">% {t("a year")}</span>
            </div>
            <div className="mt-1.5 text-[13.5px] leading-snug text-white/60">{t("Pick a monthly income. We build the coupon mix that pays it.")}</div>
            <motion.div whileTap={{ scale: 0.96 }} transition={pressSpring} className="mt-3.5 md:inline-block">
              <Link href="/app/autopilot" className="flex h-12 items-center justify-center gap-2 rounded-full bg-lime px-6 text-[15px] font-semibold text-[#ffffff] md:h-11">
                {t("Start with Income Autopilot")}
              </Link>
            </motion.div>
          </div>
          <div className="relative mt-4 md:mt-0">
            <span className="pointer-events-none absolute -right-3 -top-6 hidden md:block"><MeshMark size={120} opacity={0.35} /></span>
            <div className="relative rounded-[18px] border border-white/[0.08] bg-white/[0.04] p-3">
              <div className="flex items-center justify-between px-1 pb-1.5 text-[12px] text-white/55"><span>{t("Today's mix")}</span><span>{t("Weight, yield")}</span></div>
              {legs.length ? legs.map((l) => (
                <div key={l.x} className="flex items-center justify-between gap-3 rounded-[12px] px-1 py-1.5">
                  <span className="text-[14px] font-semibold text-white">{l.under}</span>
                  <span className="num flex items-center gap-3 text-[13px]">
                    <span className="h-1.5 w-16 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-white/70" style={{ width: `${Math.max(4, Math.round(l.weight * 100))}%` }} /></span>
                    <span className="w-10 text-right text-white/70">{Math.round(l.weight * 100)}%</span>
                    <span className="w-12 text-right text-white">{(l.yield * 100).toFixed(2)}%</span>
                  </span>
                </div>
              )) : <div className="px-1 py-3 text-[13px] text-white/55">{t("Reading live yields")}</div>}
            </div>
          </div>
        </div>
      </HeroCard>
      {GROUPS.map((g, gi) => (
        <section key={g.title}>
          <h2 className="mb-3 text-[19px] font-semibold tracking-[-0.02em] text-ink">{t(g.title)}</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6 lg:gap-3">
            {g.items.map((p, i) => <ProductTile key={p.href} it={p} s={stats} m={markets} t={t} i={i} n={g.items.length} delay={gi * 0.05 + i * 0.04} />)}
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
