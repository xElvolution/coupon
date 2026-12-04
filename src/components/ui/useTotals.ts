"use client";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { useTrader } from "@/components/predict/TraderProvider";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { usePerpsAccount, usePerpsState } from "@/components/perps/usePerps";
import { positionView } from "@/components/perps/view";
import { useSettled } from "@/components/ui/shell";
import { USDC_DECIMALS, X_DECIMALS, fromRaw } from "@/lib/vault/sdk";

/** One number for everything the user holds across COUPON, read from chain. */
export function useTotals() {
  const { get } = useMarkets();
  const v = useVault();
  const trader = useTrader();
  const { markets: pred } = usePredictMarkets();
  const { data: perps } = usePerpsState(5000);
  const pacct = usePerpsAccount(perps?.usdcMint);
  const f = (b: bigint) => fromRaw(b, X_DECIMALS);
  const ready = useSettled(v.loaded && pred != null && perps != null && trader.status !== "loading");

  const vaultCash = v.owner ? fromRaw(v.usdc, USDC_DECIMALS) : 0;
  let vaultHold = 0, claimable = 0, projected = 0, couponValue = 0;
  for (const [x, p] of Object.entries(v.positions)) {
    const m = get(x), cm = v.markets[x];
    if (!m?.xPrice || !cm) continue;
    const dv = f(p.d) * (cm.poolPrice ?? 0);
    vaultHold += (f(p.x) * (cm.multiplier ?? 1) + f(p.p) * (cm.mBase ?? 1)) * m.xPrice + dv;
    couponValue += dv;
    claimable += f(p.claimable) * (cm.multiplier ?? 1) * m.xPrice;
    // a coupon earns the stock's dividends; an xStock reinvests them
    projected += (f(p.d) + f(p.x) * (cm.multiplier ?? 1)) * m.trailingYield * m.xPrice;
  }
  const predValue = (pred ?? []).reduce((a, m) => a + (trader.tokens[m.yesMint] ?? 0) * (m.resolved ? (m.winner === "yes" ? 1 : 0) : m.price) + (trader.tokens[m.noMint] ?? 0) * (m.resolved ? (m.winner === "no" ? 1 : 0) : 1 - m.price), 0);
  const views = perps ? pacct.positions.map((p) => positionView(p, perps.markets.find((m) => m.market === p.market.toBase58()), perps)).filter(Boolean) as NonNullable<ReturnType<typeof positionView>>[] : [];
  const perpEquity = views.reduce((a, x) => a + Math.max(0, x.equity), 0);
  const openPnl = views.reduce((a, x) => a + x.pnl + x.funding, 0);
  const perpCash = pacct.balance ?? 0;
  const lpValue = pacct.lp * (perps?.pool?.sharePrice ?? 1);
  const cash = perpCash + trader.usdc + vaultCash;
  const total = cash + vaultHold + predValue + perpEquity + lpValue;
  return {
    ready, total, cash, openPnl, claimable, projected, couponValue, predValue, perpEquity, lpValue, vaultHold,
    accounts: [
      { k: "Trading", v: perpCash + perpEquity + lpValue, sub: "Perps margin and positions" },
      { k: "Predict", v: trader.usdc + predValue, sub: "Outcome tickets and cash" },
      { k: "Vault", v: vaultCash + vaultHold, sub: v.owner ? "Splits and dividend coupons" : "Connect a wallet" },
    ],
    trader, vault: v, pacct, perps,
  };
}
