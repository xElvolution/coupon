"use client";
import { useMemo } from "react";
import { useMarkets } from "@/components/useMarkets";
import { usePerpsState } from "@/components/perps/usePerps";
import { dividendInfo, type DivInfo } from "@/lib/dividends";
import { useSparks, type AssetKind } from "./kit";

export interface Asset {
  symbol: string; // COUPON key: xStock ticker or crypto symbol
  ticker: string; // what people know it as: NVDA, SOL
  name: string;
  kind: AssetKind;
  price: number | null;
  change24h: number | null; // fraction
  spark: number[] | undefined;
  div: DivInfo | null;
  perpLive: boolean;
  priceSource: string;
}

/** Every stock and crypto COUPON shows, one row each, from real feeds only. */
export function useUniverse() {
  const { data } = useMarkets();
  const { data: perps } = usePerpsState(5000);
  const sparks = useSparks();
  return useMemo(() => {
    const live = new Set((perps?.markets ?? []).map((m) => m.symbol));
    const stocks: Asset[] = (data?.markets ?? []).map((m) => ({
      symbol: m.x, ticker: m.under, name: m.name, kind: "stock",
      price: m.xPrice, change24h: sparks[m.x]?.change24h ?? null, spark: sparks[m.x]?.closes,
      div: dividendInfo(m), perpLive: live.has(m.x),
      priceSource: m.priceSource === "jupiter" ? "Jupiter (mainnet)" : "Pyth",
    }));
    const sol = perps?.markets.find((m) => m.symbol === "SOL");
    const crypto: Asset[] = [
      { symbol: "SOL", ticker: "SOL", name: "Solana", kind: "crypto", price: sol?.price ?? sparks.SOL?.last ?? null, change24h: sol?.change24h != null ? sol.change24h / 100 : sparks.SOL?.change24h ?? null, spark: sparks.SOL?.closes, div: null, perpLive: !!sol, priceSource: sol ? "Pyth (devnet push feed)" : "GeckoTerminal" },
      { symbol: "BTC", ticker: "BTC", name: "Bitcoin", kind: "crypto", price: sparks.BTC?.last ?? null, change24h: sparks.BTC?.change24h ?? null, spark: sparks.BTC?.closes, div: null, perpLive: false, priceSource: "GeckoTerminal cbBTC pool" },
      { symbol: "ETH", ticker: "ETH", name: "Ethereum", kind: "crypto", price: sparks.ETH?.last ?? null, change24h: sparks.ETH?.change24h ?? null, spark: sparks.ETH?.closes, div: null, perpLive: false, priceSource: "GeckoTerminal WETH pool" },
    ];
    return { assets: [...stocks, ...crypto], loaded: !!data, perps };
  }, [data, perps, sparks]);
}
