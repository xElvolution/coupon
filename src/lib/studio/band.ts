/** Pyth confidence rules used on every ticket and by the stock market-hours rule. */
export const BAND_WIDEN = 0.005; // 0.50%
export const BAND_PAUSE = 0.015; // 1.50%
export const STALE_STOCK_SEC = 180;
export const STALE_CRYPTO_SEC = 30;

export type BandStatus = "live" | "wide" | "paused" | "stale";

export function bandOf(price: number | null | undefined, conf: number | null | undefined): number | null {
  if (price == null || conf == null || !(price > 0) || !Number.isFinite(conf)) return null;
  return conf / price;
}

export function priceStatus(
  price: number | null | undefined,
  conf: number | null | undefined,
  publish: number | null | undefined,
  kind: "stock" | "crypto" = "stock",
  nowSec = Math.floor(Date.now() / 1000),
): BandStatus {
  if (price == null || !(price > 0) || publish == null) return "paused";
  const age = nowSec - publish;
  const staleAfter = kind === "crypto" ? STALE_CRYPTO_SEC : STALE_STOCK_SEC;
  if (age > staleAfter) return "stale";
  const b = bandOf(price, conf);
  if (b == null) return "paused";
  if (b >= BAND_PAUSE) return "paused";
  if (b >= BAND_WIDEN) return "wide";
  return "live";
}

export function tradingOpen(status: BandStatus): boolean {
  // Wide bands still trade (the quote widens). A missing price pauses.
  // Stale prints stay visible; the market-hours rule, not this flag, pauses stock liquidations.
  return status === "live" || status === "wide" || status === "stale";
}

/** Wide bands widen the quote: longs pay mid+conf, shorts receive mid-conf, already how coupon_perps fills. */
export function widenQuote(mid: number, conf: number, side: "buy" | "sell"): number {
  return side === "buy" ? mid + conf : Math.max(0, mid - conf);
}

/** Quiet last-update label. Uses a locale date, never a relative "77d ago" style. */
export function updatedAt(publish: number | null | undefined, locale = "en"): string {
  if (publish == null) return "";
  return new Date(publish * 1000).toLocaleString(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** @deprecated use updatedAt */
export function ageLabel(publish: number | null | undefined, _nowSec = Math.floor(Date.now() / 1000)): string {
  return updatedAt(publish, "en");
}
