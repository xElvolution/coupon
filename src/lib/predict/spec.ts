/** What a Coupon prediction market is about and how the Coupon Resolver settles it. */
export type MarketKind = "price" | "dividend";

export interface Resolution {
  side: "yes" | "no";
  sig: string;
  at: string;
  /** "pyth-hermes" | "pyth-push-account" | "xstock-multiplier" */
  source: string;
  /** settlement value: Pyth price, or the multiplier in force at the end */
  value: number;
  /** Pyth publish time, or the mainnet slot of the multiplier read */
  observedAt: number;
  ref: string;
}

export interface MarketSpec {
  market: string;
  marketId: number;
  kind: MarketKind;
  symbol: string;
  question: string;
  rules: string;
  endTs: number;
  createdAt: string;
  createSig: string;
  seedUsdc: number;
  seedBps: number;
  /** price markets */
  feedId?: string;
  strike?: number;
  /** dividend markets: the real xStock mint on mainnet and its multiplier when the market opened */
  mint?: string;
  baseMultiplier?: number;
  hidden?: boolean;
  resolution?: Resolution;
}

export const fmtEnd = (ts: number) => {
  const d = new Date(ts * 1000);
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return `${mon} ${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
};

export function priceQuestion(symbol: string, strike: number, endTs: number) {
  const s = strike >= 100 ? strike.toFixed(0) : strike.toFixed(2);
  return `${symbol} above $${s} at ${fmtEnd(endTs)}?`;
}

export function dividendQuestion(symbol: string, endTs: number) {
  return `${symbol} pays a dividend by ${fmtEnd(endTs)}?`;
}

export function rulesFor(s: Pick<MarketSpec, "kind" | "symbol" | "strike" | "endTs" | "feedId" | "baseMultiplier" | "mint">) {
  if (s.kind === "price")
    return `Resolves YES if the Pyth ${s.symbol}/USD price with the first publish time at or after ${fmtEnd(s.endTs)} is above $${s.strike}. Pyth feed ${s.feedId}. If Pyth has no print within 15 min of the end, it settles on the 30 min TWAP ending at the end time across at least two xStock USDC pools on Solana mainnet with $150k+ reserves each, pools within 2% of each other and the TWAP at least 1% from the strike; otherwise it waits for Pyth. Settled by the Coupon Resolver; the price, its time and source are written onchain in the resolve transaction memo.`;
  return `Resolves YES if the effective Token-2022 ScaledUiAmount multiplier of the ${s.symbol} mint on Solana mainnet (${s.mint}) is above ${s.baseMultiplier} at ${fmtEnd(s.endTs)}. Backed raises the multiplier on every dividend, so YES means a dividend was paid into the token.`;
}
