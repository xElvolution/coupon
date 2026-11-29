"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useWallet } from "@/lib/wallet";
import { useWalletModal } from "@/lib/wallet";
import { useTotals } from "@/components/ui/useTotals";
import { useStudio } from "./useStudio";
import { StudioHeader, PriceBand, Stat, Card, Cta, EmptyNote, WalletChip, usd, pct } from "./ui";
import { floorFeePerShare, mixForTarget, parseIncomeIntent, cappedLeverage, haircutValue } from "@/lib/studio/math";
import { tradingOpen } from "@/lib/studio/band";
import { useMarkets } from "@/components/useMarkets";
import type { ReactNode } from "react";

function Shell({ title, info, children, cta }: { title: string; info: ReactNode; children: ReactNode; cta?: ReactNode }) {
  return (
    <div className="space-y-3 pb-40">
      <StudioHeader title={title} info={info} />
      {children}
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

const PRODUCTS: { href: string; title: string; line: string }[] = [
  { href: "/app/guard", title: "Weekend Guard", line: "Stock perps pause liquidations when the US market is closed" },
  { href: "/app/strips", title: "Coupon Strips", line: "Trade dividend coupons by payout date" },
  { href: "/app/floor", title: "Dividend Floor", line: "Lock a minimum dividend from an onchain USDC vault" },
  { href: "/app/proof", title: "Live Proof Board", line: "Reserves and every paid event, each with its transaction" },
  { href: "/app/pricing", title: "Pyth Pricing", line: "Price, confidence band and last update on every ticket" },
  { href: "/app/autopilot", title: "Income Autopilot", line: "Deposit USDC, pick a monthly income target" },
  { href: "/app/preipo", title: "Pre-IPO coupons", line: "OpenAI, SpaceX and Anthropic, priced live" },
  { href: "/app/copy", title: "Copy a Portfolio", line: "Follow a top holder, max loss shown first" },
  { href: "/app/margin", title: "One Margin", line: "Shares, coupons, perps and Predict in one account" },
  { href: "/app/strategies", title: "Strategy Blocks", line: "Stack split, sell and hedge into one run" },
  { href: "/app/copilot", title: "COUPON Copilot", line: "Say a monthly income, see the mix and worst case" },
  { href: "/app/div-predict", title: "Dividend Predict", line: "Markets that settle against the real payout" },
  { href: "/app/leverage", title: "Capped Leverage", line: "Up to 5x, max loss equals what you put in" },
  { href: "/app/leaderboard", title: "Holder Leaderboard", line: "Top earners and accurate predictors, onchain" },
];

export function ProductsHub() {
  const { t } = useI18n();
  return (
    <div className="space-y-3 pb-40">
      <StudioHeader title="Products" info={<p>{t("Tools built on live Pyth prices, the coupon vault, perps and Predict. Every number is read from the chain or the oracle.")}</p>} />
      <div className="overflow-hidden rounded-2xl border border-white/[0.07]">
        {PRODUCTS.map((p) => (
          <Link key={p.href} href={p.href} className="flex min-h-[64px] items-center gap-3 border-b border-white/[0.06] px-4 last:border-0 hover:bg-white/[0.03]">
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-ink">{t(p.title)}</div>
              <div className="truncate text-[12px] text-dim">{t(p.line)}</div>
            </div>
            <span className="text-faint">›</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function GuardPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  const next = data?.nextChange ? new Date(data.nextChange) : null;
  return (
    <Shell title="Weekend Guard" info={<><p>{t("While the US cash market is closed, the keeper will not liquidate stock perps. Crypto perps stay open.")}</p><p>{t("A wide Pyth confidence band is a second brake: liquidations already reject a print outside the program cap.")}</p></>}>
      <NeedData loading={loading} error={error} ready={!!data}>
        <Card>
          <div className="text-[11px] text-faint">{t("Liquidations")}</div>
          <div className={`mt-1 text-[22px] font-semibold ${data?.guard.allowed ? "text-lime" : "text-ink"}`}>{t(data?.guard.allowed ? "Open" : "Paused")}</div>
          <div className="mt-1 text-[13px] text-dim">{t(data?.sessionLabel ?? "")}</div>
          {next && <div className="mt-1 text-[12px] text-faint">{t("Next change")} · {next.toLocaleString()}</div>}
        </Card>
        <div className="grid grid-cols-2 gap-2">
          <Card><Stat k="Perps pool" v={usd(data?.perps.poolNav)} /></Card>
          <Card><Stat k="Liquidations on record" v={data?.perps.liquidations ?? 0} /></Card>
        </div>
        <div className="space-y-2">
          {(data?.markets ?? []).slice(0, 8).map((m) => (
            <Card key={m.x} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[14px] font-semibold text-ink">{m.under}</div>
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
  const rows = useMemo(() => [...(data?.markets ?? [])].sort((a, b) => (a.maturity ?? a.nextAt ?? 0) - (b.maturity ?? b.nextAt ?? 0)), [data]);
  return (
    <Shell title="Coupon Strips" info={<p>{t("Split-off dividend coupons, sorted by payout date, with the live pool price where a pool exists.")}</p>}>
      <NeedData loading={loading} error={error} ready={!!data}>
        {rows.length === 0 && <EmptyNote>{t("No coupon markets to show")}</EmptyNote>}
        <div className="overflow-hidden rounded-2xl border border-white/[0.07]">
          {rows.map((m) => {
            const when = m.maturity ? m.maturity * 1000 : m.nextAt;
            return (
              <Link key={m.x} href={`/app/trade?x=${m.x}&side=buy&kind=d`} className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3 last:border-0 hover:bg-white/[0.03]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-semibold text-ink">{m.under}</span>
                    <span className="text-[11px] text-faint">{m.x}</span>
                  </div>
                  <div className="text-[12px] text-dim">{when ? new Date(when).toLocaleDateString() : t("Date from chain")} · {t("Yield")} {pct(m.yield)}</div>
                </div>
                <div className="text-right">
                  <div className="num text-[14px] font-semibold text-ink">{m.poolPrice != null ? usd(m.poolPrice, 3) : m.ask != null ? usd(m.ask, 3) : "-"}</div>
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
  const { data: snap } = useMarkets();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const [sym, setSym] = useState("SPYx");
  const [floor, setFloor] = useState("0.20");
  const m = snap?.markets.find((x) => x.x === sym);
  const floorN = Number(floor);
  const quote = m && Number.isFinite(floorN) && floorN > 0 ? floorFeePerShare(m, floorN) : null;
  const reserves = data?.floor.reservesUsdc;
  const canPay = (reserves ?? 0) > 0 && quote != null && quote.fee > 0;
  return (
    <Shell title="Dividend Floor" info={<><p>{t("Pay a fee, locked from an onchain USDC vault, to set a minimum dividend per share. If the next payout is below the floor, the vault pays the difference.")}</p><p>{t("The fee is the historical shortfall of that floor, plus a 10% buffer. The vault balance is read from the chain.")}</p></>}>
      <NeedData loading={loading} error={error} ready={!!data}>
      <Card>
        <Stat k="Vault reserves" v={reserves == null ? t("Not on chain yet") : usd(reserves)} lime />
        {data?.floor.address && (
          <a href={data.floor.href ?? "#"} target="_blank" rel="noreferrer" className="mt-2 block truncate text-[11px] text-faint">{data.floor.address}</a>
        )}
      </Card>
      <Card>
        <div className="text-[11px] text-faint">{t("Stock")}</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(data?.markets ?? []).map((x) => (
            <button key={x.x} onClick={() => setSym(x.x)} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${sym === x.x ? "bg-lime text-bg" : "bg-white/[0.05] text-dim"}`}>{x.under}</button>
          ))}
        </div>
        <label className="mt-4 block text-[11px] text-faint">{t("Floor per share")}</label>
        <input value={floor} onChange={(e) => setFloor(e.target.value)} inputMode="decimal" className="mt-1 h-12 w-full rounded-xl border border-white/[0.08] bg-transparent px-3 num text-[18px] text-ink" />
        {quote && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Stat k="Fee per share" v={usd(quote.fee, 4)} lime />
            <Stat k="Avg payout" v={usd(quote.expected, 4)} />
          </div>
        )}
        {quote && quote.samples === 0 && <div className="mt-2 text-[12px] text-dim">{t("No paid history on this name, so the fee uses its trailing yield.")}</div>}
      </Card>
      <Cta disabled={!canPay && w.connected} onClick={() => { if (!w.connected) setVisible(true); }}>
        {w.connected ? (canPay ? t("Lock floor") : t("Vault cannot cover this floor")) : t("Connect wallet")}
      </Cta>
      </NeedData>
    </Shell>
  );
}

export function ProofPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  return (
    <Shell title="Live Proof Board" info={<p>{t("Vault reserves, plus every dividend, exercise, liquidation and Predict settlement we can read, each linked to its Solana transaction.")}</p>}>
      <div className="grid grid-cols-2 gap-2">
        <Card><Stat k="Pool reserves" v={usd(data?.vault.reservesUsdc)} lime /></Card>
        <Card><Stat k="Perps pool" v={usd(data?.perps.poolNav)} /></Card>
      </div>
      <NeedData loading={loading} error={error} ready={!!data}>
        {!data?.proofs.length && <EmptyNote>{t("No transactions to list yet")}</EmptyNote>}
        <div className="overflow-hidden rounded-2xl border border-white/[0.07]">
          {(data?.proofs ?? []).map((p) => (
            <a key={p.sig} href={p.href} target="_blank" rel="noreferrer" className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3 last:border-0 hover:bg-white/[0.03]">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-ink">{p.label}</div>
                <div className="text-[11px] text-faint">{p.ts ? new Date(p.ts).toLocaleString() : ""} · {p.kind}</div>
              </div>
              <span className="num text-[11px] text-lime">{p.sig.slice(0, 4)}…{p.sig.slice(-4)}</span>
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
  const wide = (data?.markets ?? []).filter((m) => m.status !== "live").length;
  return (
    <Shell title="Pyth Pricing" info={<p>{t("Every ticket reads the Pyth price, its confidence band and the last publish time. Trading widens when the band is above 0.5%, and pauses above 1.5% or when the print is stale.")}</p>}>
      <Card>
        <Stat k="Markets with a wide or stale band" v={wide} lime={wide > 0} />
      </Card>
      <NeedData loading={loading} error={error} ready={!!data}>
        {(data?.markets ?? []).map((m) => (
          <Card key={m.x} className="py-3">
            <div className="flex items-center justify-between">
              <span className="text-[14px] font-semibold text-ink">{m.under}</span>
              <span className="text-[11px] text-faint">{tradingOpen(m.status) ? t("Trading open") : t("Trading paused")}</span>
            </div>
            <PriceBand price={m.price} conf={m.conf} publish={m.publish} status={m.status} />
          </Card>
        ))}
      </NeedData>
    </Shell>
  );
}

export function AutopilotPage() {
  const { t } = useI18n();
  const { data: snap } = useMarkets();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const [monthly, setMonthly] = useState("200");
  const [budget, setBudget] = useState("");
  const n = Number(monthly);
  const cap = budget ? Number(budget) : undefined;
  const mix = useMemo(() => (snap && Number.isFinite(n) && n > 0 ? mixForTarget(n, snap.markets, cap && Number.isFinite(cap) ? cap : undefined) : null), [snap, n, cap]);
  return (
    <Shell title="Income Autopilot" info={<p>{t("Deposit USDC and pick a monthly income target. The vault mix is built from live trailing yields and coupon prices, then buys, splits and sells the coupons.")}</p>}>
      <Card>
        <label className="text-[11px] text-faint">{t("Monthly income")}</label>
        <input value={monthly} onChange={(e) => setMonthly(e.target.value)} inputMode="decimal" className="mt-1 h-12 w-full rounded-xl border border-white/[0.08] bg-transparent px-3 num text-[22px] text-ink" />
        <label className="mt-3 block text-[11px] text-faint">{t("USDC budget")} ({t("optional")})</label>
        <input value={budget} onChange={(e) => setBudget(e.target.value)} inputMode="decimal" className="mt-1 h-11 w-full rounded-xl border border-white/[0.08] bg-transparent px-3 num text-[16px] text-ink" />
      </Card>
      {mix && mix.legs.length > 0 && (
        <Card>
          <div className="grid grid-cols-2 gap-3">
            <Stat k="Coupon cost" v={usd(mix.couponCost)} lime />
            <Stat k="Est. monthly" v={usd(mix.monthly)} />
            <Stat k="Worst case" v={usd(mix.worstCase)} />
            <Stat k="Stock notional" v={usd(mix.notional, 0)} />
          </div>
          <div className="mt-3 space-y-2">
            {mix.legs.map((l) => (
              <div key={l.x} className="flex items-center justify-between text-[13px]">
                <span className="text-ink">{l.under} · {pct(l.weight, 0)}</span>
                <span className="num text-dim">{usd(l.couponCost)}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[12px] text-faint">{t("Worst case assumes no dividend is paid this term, so every coupon expires at zero.")}</p>
        </Card>
      )}
      {mix && mix.legs.length === 0 && <EmptyNote>{t("No live yields to build a mix")}</EmptyNote>}
      <Cta href={w.connected ? "/app/trade?kind=d" : undefined} onClick={() => { if (!w.connected) setVisible(true); }}>
        {w.connected ? t("Start mix") : t("Connect wallet")}
      </Cta>
    </Shell>
  );
}

export function PreIpoPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  return (
    <Shell title="Pre-IPO coupons" info={<p>{t("Official PreStocks mints on Solana. Prices come from Jupiter. A coupon or floor only appears when the mint itself books a multiplier on chain.")}</p>}>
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
  const { data, loading, error } = useStudio();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const [pick, setPick] = useState<string | null>(null);
  const h = (data?.holders ?? []).find((x) => x.wallet === pick);
  const maxLoss = h ? h.couponsUsd : 0;
  return (
    <Shell title="Copy a Portfolio" info={<p>{t("Top holders of coupon and share tokens, read from the vault mints. Max loss is the coupon book: coupons can expire at zero if no dividend is paid.")}</p>}>
      <NeedData loading={loading} error={error} ready={!!data}>
        {!(data?.holders.length) && <EmptyNote>{t("No holders to copy yet")}</EmptyNote>}
        <div className="overflow-hidden rounded-2xl border border-white/[0.07]">
          {(data?.holders ?? []).map((row) => (
            <button key={row.wallet} onClick={() => setPick(row.wallet)} className={`flex w-full items-center gap-3 border-b border-white/[0.06] px-4 py-3 text-left last:border-0 ${pick === row.wallet ? "bg-lime/10" : "hover:bg-white/[0.03]"}`}>
              <div className="min-w-0 flex-1">
                <WalletChip addr={row.wallet} />
                <div className="text-[12px] text-dim">{row.symbols.map((s) => s.x.replace(/x$/, "")).join(", ")}</div>
              </div>
              <div className="num text-[13px] text-ink">{usd(row.couponsUsd + row.sharesUsd)}</div>
            </button>
          ))}
        </div>
      </NeedData>
      {h && (
        <Card>
          <Stat k="Max loss" v={usd(maxLoss)} lime />
          <div className="mt-2 space-y-1">
            {h.symbols.map((s) => (
              <div key={s.x} className="flex justify-between text-[13px] text-dim">
                <span>{s.x}</span>
                <span className="num">{t("Coupons")} {s.coupons.toFixed(2)} · {t("Shares")} {s.shares.toFixed(2)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
      <Cta disabled={!h} onClick={() => { if (!w.connected) setVisible(true); }} href={w.connected && h ? "/app/trade?kind=d" : undefined}>
        {!h ? t("Pick a holder") : w.connected ? t("Copy mix") : t("Connect wallet")}
      </Cta>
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
  return (
    <Shell title="One Margin" info={<p>{t("Shares, coupons, perps equity and Predict positions are valued together. Haircuts: stocks 95%, shares 90%, coupons 70%, Predict 80%.")}</p>}>
      <Card>
        <Stat k="Account equity" v={usd(equity)} lime />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Stat k="Buying power" v={usd(buying)} />
          <Stat k="Perps pool" v={usd(data?.perps.poolNav)} />
        </div>
      </Card>
      <p className="text-[12px] text-faint">{t("Posting non-USDC as perps margin uses the same account. Max loss on isolated perps stays the collateral you add.")}</p>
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
  const [sym, setSym] = useState("SPYx");
  const m = data?.markets.find((x) => x.x === sym);
  return (
    <Shell title="Strategy Blocks" info={<p>{t("Stack a split, a coupon sale and a short perp hedge into one run. Each leg uses the live vault or perps program. You sign once.")}</p>}>
      <Card>
        <div className="text-[11px] text-faint">{t("Stock")}</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(data?.markets ?? []).map((x) => (
            <button key={x.x} onClick={() => setSym(x.x)} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${sym === x.x ? "bg-lime text-bg" : "bg-white/[0.05] text-dim"}`}>{x.under}</button>
          ))}
        </div>
        <ol className="mt-4 space-y-2 text-[13px] text-ink">
          <li>1. {t("Split")} {m?.x ?? ""}</li>
          <li>2. {t("Sell coupon")} {m?.poolPrice != null ? usd(m.poolPrice, 3) : m?.bid != null ? usd(m.bid, 3) : ""}</li>
          <li>3. {t("Hedge with a short perp")}</li>
        </ol>
        {m && <div className="mt-3"><PriceBand price={m.price} conf={m.conf} publish={m.publish} status={m.status} /></div>}
        {m && !tradingOpen(m.status) && <div className="mt-2 text-[12px] text-warn">{t("Trading paused until the Pyth band tightens.")}</div>}
      </Card>
      <Cta href={w.connected ? `/app/split?x=${sym}` : undefined} onClick={() => { if (!w.connected) setVisible(true); }} disabled={w.connected && !!m && !tradingOpen(m.status)}>
        {w.connected ? t("Run strategy") : t("Connect wallet")}
      </Cta>
    </Shell>
  );
}

export function CopilotPage() {
  const { t } = useI18n();
  const { data: snap } = useMarkets();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const [q, setQ] = useState("I want $200 a month safely");
  const parsed = parseIncomeIntent(q);
  const mix = snap && parsed ? mixForTarget(parsed.monthly, snap.markets) : null;
  return (
    <Shell title="COUPON Copilot" info={<p>{t("Describe a monthly income. Copilot builds a coupon mix from live yields and shows the worst case before you sign.")}</p>}>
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
                <span className="text-ink">{l.under}</span>
                <span className="num text-dim">{usd(l.couponCost)} · {pct(l.yield)}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[12px] text-faint">{t("Worst case assumes no dividend is paid this term, so every coupon expires at zero.")}</p>
        </Card>
      )}
      {parsed && mix && mix.legs.length === 0 && <EmptyNote>{t("No live yields to build a mix")}</EmptyNote>}
      {!parsed && q.trim() && <EmptyNote>{t("Add a dollar amount, for example $200 a month")}</EmptyNote>}
      <Cta href={w.connected ? "/app/trade?kind=d" : undefined} onClick={() => { if (!w.connected) setVisible(true); }} disabled={!mix || !mix.legs.length}>
        {w.connected ? t("Review and sign") : t("Connect wallet")}
      </Cta>
    </Shell>
  );
}

export function DivPredictPage() {
  const { t } = useI18n();
  const { data, loading, error } = useStudio();
  const live = data?.dividendMarkets ?? [];
  const raises = (data?.markets ?? []).map((m) => ({
    x: m.x,
    under: m.under,
    question: t("Will {symbol} raise its dividend?").replace("{symbol}", m.under),
    last: m.lastPct,
    prior: m.priorPct,
  }));
  return (
    <Shell title="Dividend Predict" info={<p>{t("These markets settle against the real Token-2022 multiplier. A raise resolves YES if the next booked payout is larger than the last one.")}</p>}>
      <NeedData loading={loading} error={error} ready={!!data}>
        <div className="text-[12px] font-semibold text-faint">{t("Open markets")}</div>
        {live.length === 0 && <EmptyNote>{t("No open dividend markets")}</EmptyNote>}
        <div className="overflow-hidden rounded-2xl border border-white/[0.07]">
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
            <div className="text-[13px] font-medium text-ink">{r.question}</div>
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
  const [sym, setSym] = useState("SPYx");
  const [margin, setMargin] = useState("100");
  const [lev, setLev] = useState(3);
  const m = data?.markets.find((x) => x.x === sym);
  const q = Number.isFinite(Number(margin)) ? cappedLeverage(Number(margin), lev, m?.yield ?? 0) : null;
  return (
    <Shell title="Capped Leverage" info={<p>{t("One tap, up to 5x. Max loss equals the USDC you post. Coupon income on the same name can refill that margin over time.")}</p>}>
      <Card>
        <div className="flex flex-wrap gap-1.5">
          {(data?.markets ?? []).map((x) => (
            <button key={x.x} onClick={() => setSym(x.x)} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${sym === x.x ? "bg-lime text-bg" : "bg-white/[0.05] text-dim"}`}>{x.under}</button>
          ))}
        </div>
        <label className="mt-4 block text-[11px] text-faint">{t("Margin")}</label>
        <input value={margin} onChange={(e) => setMargin(e.target.value)} inputMode="decimal" className="mt-1 h-12 w-full rounded-xl border border-white/[0.08] bg-transparent px-3 num text-[22px] text-ink" />
        <div className="mt-3 flex gap-1.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} onClick={() => setLev(n)} className={`h-10 flex-1 rounded-xl text-[13px] font-semibold ${lev === n ? "bg-lime text-bg" : "bg-white/[0.05] text-dim"}`}>{n}x</button>
          ))}
        </div>
        {q && (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Stat k="Exposure" v={usd(q.notional)} />
            <Stat k="Max loss" v={usd(q.maxLoss)} lime />
            <Stat k="Months to refill 10%" v={q.monthsToRefill10 != null ? q.monthsToRefill10.toFixed(1) : "-"} />
          </div>
        )}
        {m && <div className="mt-3"><PriceBand price={m.price} conf={m.conf} publish={m.publish} status={m.status} /></div>}
      </Card>
      <Cta href={w.connected ? `/app/perps?m=${sym}` : undefined} onClick={() => { if (!w.connected) setVisible(true); }} disabled={w.connected && !!m && !tradingOpen(m.status)}>
        {w.connected ? t("Open position") : t("Connect wallet")}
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
    <Shell title="Holder Leaderboard" info={<p>{t("Public ranking of coupon and share holders, plus predictors scored on resolved markets. Cards use only your own onchain book.")}</p>}>
      <div className="grid grid-cols-2 gap-1 rounded-full bg-white/[0.05] p-1">
        <button onClick={() => setTab("holders")} className={`h-10 rounded-full text-[13px] font-semibold ${tab === "holders" ? "bg-lime text-bg" : "text-dim"}`}>{t("Holders")}</button>
        <button onClick={() => setTab("predictors")} className={`h-10 rounded-full text-[13px] font-semibold ${tab === "predictors" ? "bg-lime text-bg" : "text-dim"}`}>{t("Predictors")}</button>
      </div>
      <NeedData loading={loading} error={error} ready={!!data}>
        {tab === "holders" && !(data?.holders.length) && <EmptyNote>{t("No holders to rank yet")}</EmptyNote>}
        {tab === "predictors" && !(data?.predictors.length) && <EmptyNote>{t("No settled Predict trades to rank yet")}</EmptyNote>}
        <div className="overflow-hidden rounded-2xl border border-white/[0.07]">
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
