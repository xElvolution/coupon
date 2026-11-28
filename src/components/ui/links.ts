import type { Asset } from "./useUniverse";
export const assetHref = (a: Pick<Asset, "symbol" | "kind" | "perpLive">) => (a.kind === "crypto" && a.perpLive ? `/app/perps?m=${a.symbol}` : `/app/asset/${a.symbol}`);
