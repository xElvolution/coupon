"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useI18n, localeOf } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { useTotals } from "@/components/ui/useTotals";
import { useStudio } from "./useStudio";
import { StudioHeader, PriceBand, Stat, Card, Cta, EmptyNote, WalletChip, usd, pct, HeroFigure, Pills, pressSpring } from "./ui";
import { Logo } from "@/components/perps/parts";
import { Segment } from "@/components/v3/ui";
import { floorFeePerShare, mixForTarget, parseIncomeIntent, cappedLeverage, haircutValue } from "@/lib/studio/math";
import { tradingOpen } from "@/lib/studio/band";
import { useMarkets } from "@/components/useMarkets";
import { useVault, type TxReceipt } from "@/components/useVault";
import { PublicKey } from "@solana/web3.js";
import FlatIcon, { type FlatName } from "@/components/v3/FlatIcon";
import { X_DECIMALS } from "@/lib/vault/sdk";
import { buildAutopilot, buildCopyBuys, buildCappedOpen, buildFloorBuy, buildSplitSell, depOf, livePerp } from "./buildTx";
import { useSparks } from "@/components/ui/kit";
import {
  AllocationBar, AutopilotError, AutopilotHero, AutopilotLoading, BudgetField,
  LegCard, PresetChips, PulseTimeline, RiskCard, ScrollCue, haptic, useClockSession,
} from "./AutopilotVisuals";
import {
  CopyEmpty, CopyError, CopyHero, CopyHeroLoading, CopyRiskCard, CopySheet, LeaderCard, LeaderCardSkeleton, aliasOf,
  type Leader, type LeaderHolding,
} from "./CopyVisuals";
import { dividendInfo } from "@/lib/dividends";
import { IncomeLine12, QuietError, QuietFacts, QuietHero, QuietLoading, QuietMix, QuietPresets, QuietRisks } from "./AutopilotQuiet";
import type { MixLeg } from "@/lib/studio/math";
import {
  FloorHero, FloorLoading, FloorNote, FloorPresets, FloorRisk, PayoutCard, SectionCue,
  SharesField, StockChips, VaultCard, floorNext, floorPayouts,
} from "./FloorVisuals";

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

function NeedData({ loading, error, ready, children }: { loading: boolean; error: string | null; ready?: boolean; children: ReactNode }) {
  const { t } = useI18n();
  if (!ready) {
    if (error) return <EmptyNote>{t("Could not load live data")}</EmptyNote>;
    return <div className="py-10 text-center text-[13px] text-dim">{t("Loading")}</div>;
  }
  return <>{children}</>;
}

function receipt(action: TxReceipt["action"], symbol: string, title: string, sig: string, lines: [string, string][] = []): TxReceipt {
  return { action, symbol, title, lines, sig, at: Date.now() };
}

const GROUPS: { title: string; items: { href: string; title: string; icon: FlatName }[] }[] = [
  { title: "Earn", items: [
    { href: "/app/autopilot", title: "Income Autopilot", icon: "earn" },
    { href: "/app/floor", title: "Dividend Floor", icon: "lock" },
    { href: "/app/preipo", title: "Pre-IPO coupons", icon: "gift" },
    { href: "/app/copilot", title: "COUPON Copilot", icon: "spark" },
  ] },
  { title: "Trade", items: [
    { href: "/app/strips", title: "Coupon Strips", icon: "split" },
    { href: "/app/strategies", title: "Strategy Blocks", icon: "layers" },
    { href: "/app/leverage", title: "Capped Leverage", icon: "perps" },
    { href: "/app/div-predict", title: "Dividend Predict", icon: "predict" },
  ] },
  { title: "Safety", items: [
    { href: "/app/guard", title: "Weekend Guard", icon: "shield" },
    { href: "/app/pricing", title: "Pyth Pricing", icon: "pulse" },
    { href: "/app/margin", title: "One Margin", icon: "grid" },
    { href: "/app/proof", title: "Live Proof Board", icon: "list" },
  ] },
  { title: "Social", items: [
    { href: "/app/copy", title: "Copy a Portfolio", icon: "copy" },
    { href: "/app/leaderboard", title: "Holder Leaderboard", icon: "trophy" },
  ] },
];

export function ProductsHub() {
  const { t } = useI18n();
  const count = GROUPS.reduce((n, g) => n + g.items.length, 0);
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
      <HeroFigure label="Tools" value={count} kind="int" />
      {GROUPS.map((g, gi) => (
        <section key={g.title}>
          <div className="mb-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-faint">{t(g.title)}</div>
          <div className="grid grid-cols-2 gap-2">
            {g.items.map((p, i) => (
              <motion.div
                key={p.href}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: gi * 0.05 + i * 0.04, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              >
                <Link href={p.href} className="group block">
                  <motion.div
                    whileTap={{ scale: 0.95 }}
                    transition={pressSpring}
                    className="card flex min-h-[108px] flex-col justify-between p-3.5 transition-colors group-hover:border-lime/40"
                  >
                    <div className="grid h-10 w-10 place-items-center rounded-2xl bg-lime/15 text-lime shadow-[0_10px_24px_-10px_rgba(200,245,96,0.85)] transition-transform duration-300 group-hover:scale-105">
                      <FlatIcon name={p.icon} size={22} />
                    </div>
                    <div className="mt-3 text-[13px] font-semibold leading-tight text-ink">{t(p.title)}</div>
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

export function GuardPage() {
  const { t, lang } = useI18n();
  const { data, loading, error } = useStudio();
  const next = data?.nextChange ? new Date(data.nextChange) : null;
  const when = next
    ? next.toLocaleString(localeOf(lang), { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : null;
  const pool = data?.perps.poolNav;
  return (
    <Shell title="Weekend Guard" info={<><p>{t("While the US cash market is closed, stock perp liquidations are paused. Crypto perps stay open.")}</p><p>{t("A wide Pyth confidence band is a second brake: liquidations already reject a print outside the program cap.")}</p></>}
      hero={<HeroFigure label="Perps pool" value={pool} kind="usd" hint={<span className={data?.guard.allowed ? "text-lime" : "text-ink"}>{t(data?.guard.allowed ? "Open" : "Paused")}{data?.sessionLabel ? ` · ${t(data.sessionLabel)}` : ""}{when ? ` · ${t("Next change")} ${when}` : ""}</span>} logos={(data?.markets ?? []).map((m) => m.under)} />}>
      <NeedData loading={loading} error={error} ready={!!data}>
        <Card><Stat k="Liquidations on record" v={data?.perps.liquidations ?? 0} /></Card>
        <div className="space-y-2">
          {(data?.markets ?? []).slice(0, 8).map((m) => (
            <Card key={m.x} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[14px] font-semibold text-ink"><Logo symbol={m.under} size={24} />{m.under}</div>
                <span className="text-[11px] font-semibold text-dim">{t(data?.guard.allowed ? "Can liquidate" : "Liq. paused")}</span>
              </div>
              <PriceBand price={m.price} conf={m.conf} publish={m.publish} status={m.status} />
            </Card>
          ))}
        </div>
      </NeedData>
    </Shell>
  );
}

export function StripsPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  const rows = useMemo(() => {
    const list = [...(data?.markets ?? [])]
      .map((m) => ({ m, px: m.poolPrice ?? m.ask ?? m.fair ?? m.bid }))
      .filter((r) => r.px != null && r.px > 0)
      .sort((a, b) => (a.m.maturity ?? a.m.nextAt ?? 0) - (b.m.maturity ?? b.m.nextAt ?? 0));
    return list;
  }, [data]);
  return (
    <Shell title="Coupon Strips" info={<p>{t("Split-off dividend coupons, sorted by payout date, with the live pool price where a pool exists.")}</p>}
      hero={<HeroFigure label="Coupons" value={rows.length} kind="int" logos={rows.map((r) => r.m.under)} hint={rows[0] && rows[0].px != null ? <span>{rows[0].m.under} {usd(rows[0].px, 3)}</span> : null} />}>
      <NeedData loading={loading} error={error} ready={!!data}>
        {rows.length === 0 && <EmptyNote>{t("No coupon markets to show")}</EmptyNote>}
        <div className="card overflow-hidden rounded-2xl">
          {rows.map(({ m, px }) => {
            const when = m.maturity ? m.maturity * 1000 : m.nextAt;
            return (
              <Link key={m.x} href={`/app/trade?x=${m.x}&side=buy&kind=d`} className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3 last:border-0 hover:bg-white/[0.03]">
                <Logo symbol={m.under} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-semibold text-ink">{m.under}</span>
                    <span className="text-[11px] text-faint">{m.x}</span>
                  </div>
                  <div className="text-[12px] text-dim">{when ? new Date(when).toLocaleDateString() : t("Date from chain")} · {t("Yield")} {pct(m.yield)}</div>
                </div>
                <div className="text-right">
                  <div className="num text-[14px] font-semibold text-ink">{usd(px, 3)}</div>
                  <div className="text-[11px] text-faint">{m.hasPool ? t("Pool") : t("Fair")}</div>
                </div>
              </Link>
            );
          })}
        </div>
      </NeedData>
      <Cta href="/app/trade">{t("Trade a coupon")}</Cta>
    </Shell>
  );
}

export function FloorPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  const { data: snap, loading: mLoading } = useMarkets();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const [sym, setSym] = useState("SPYx");
  const [floor, setFloor] = useState("0.20");
  const [shares, setShares] = useState("1");
  const m = snap?.markets.find((x) => x.x === sym);
  const floorN = Number(floor);
  const sharesN = Number(shares);
  const quote = m && Number.isFinite(floorN) && floorN > 0 ? floorFeePerShare(m, floorN) : null;
  const total = quote && Number.isFinite(sharesN) && sharesN > 0 ? quote.fee * sharesN : null;
  const reserves = data?.floor.reservesUsdc;
  const canPay = (reserves ?? 0) > 0 && total != null && total > 0 && (reserves ?? 0) >= total;
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const session = useClockSession();
  const [edge, setEdge] = useState<"loading" | "error" | "connected" | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hostname !== "127.0.0.1" && window.location.hostname !== "localhost") return;
    const q = new URLSearchParams(window.location.search).get("edge");
    if (q === "loading" || q === "error" || q === "connected") setEdge(q);
  }, []);
  const connected = w.connected || edge === "connected";
  const studioM = data?.markets.find((x) => x.x === sym);
  const under = studioM?.under ?? m?.under ?? sym.replace(/x$/, "");
  const payouts = useMemo(() => floorPayouts(m), [m]);
  const fN = Number.isFinite(floorN) && floorN > 0 ? floorN : 0;
  const sN = Number.isFinite(sharesN) && sharesN > 0 ? sharesN : 0;
  const top = Math.max(fN, ...payouts.map((p) => p.perShare), 0.01) * 1.22;
  const next = studioM?.nextAt ? { at: studioM.nextAt, kind: studioM.nextKind } : floorNext(m);
  const stockItems = (data?.markets.length ? data.markets : snap?.markets ?? []).map((x) => ({ id: x.x, under: x.under }));
  const disabled = busy || (connected && !canPay);
  const lock = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !quote || !canPay || !Number.isFinite(sharesN)) return;
    const usdc = new PublicKey(v.vault.dep.usdcMint);
    const maturity = (data?.markets.find((x) => x.x === sym)?.maturity) || Math.floor(Date.now() / 1000) + 90 * 86400;
    const ixs = buildFloorBuy(v.owner, usdc, sym, floorN, sharesN, total ?? quote.fee, maturity);
    await v.run(t("Lock floor"), ixs, (sig) => receipt("floor", sym, t("Floor locked"), sig, [[t("Fee"), usd(total)], [t("Shares to cover"), String(sharesN)]]));
  };
  const showLoading = edge === "loading" || (((loading && !data) || (mLoading && !snap)) && edge !== "error");
  const showError = edge === "error" || (!loading && !!error && !data);
  const ready = !showLoading && !showError && !!data;
  return (
    <Shell
      title="Dividend Floor"
      info={
        <>
          <p>{t("Pay a fee, locked from an onchain USDC vault, to set a minimum dividend per share. If the next payout is below the floor, the vault pays the difference.")}</p>
          <p>{t("The fee is the historical shortfall of that floor, plus a 10% buffer. Past payouts come from the xStock multiplier steps, valued at today's price. The vault balance is read from the chain.")}</p>
        </>
      }
    >
      <div>
        {showLoading && <FloorLoading />}
        {showError && <FloorNote title={t("Could not load live data")} message={error || t("Markets did not respond. Try again in a moment.")} />}
        {ready && (
          <FloorHero
            under={under}
            name={studioM?.name ?? m?.name ?? ""}
            floor={fN}
            typed={floor}
            onTyped={setFloor}
            payouts={payouts}
            quote={quote}
            shares={sN}
            total={total}
            next={next}
            session={session}
          />
        )}

        {ready && (
          <>
            <div className="mt-6">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-dim">{t("Stock")}</div>
              <StockChips value={sym} items={stockItems} onPick={setSym} />
            </div>
            <div className="mt-5">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-dim">{t("Floor per share")}</div>
              <FloorPresets value={floor} presets={[0.1, 0.2, 0.5, 1]} onPick={(p) => setFloor(p.toFixed(2))} />
            </div>
            <div className="mt-5">
              <SharesField value={shares} onChange={setShares} x={sym} />
            </div>

            <div className="mt-4"><SectionCue label={t("Proof")} /></div>

            <div className="mt-5 space-y-3">
              <VaultCard reserves={reserves} address={data?.floor.address} href={data?.floor.href} maxPayout={fN * sN} index={0} />
              {[...payouts].reverse().map((p, i) => (
                <PayoutCard key={p.at} under={under} payout={p} floor={fN} shares={sN} top={top} index={i + 1} />
              ))}
              <FloorRisk total={total} reserves={reserves} estimated={next?.kind === "estimated"} session={session} />
            </div>
            {v.tx.state === "err" && v.tx.error && <div className="mt-4"><FloorNote title={t("Transaction failed")} message={v.tx.error} /></div>}
          </>
        )}
      </div>

      {/* Spacer equals the fade + CTA + dock so the last card can scroll fully into view. */}
      <div className="-mb-28 h-[12.5rem] md:mb-0 md:h-6" aria-hidden />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 md:static md:inset-auto md:bottom-auto md:pointer-events-auto">
        <div className="pointer-events-none h-16 bg-gradient-to-t from-bg via-bg/80 to-transparent md:hidden" />
        <div className="pointer-events-auto mx-auto max-w-[1440px] bg-bg px-3 pt-1 pb-[calc(7.75rem+env(safe-area-inset-bottom))] md:bg-transparent md:px-0 md:pt-2 md:pb-0">
          {connected && !busy && !canPay && ready && (
            <div className="mb-2 text-center text-[11px] font-semibold text-dim">{total == null ? t("Set a floor and shares") : t("Vault reserves too low")}</div>
          )}
          <motion.button
            type="button"
            disabled={disabled}
            whileTap={disabled ? undefined : { scale: 0.95 }}
            transition={pressSpring}
            onClick={lock}
            className={`btn btn-lime ap-cta flex h-12 w-full items-center justify-center text-[14px] font-semibold ${disabled ? "pointer-events-none opacity-40" : ""}`}
          >
            {connected ? (busy ? t("Signing") : t("Lock floor")) : t("Connect wallet")}
          </motion.button>
        </div>
      </div>
    </Shell>
  );
}

export function ProofPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  return (
    <Shell title="Live Proof Board" info={<p>{t("Vault reserves, plus every dividend, exercise, liquidation and Predict settlement we can read, each linked to its Solana transaction.")}</p>}
      hero={<HeroFigure label="Pool reserves" value={data?.vault.reservesUsdc} hint={data?.perps.poolNav != null && Number.isFinite(data.perps.poolNav) ? <span>{t("Perps pool")} {usd(data.perps.poolNav)}</span> : null} />}>
      <NeedData loading={loading} error={error} ready={!!data}>
        {!data?.proofs.length && <EmptyNote>{t("No transactions to list yet")}</EmptyNote>}
        <div className="card overflow-hidden rounded-2xl">
          {(data?.proofs ?? []).map((p) => (
            <a key={p.sig} href={p.href} target="_blank" rel="noreferrer" className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3 last:border-0 hover:bg-white/[0.03]">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-ink">{p.label}</div>
                <div className="text-[11px] text-faint">{p.ts ? new Date(p.ts).toLocaleString() : ""} · {p.kind}</div>
              </div>
              <span className="text-faint">›</span>
            </a>
          ))}
        </div>
      </NeedData>
    </Shell>
  );
}

export function PricingPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  const wide = (data?.markets ?? []).filter((m) => m.status === "wide" || m.status === "paused").length;
  const featured = (data?.markets ?? []).find((m) => m.price != null && Number.isFinite(m.price));
  return (
    <Shell title="Pyth Pricing" info={<p>{t("Every ticket reads the Pyth price, its confidence band and the last publish time. Trading widens when the band is above 0.5%, and pauses above 1.5% or when the print is too old.")}</p>}
      hero={<HeroFigure label={featured?.under ?? "Pyth Pricing"} value={featured?.price ?? null} logos={(data?.markets ?? []).map((m) => m.x)} hint={wide > 0 ? <span>{wide} {t("Markets with a wide band")}</span> : t("Trading open")} />}>
      <NeedData loading={loading} error={error} ready={!!data}>
        {(data?.markets ?? []).map((m) => (
          <Card key={m.x} className="py-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2"><Logo symbol={m.under} size={24} /><span className="text-[14px] font-semibold text-ink">{m.under}</span></span>
              <span className="text-[11px] text-faint">{tradingOpen(m.status) ? t("Trading open") : t("Trading paused")}</span>
            </div>
            <PriceBand price={m.price} conf={m.conf} publish={m.publish} status={m.status} />
          </Card>
        ))}
      </NeedData>
    </Shell>
  );
}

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
  const sparks = useSparks();
  const session = useClockSession();
  const [edge, setEdge] = useState<"loading" | "error" | "connected" | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hostname !== "127.0.0.1" && window.location.hostname !== "localhost") return;
    const q = new URLSearchParams(window.location.search).get("edge");
    if (q === "loading" || q === "error" || q === "connected") setEdge(q);
  }, []);
  const connected = w.connected || edge === "connected";
  const sparkOf = (leg: { x: string; under: string }) => {
    const row = sparks[leg.x] ?? sparks[leg.under] ?? sparks[`${leg.under}x`];
    return row?.closes && row.closes.length >= 2 ? row.closes : undefined;
  };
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
            className={`flex h-[52px] w-full items-center justify-center rounded-full bg-lime text-[16px] font-semibold text-bg ${(disabled || showLoading) && !showError ? "pointer-events-none opacity-40" : ""}`}
          >
            {showError ? t("Try again") : connected ? (busy ? t("Signing") : t("Start mix")) : t("Connect wallet")}
          </motion.button>
        </div>
      </div>
    </Shell>
  );
}

export function PreIpoPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  return (
    <Shell title="Pre-IPO coupons" info={<p>{t("Official PreStocks mints on Solana. Prices come from Jupiter. A coupon or floor only appears when the mint itself books a multiplier on chain.")}</p>}
      hero={<HeroFigure label={((data?.preipo ?? []).find((p) => p.price != null && Number.isFinite(p.price))?.name) || "Pre-IPO"} value={(data?.preipo ?? []).find((p) => p.price != null && Number.isFinite(p.price))?.price ?? null} />}>
      <NeedData loading={loading} error={error} ready={!!data}>
        {(data?.preipo ?? []).map((p) => (
          <Card key={p.mint}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[15px] font-semibold text-ink">{p.name}</div>
                <div className="text-[11px] text-faint">{p.symbol} · {p.sector}</div>
              </div>
              <div className="num text-[18px] font-semibold text-ink">{usd(p.price)}</div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Stat k="Multiplier" v={p.multiplier != null ? p.multiplier.toFixed(6) : t("None booked")} />
              <Stat k="Onchain yield" v={p.yield != null ? pct(p.yield) : "-"} />
            </div>
            <a href={`https://solscan.io/token/${p.mint}`} target="_blank" rel="noreferrer" className="mt-2 block truncate text-[11px] text-faint">{p.mint}</a>
          </Card>
        ))}
      </NeedData>
      <Cta href="/app/floor">{t("Open a floor")}</Cta>
    </Shell>
  );
}

export function CopyPage() {
  const { t } = useI18n();
  const { data, error } = useStudio();
  const { data: snap } = useMarkets();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const sparks = useSparks();
  const session = useClockSession();
  const [pick, setPick] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [amount, setAmount] = useState("100");
  const [edge, setEdge] = useState<"loading" | "error" | "connected" | "empty" | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hostname !== "127.0.0.1" && window.location.hostname !== "localhost") return;
    const q = new URLSearchParams(window.location.search).get("edge");
    if (q === "loading" || q === "error" || q === "connected" || q === "empty") setEdge(q);
  }, []);
  const connected = w.connected || edge === "connected";
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";

  // Live quote per token: the studio read first, the market snapshot as a fallback while the studio warms up.
  const quote = useMemo(() => {
    const out = new Map<string, { under: string; name: string; price: number | null; yield: number; cpx: number; fair: number | null; nextAt: number | null; cadenceDays: number | null }>();
    const xs = new Set<string>([...(data?.markets ?? []).map((m) => m.x), ...(snap?.markets ?? []).map((m) => m.x)]);
    for (const x of xs) {
      const mk = data?.markets.find((m) => m.x === x);
      const sm = snap?.markets.find((m) => m.x === x);
      const info = sm ? dividendInfo(sm) : null;
      const price = mk?.price ?? sm?.xPrice ?? null;
      const yld = mk && mk.yield > 0 ? mk.yield : info?.yield ?? 0;
      out.set(x, {
        under: mk?.under ?? sm?.under ?? x.replace(/x$/, ""),
        name: mk?.name ?? sm?.name ?? x,
        price,
        yield: yld,
        cpx: mk?.poolPrice ?? mk?.ask ?? mk?.fair ?? sm?.ask ?? sm?.fair ?? 0,
        fair: mk?.fair ?? sm?.fair ?? null,
        nextAt: mk?.nextAt ?? info?.next?.at ?? null,
        cadenceDays: info?.cadenceDays ?? null,
      });
    }
    return out;
  }, [data, snap]);
  const priced = [...quote.values()].some((q) => q.price != null && q.cpx > 0);

  const leaders = useMemo<Leader[]>(() => {
    if (!data || !priced) return [];
    return data.holders.map((row, i) => {
      const holds: LeaderHolding[] = [];
      for (const s of row.symbols) {
        const q = quote.get(s.x);
        if (!(s.coupons > 0) || !q || !(q.cpx > 0)) continue;
        const perShareYear = q.price != null && q.yield > 0 ? q.price * q.yield : 0;
        holds.push({ x: s.x, under: q.under, coupons: s.coupons, shares: s.shares, cpx: q.cpx, cost: s.coupons * q.cpx, monthly: (s.coupons * perShareYear) / 12 });
      }
      holds.sort((a, b) => b.cost - a.cost);
      const book = holds.reduce((n, h) => n + h.cost, 0);
      const monthly = holds.reduce((n, h) => n + h.monthly, 0);
      const legs: MixLeg[] = holds.map((h) => {
        const q = quote.get(h.x);
        return {
          x: h.x, under: h.under, name: q?.name ?? h.under, weight: book > 0 ? h.cost / book : 0,
          notional: h.coupons * (q?.price ?? 0), couponCost: h.cost, monthly: h.monthly, yield: q?.yield ?? 0,
          nextAt: q?.nextAt ?? null, cadenceDays: q?.cadenceDays ?? null,
        };
      });
      // 7d line of what they hold: each stock's closes, weighted by the live value of their coupons and shares.
      const parts = row.symbols.map((s) => {
        const q = quote.get(s.x);
        const spx = q?.price != null && q.fair != null ? Math.max(0, q.price - q.fair) : 0;
        const closes = sparks[s.x]?.closes ?? [];
        return { value: s.coupons * (q?.cpx ?? 0) + s.shares * spx, closes };
      }).filter((p) => p.value > 0 && p.closes.length >= 2);
      let spark: number[] | undefined;
      let change7d: number | null = null;
      if (parts.length) {
        const n = Math.min(...parts.map((p) => p.closes.length));
        const total = parts.reduce((s, p) => s + p.value, 0);
        spark = Array.from({ length: n }, (_, k) => parts.reduce((s, p) => {
          const c = p.closes.slice(-n);
          return s + (p.value / total) * (c[k] / c[n - 1]);
        }, 0));
        change7d = spark[n - 1] / spark[0] - 1;
      }
      const id = aliasOf(row.wallet);
      return { wallet: row.wallet, alias: id.alias, handle: id.handle, rank: i + 1, holdings: row.couponsUsd + row.sharesUsd, book, monthly, payout12: monthly * 12, holds, legs, spark, change7d };
    }).filter((l) => l.holds.length > 0);
  }, [data, priced, quote, sparks]);

  const shown = edge === "empty" ? [] : leaders;
  const isLoading = edge === "loading" || (edge !== "error" && !error && (!data || (!priced && data.holders.length > 0)));
  const isError = edge === "error" || (!isLoading && !!error && !data);
  const h = isLoading || isError ? null : shown.find((x) => x.wallet === pick) ?? shown[0] ?? null;

  const copy = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !h) return;
    const usdcIn = Number(amount);
    if (!(usdcIn > 0) || !(h.book > 0)) return;
    const scale = usdcIn / h.book;
    const legs = h.holds.flatMap((s) => {
      const out: { x: string; usdc: number; side: "d" | "p"; minOut: number }[] = [];
      if (s.coupons > 0 && s.cpx > 0) out.push({ x: s.x, usdc: s.coupons * s.cpx * scale, side: "d", minOut: s.coupons * scale * 0.99 });
      return out;
    });
    const ixs = buildCopyBuys(v.vault, v.owner, legs);
    if (!ixs.length) return;
    const sig = await v.run(t("Copy mix"), ixs, (s) => receipt("copy", h.holds[0]?.x ?? "", t("Copy submitted"), s, [[t("Copied"), h.alias], [t("Max loss"), usd(usdcIn)]]));
    if (sig) setSheet(false);
  };

  return (
    <Shell
      title="Copy a Portfolio"
      info={
        <>
          <p>{t("Leaders are the largest coupon and share holders, read live from the vault mints. Names are generated from each wallet.")}</p>
          <p>{t("Copy buys the same coupon mix, scaled to your amount. Coupons can expire at zero if no dividend is paid.")}</p>
        </>
      }
    >
      <div>
        {isLoading && <CopyHeroLoading />}
        {isError && <CopyError message={t("Leader wallets did not respond. Retrying in a moment.")} />}
        {!isLoading && !isError && h && <CopyHero leader={h} total={shown.length} session={session} />}
        {!isLoading && !isError && !h && <CopyEmpty />}

        {!isError && (
          <div className="mt-7">
            {(isLoading || shown.length > 0) && (
              <div className="mb-2.5 flex items-baseline justify-between">
                <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-dim">{t("Leaders")}</div>
                {!isLoading && <div className="text-[11px] font-semibold text-dim">{shown.length} {t("live")}</div>}
              </div>
            )}
            <div className="space-y-3">
              {isLoading && [0, 1].map((i) => <LeaderCardSkeleton key={i} />)}
              {!isLoading && shown.map((l, i) => (
                <LeaderCard
                  key={l.wallet}
                  leader={l}
                  index={i}
                  active={h?.wallet === l.wallet}
                  onView={() => { haptic(10); setPick(l.wallet); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  onCopy={() => { setPick(l.wallet); setSheet(true); }}
                />
              ))}
              {!isLoading && h && <CopyRiskCard alias={h.alias} session={session} />}
            </div>
          </div>
        )}
      </div>

      {h && (
        <CopySheet
          leader={h}
          open={sheet}
          onClose={() => setSheet(false)}
          typed={amount}
          onTyped={setAmount}
          presets={[50, 100, 250]}
          connected={connected}
          busy={busy}
          error={v.tx.state === "err" ? v.tx.error ?? null : null}
          onConfirm={copy}
        />
      )}

      {/* The page already pads for the dock; cancel the Shell padding so the risk card ends just above the CTA. */}
      <div className="-mb-28 h-10 md:mb-0 md:h-6" aria-hidden />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 md:static md:inset-auto md:bottom-auto md:pointer-events-auto">
        <div className="pointer-events-none h-16 bg-gradient-to-t from-bg via-bg/80 to-transparent md:hidden" />
        <div className="pointer-events-auto mx-auto max-w-[1440px] bg-bg px-3 pt-1 pb-[calc(7.75rem+env(safe-area-inset-bottom))] md:bg-transparent md:px-0 md:pt-2 md:pb-0">
          {!isLoading && !isError && !h ? (
            <Link href="/app/autopilot" className="btn btn-lime ap-cta flex h-12 w-full items-center justify-center text-[14px] font-semibold">
              {t("Build your own mix")}
            </Link>
          ) : (
            <motion.button
              type="button"
              disabled={isLoading}
              whileTap={isLoading ? undefined : { scale: 0.95 }}
              transition={pressSpring}
              onClick={() => { haptic(14); if (isError) window.location.reload(); else setSheet(true); }}
              className={`btn btn-lime ap-cta flex h-12 w-full items-center justify-center gap-2 text-[14px] font-semibold ${isLoading ? "pointer-events-none opacity-40" : ""}`}
            >
              {isError ? t("Try again") : h ? <>{t("Copy")} {h.alias}</> : t("Loading")}
            </motion.button>
          )}
        </div>
      </div>
    </Shell>
  );
}

export function MarginPage() {
  const { t } = useI18n();
  const totals = useTotals();
  const { data } = useStudio();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const equity = totals.total ?? 0;
  const buying =
    haircutValue("usdc", totals.cash ?? 0) +
    haircutValue("share", totals.vaultHold ?? 0) +
    haircutValue("coupon", totals.couponValue ?? 0) +
    haircutValue("perp", totals.perpEquity ?? 0) +
    haircutValue("predict", totals.predValue ?? 0);
  const pool = data?.perps.poolNav;
  return (
    <Shell title="One Margin" info={<><p>{t("Shares, coupons, perps equity and Predict positions are valued together. Haircuts: stocks 95%, shares 90%, coupons 70%, Predict 80%.")}</p><p>{t("Posting non-USDC as perps margin uses the same account. Max loss on isolated perps stays the collateral you add.")}</p></>}
      hero={<HeroFigure label="Account equity" value={equity} hint={<span>{t("Buying power")} {usd(buying)}</span>} />}>
      {pool != null && Number.isFinite(pool) && <Card><Stat k="Perps pool" v={usd(pool)} /></Card>}
      <Cta href={w.connected ? "/app/perps" : undefined} onClick={() => { if (!w.connected) setVisible(true); }}>
        {w.connected ? t("Add collateral") : t("Connect wallet")}
      </Cta>
    </Shell>
  );
}

export function StrategiesPage() {
  const { t } = useI18n();
  const { data } = useStudio();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const [sym, setSym] = useState("SPYx");
  const m = data?.markets.find((x) => x.x === sym);
  const hedge = livePerp(sym);
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const [need, setNeed] = useState(false);
  const run = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.vault || !v.owner || !m) return;
    const dep = depOf(v.vault, sym);
    const held = Number(v.positions[sym]?.x ?? 0n) / 10 ** X_DECIMALS;
    const use = Math.min(1, held);
    if (!dep || use <= 0) { setNeed(true); return; }
    setNeed(false);
    const couponUsd = m.poolPrice ?? m.bid ?? m.ask ?? m.fair ?? null;
    const ixs = buildSplitSell(v.vault, v.owner, dep, use, couponUsd);
    if (!ixs.length) { setNeed(true); return; }
    await v.run(t("Run strategy"), ixs, (sig) => receipt("strategy", sym, t("Strategy submitted"), sig));
  };
  return (
    <Shell title="Strategy Blocks" info={<p>{t("Stack a split, a coupon sale and a short perp hedge into one run. Each leg uses the live vault or perps program. You sign once.")}</p>}
      hero={<HeroFigure label="Sell coupon" value={m?.poolPrice ?? m?.bid ?? m?.ask ?? m?.fair ?? null} digits={3} logos={m ? [m.under] : (data?.markets ?? []).map((x) => x.under)} />}>
      <Card>
        <div className="text-[11px] text-faint">{t("Stock")}</div>
        <div className="mt-2">
          <Pills value={sym} onChange={setSym} items={(data?.markets ?? []).map((x) => ({ id: x.x, label: x.under, logo: x.under }))} />
        </div>
        <ol className="mt-4 space-y-2 text-[13px] text-ink">
          <li>1. {t("Split")} {m?.x ?? ""}</li>
          <li>2. {t("Sell coupon")} {m?.poolPrice != null ? usd(m.poolPrice, 3) : m?.bid != null && m.bid > 0 ? usd(m.bid, 3) : ""}</li>
          {hedge ? <li>3. {t("Hedge with a short perp")}</li> : null}
        </ol>
        {m && <div className="mt-3"><PriceBand price={m.price} conf={m.conf} publish={m.publish} status={m.status} /></div>}
        {m && !tradingOpen(m.status) && <div className="mt-2 text-[12px] text-warn">{t("Trading paused until the Pyth band tightens.")}</div>}
      </Card>
      {(need || v.tx.state === "err") && <EmptyNote>{need ? t("Need shares to run") : v.tx.error}</EmptyNote>}
      <Cta onClick={run} disabled={busy || (w.connected && !!m && !tradingOpen(m.status))}>
        {w.connected ? (busy ? t("Signing") : t("Run strategy")) : t("Connect wallet")}
      </Cta>
    </Shell>
  );
}

export function CopilotPage() {
  const { t } = useI18n();
  const { data: snap } = useMarkets();
  const [q, setQ] = useState("I want $200 a month safely");
  const parsed = parseIncomeIntent(q);
  const mix = snap && parsed ? mixForTarget(parsed.monthly, snap.markets) : null;
  const { run, v, w } = useRunMix();
  const [empty, setEmpty] = useState(false);
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  return (
    <Shell title="COUPON Copilot" info={<><p>{t("Describe a monthly income. Copilot builds a coupon mix from live yields and shows the worst case before you sign.")}</p><p>{t("Worst case assumes no dividend is paid this term, so every coupon expires at zero.")}</p></>}
      hero={<HeroFigure label="Monthly target" value={parsed?.monthly ?? null} logos={mix?.legs.map((l) => l.under)} />}>
      <Card>
        <label className="text-[11px] text-faint">{t("Your target")}</label>
        <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={3} className="mt-1 w-full resize-none rounded-xl border border-white/[0.08] bg-transparent px-3 py-2 text-[14px] text-ink" />
      </Card>
      {parsed && mix && mix.legs.length > 0 && (
        <Card>
          <div className="grid grid-cols-2 gap-3">
            <Stat k="Monthly target" v={usd(parsed.monthly)} />
            <Stat k="Coupon cost" v={usd(mix.couponCost)} lime />
            <Stat k="Est. monthly" v={usd(mix.monthly)} />
            <Stat k="Worst case" v={usd(mix.worstCase)} />
          </div>
          <div className="mt-3 space-y-2">
            {mix.legs.map((l) => (
              <div key={l.x} className="flex justify-between text-[13px]">
                <span className="flex items-center gap-2 text-ink"><Logo symbol={l.under} size={20} />{l.under}</span>
                <span className="num text-dim">{usd(l.couponCost)} · {pct(l.yield)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
      {parsed && mix && mix.legs.length === 0 && <EmptyNote>{t("No live yields to build a mix")}</EmptyNote>}
      {!parsed && q.trim() && <EmptyNote>{t("Add a dollar amount, for example $200 a month")}</EmptyNote>}
      {(empty || v.tx.state === "err") && <EmptyNote>{empty ? t("Need shares to run") : v.tx.error}</EmptyNote>}
      <Cta disabled={busy || !mix || !mix.legs.length} onClick={async () => { if (!parsed) return; setEmpty(false); const r = await run(parsed.monthly); if (r === "empty") setEmpty(true); }}>
        {w.connected ? (busy ? t("Signing") : t("Review and sign")) : t("Connect wallet")}
      </Cta>
    </Shell>
  );
}

export function DivPredictPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  const live = data?.dividendMarkets ?? [];
  const featured = live.find((m) => !m.resolved && m.yes != null) ?? live.find((m) => m.yes != null);
  const yesCents = featured?.yes != null ? Math.round(featured.yes * 100) : null;
  const raises = (data?.markets ?? []).map((m) => ({
    x: m.x,
    under: m.under,
    question: t("Will {symbol} raise its dividend?").replace("{symbol}", m.under),
    last: m.lastPct,
    prior: m.priorPct,
  }));
  return (
    <Shell title="Dividend Predict" info={<p>{t("These markets settle against the real Token-2022 multiplier. A raise resolves YES if the next booked payout is larger than the last one.")}</p>}
      hero={<HeroFigure label="Yes" value={yesCents ?? live.length} kind="int" suffix={yesCents != null ? "¢" : undefined} hint={<span>{live.length} {t("Open markets")}</span>} logos={raises.map((r) => r.x)} />}>
      <NeedData loading={loading} error={error} ready={!!data}>
        <div className="text-[12px] font-semibold text-faint">{t("Open markets")}</div>
        {live.length === 0 && <EmptyNote>{t("No open dividend markets")}</EmptyNote>}
        <div className="card overflow-hidden rounded-2xl">
          {live.map((m) => (
            <Link key={m.market} href={m.href} className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3 last:border-0 hover:bg-white/[0.03]">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium leading-snug text-ink">{m.question}</div>
                <div className="text-[11px] text-faint">{m.resolved ? t("Settled") : new Date(m.endTs * 1000).toLocaleDateString()}</div>
              </div>
              <div className="num rounded-md bg-lime/15 px-2 py-1 text-[12px] font-semibold text-lime">{m.yes == null ? "-" : `${Math.round(m.yes * 100)}¢`}</div>
            </Link>
          ))}
        </div>
        <div className="pt-2 text-[12px] font-semibold text-faint">{t("Raise questions")}</div>
        {raises.map((r) => (
          <Card key={r.x} className="py-3">
            <div className="flex items-center gap-2 text-[13px] font-medium text-ink"><Logo symbol={r.under} size={22} />{r.question}</div>
            <div className="mt-1 text-[12px] text-dim">{t("Last payout")} {r.last != null ? pct(r.last) : "-"} · {t("Prior")} {r.prior != null ? pct(r.prior) : "-"}</div>
          </Card>
        ))}
      </NeedData>
      <Cta href="/app/predictions">{t("Open Predict")}</Cta>
    </Shell>
  );
}

export function LeveragePage() {
  const { t } = useI18n();
  const { data } = useStudio();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const live = data?.perps.markets ?? [];
  const [sym, setSym] = useState(live[0]?.symbol ?? "SOL");
  const [margin, setMargin] = useState("100");
  const [lev, setLev] = useState(3);
  const listed = live.length ? live.map((x) => x.symbol) : ["SOL"];
  const m = data?.markets.find((x) => x.x === sym);
  const liveM = data?.perps.markets.find((x) => x.symbol === sym);
  const mid = m?.price ?? liveM?.price ?? 0;
  const conf = m?.conf ?? liveM?.conf ?? null;
  const pub = m?.publish ?? liveM?.publish ?? null;
  const status = m?.status ?? (mid > 0 ? "live" : "paused");
  const q = Number.isFinite(Number(margin)) ? cappedLeverage(Number(margin), lev, m?.yield ?? 0) : null;
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const [noMarket, setNoMarket] = useState(false);
  const open = async () => {
    if (!w.connected) { setVisible(true); return; }
    if (!v.owner || !q) return;
    const mid = m?.price ?? 0;
    const ixs = buildCappedOpen(v.owner, sym, Number(margin), lev, mid, conf);
    if (!ixs) { setNoMarket(true); return; }
    setNoMarket(false);
    await v.run(t("Open position"), ixs, (sig) => receipt("leverage", sym, t("Position opened"), sig, [[t("Max loss"), usd(q.maxLoss)], [t("Exposure"), usd(q.notional)]]));
  };
  return (
    <Shell title="Capped Leverage" info={<p>{t("One tap, up to 5x. Max loss equals the USDC you post. Coupon income on the same name can refill that margin over time.")}</p>}
      hero={<HeroFigure label="Exposure" value={q?.notional ?? null} hint={q ? <span>{t("Max loss")} {usd(q.maxLoss)}</span> : null} logos={[sym.replace(/x$/, "")]} />}>
      <Card>
        <Pills value={sym} onChange={setSym} items={listed.map((x) => ({ id: x, label: x.replace(/x$/, ""), logo: x.replace(/x$/, "") }))} />
        <label className="mt-4 block text-[11px] text-faint">{t("Margin")}</label>
        <input value={margin} onChange={(e) => setMargin(e.target.value)} inputMode="decimal" className="mt-1 h-12 w-full rounded-xl border border-white/[0.08] bg-transparent px-3 num text-[22px] text-ink" />
        <div className="mt-3 flex gap-1.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <motion.button type="button" key={n} whileTap={{ scale: 0.95 }} transition={pressSpring} onClick={() => setLev(n)} className={`h-10 flex-1 rounded-full text-[13px] font-semibold ${lev === n ? "bg-lime text-bg shadow-[0_8px_20px_-8px_rgba(200,245,96,0.85)]" : "bg-white/[0.05] text-dim"}`}>{n}x</motion.button>
          ))}
        </div>
        {q && (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Stat k="Max loss" v={usd(q.maxLoss)} lime />
            <Stat k="Months to refill 10%" v={q.monthsToRefill10 != null ? q.monthsToRefill10.toFixed(1) : "-"} />
          </div>
        )}
        {mid > 0 && <div className="mt-3"><PriceBand price={mid} conf={conf} publish={pub} status={status} /></div>}
      </Card>
      {(noMarket || v.tx.state === "err") && <EmptyNote>{noMarket ? t("No live perp for this name") : v.tx.error}</EmptyNote>}
      <Cta onClick={open} disabled={busy || (w.connected && mid > 0 && !tradingOpen(status))}>
        {w.connected ? (busy ? t("Signing") : t("Open position")) : t("Connect wallet")}
      </Cta>
    </Shell>
  );
}

export function LeaderboardPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  const [tab, setTab] = useState<"holders" | "predictors">("holders");
  const w = useWallet();
  const mine = w.publicKey?.toBase58();
  const myHolder = (data?.holders ?? []).find((h) => h.wallet === mine);
  const share = async () => {
    if (!myHolder) return;
    const c = document.createElement("canvas");
    c.width = 1080; c.height = 1080;
    const g = c.getContext("2d");
    if (!g) return;
    g.fillStyle = "#07090c"; g.fillRect(0, 0, 1080, 1080);
    g.fillStyle = "#c8f560"; g.font = "700 64px ui-sans-serif, system-ui";
    g.fillText("COUPON", 80, 160);
    g.fillStyle = "#f3f5ef"; g.font = "600 48px ui-sans-serif, system-ui";
    g.fillText(t("My book"), 80, 280);
    g.font = "700 96px ui-sans-serif, system-ui";
    g.fillText(usd(myHolder.couponsUsd + myHolder.sharesUsd), 80, 420);
    g.fillStyle = "#9aa195"; g.font = "400 32px ui-sans-serif, system-ui";
    g.fillText(`${myHolder.wallet.slice(0, 4)}…${myHolder.wallet.slice(-4)}`, 80, 500);
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = "coupon-pnl.png";
    a.click();
  };
  return (
    <Shell title="Holder Leaderboard" info={<p>{t("Public ranking of coupon and share holders, plus predictors scored on resolved markets. Cards use only your own onchain book.")}</p>}
      hero={<HeroFigure label={tab === "holders" ? (myHolder ? "My book" : "Top book") : "Predictors"} value={tab === "holders" ? (myHolder ? myHolder.couponsUsd + myHolder.sharesUsd : data?.holders[0] ? data.holders[0].couponsUsd + data.holders[0].sharesUsd : null) : (data?.predictors.length ?? null)} kind={tab === "holders" ? "usd" : "int"} />}>
      <Segment id="lb" value={tab} onChange={setTab} items={[["holders", t("Holders")], ["predictors", t("Predictors")]] as const} />
      <NeedData loading={loading} error={error} ready={!!data}>
        {tab === "holders" && !(data?.holders.length) && <EmptyNote>{t("No holders to rank yet")}</EmptyNote>}
        {tab === "predictors" && !(data?.predictors.length) && <EmptyNote>{t("No settled Predict trades to rank yet")}</EmptyNote>}
        <div className="card overflow-hidden rounded-2xl">
          {tab === "holders" && (data?.holders ?? []).map((h, i) => (
            <div key={h.wallet} className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3 last:border-0">
              <div className="num w-6 text-[13px] text-faint">{i + 1}</div>
              <div className="min-w-0 flex-1"><WalletChip addr={h.wallet} /></div>
              <div className="num text-[13px] font-semibold text-ink">{usd(h.couponsUsd + h.sharesUsd)}</div>
            </div>
          ))}
          {tab === "predictors" && (data?.predictors ?? []).map((h, i) => (
            <div key={h.wallet} className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3 last:border-0">
              <div className="num w-6 text-[13px] text-faint">{i + 1}</div>
              <div className="min-w-0 flex-1">
                <WalletChip addr={h.wallet} />
                <div className="text-[11px] text-faint">{h.correct}/{h.resolved} {t("correct")}</div>
              </div>
            </div>
          ))}
        </div>
      </NeedData>
      <Cta disabled={!myHolder} onClick={share}>{myHolder ? t("Share my card") : t("Connect to share your card")}</Cta>
    </Shell>
  );
}
