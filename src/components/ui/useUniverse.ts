"use client";
import { useMemo, useSyncExternalStore } from "react";
import { useMarkets } from "@/components/useMarkets";
import { usePerpsState } from "@/components/perps/usePerps";
import { dividendInfo, type DivInfo } from "@/lib/dividends";
import { CRYPTO } from "@/lib/crypto-list";
import { useSparks, type AssetKind } from "./kit";

export interface Asset {
  symbol: string; // COUPON key: xStock ticker or crypto symbol
  ticker: string; // what people know it as: NVDA, SOL
  name: string;
  kind: AssetKind;
  price: number | null;
  change24h: number | null; // fraction
  change7d: number | null; // fraction, first-to-last of the 7d series
  spark: number[] | undefined;
  volume24h: number | null;
  marketCap: number | null;
  div: DivInfo | null;
  perpLive: boolean;
  priceSource: string;
}

type Feed = { prices: Record<string, { price: number }>; coins: Record<string, { price: number; change24h: number }> };
const NO_FEED: Feed = { prices: {}, coins: {} };
/** One shared poller for the whole app: a single batched /api/crypto request every 30 seconds, paused while the tab is hidden. */
let feed: Feed = NO_FEED;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let inflight = false;
function load() {
  if (inflight) return;
  inflight = true;
  fetch("/api/crypto").then((r) => r.json()).then((j) => { if (j?.prices) { feed = { prices: j.prices, coins: j.coins ?? {} }; subs.forEach((f) => f()); } }).catch(() => {}).finally(() => { inflight = false; });
}
function vis() { if (document.hidden) { clearInterval(timer); timer = undefined; } else if (!timer && subs.size) { load(); timer = setInterval(load, 30_000); } }
function subscribe(f: () => void) {
  subs.add(f);
  if (subs.size === 1) { document.addEventListener("visibilitychange", vis); if (!document.hidden) { load(); timer = setInterval(load, 30_000); } }
  else if (feed === NO_FEED) load();
  return () => { subs.delete(f); if (!subs.size) { clearInterval(timer); timer = undefined; document.removeEventListener("visibilitychange", vis); } };
}
function useCryptoFeed(): Feed { return useSyncExternalStore(subscribe, () => feed, () => NO_FEED); }

/** Every stock and crypto COUPON shows, one row each, from real feeds only. */
export function useUniverse() {
  const { data } = useMarkets();
  const { data: perps } = usePerpsState(5000);
  const sparks = useSparks();
  const cf = useCryptoFeed();
  const pyth = cf.prices;
  return useMemo(() => {
    const live = new Set((perps?.markets ?? []).map((m) => m.symbol));
    const stocks: Asset[] = (data?.markets ?? []).map((m) => ({
      symbol: m.x, ticker: m.under, name: m.name, kind: "stock",
      price: m.xPrice, change24h: sparks[m.x]?.change24h ?? null, change7d: sparks[m.x]?.change7d ?? null, spark: sparks[m.x]?.closes,
      volume24h: sparks[m.x]?.volume24h ?? null, marketCap: sparks[m.x]?.marketCap ?? null,
      div: dividendInfo(m), perpLive: live.has(m.x),
      priceSource: m.priceSource === "jupiter" ? "Jupiter (mainnet)" : "Pyth",
    }));
    const sol = perps?.markets.find((m) => m.symbol === "SOL");
    const crypto: Asset[] = ([
      { symbol: "SOL", ticker: "SOL", name: "Solana", kind: "crypto", price: sol?.price ?? sparks.SOL?.last ?? null, change24h: sol?.change24h != null ? sol.change24h / 100 : sparks.SOL?.change24h ?? null, change7d: sparks.SOL?.change7d ?? null, spark: sparks.SOL?.closes, volume24h: sparks.SOL?.volume24h ?? null, marketCap: sparks.SOL?.marketCap ?? null, div: null, perpLive: !!sol, priceSource: sol ? "Pyth (devnet push feed)" : "GeckoTerminal" },
      { symbol: "BTC", ticker: "BTC", name: "Bitcoin", kind: "crypto", price: pyth.BTC?.price ?? sparks.BTC?.last ?? null, change24h: sparks.BTC?.change24h ?? null, change7d: sparks.BTC?.change7d ?? null, spark: sparks.BTC?.closes, volume24h: sparks.BTC?.volume24h ?? null, marketCap: sparks.BTC?.marketCap ?? null, div: null, perpLive: false, priceSource: pyth.BTC ? "Pyth BTC/USD" : "GeckoTerminal cbBTC pool" },
      { symbol: "ETH", ticker: "ETH", name: "Ethereum", kind: "crypto", price: pyth.ETH?.price ?? sparks.ETH?.last ?? null, change24h: sparks.ETH?.change24h ?? null, change7d: sparks.ETH?.change7d ?? null, spark: sparks.ETH?.closes, volume24h: sparks.ETH?.volume24h ?? null, marketCap: sparks.ETH?.marketCap ?? null, div: null, perpLive: false, priceSource: pyth.ETH ? "Pyth ETH/USD" : "GeckoTerminal WETH pool" },
      ...CRYPTO.filter((c) => cf.coins[c.symbol]).map((c) => ({
        symbol: c.symbol, ticker: c.symbol, name: c.name, kind: "crypto", price: cf.coins[c.symbol].price, change24h: cf.coins[c.symbol].change24h,
        change7d: sparks[c.symbol]?.change7d ?? null,
        spark: (sparks[c.symbol]?.closes?.length ?? 0) >= 2 ? sparks[c.symbol].closes : undefined,
        volume24h: sparks[c.symbol]?.volume24h ?? null, marketCap: sparks[c.symbol]?.marketCap ?? null, div: null, perpLive: false, priceSource: "Jupiter",
      })),
    ] as Asset[]).filter((a) => a.price != null);
    return { assets: [...stocks, ...crypto], loaded: !!data, perps };
  }, [data, perps, sparks, pyth, cf.coins]);
}
