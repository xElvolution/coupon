/**
 * PreStocks tokens COUPON lists. The mint allowlist is pinned here and checked against the issuer's
 * public feed (prestocks.com/api/prestocks): a feed row whose contract address does not match the
 * pinned mint is dropped, never shown. Prices and valuations always come from the feed and Jupiter.
 *
 * Status follows the issuer's Products page. After an IPO the issuer gives holders up to 9 months
 * to convert; after an acquisition, 6 months (PreStocks FAQ).
 */
export type PreIpoTab = "AI" | "Fintech" | "Space and defense" | "Consumer" | "Prediction and crypto";
export type PreIpoStatus = "live" | "post-ipo" | "acquired" | "not-trading";
export type PreIpoDef = {
  symbol: string;
  name: string;
  slug: string;
  mint: string;
  tab: PreIpoTab;
  status: PreIpoStatus;
  /** conversion deadline, ISO date, only when the issuer or its partner has published one */
  convertBy?: string;
  /** what happened, for converting names */
  event?: string;
};

export const PRESTOCKS_FEED = "https://prestocks.com/api/prestocks";
export const PRESTOCKS_SITE = "https://prestocks.com";
export const CONVERT_MONTHS_AFTER_IPO = 9;
export const CONVERT_MONTHS_AFTER_ACQUISITION = 6;

export const PREIPO_CATALOG: PreIpoDef[] = [
  { symbol: "OPENAI", name: "OpenAI", slug: "openai", mint: "PreweJYECqtQwBtpxHL171nL2K6umo692gTm7Q3rpgF", tab: "AI", status: "live" },
  { symbol: "DATABRICKS", name: "Databricks", slug: "databricks", mint: "PreDc2cmtrna6MC8z6pYMoQJbbJGAuimCK3AxQ81ZpQ", tab: "AI", status: "live" },
  { symbol: "CRUSOE", name: "Crusoe", slug: "crusoe", mint: "PrefHVWKEPEPjWTb2PtLoTuhyXXA8sfPqM4pXeCcb9v", tab: "AI", status: "live" },
  { symbol: "FIGUREAI", name: "Figure AI", slug: "figureai", mint: "PreZad18qfPtbxNpMtMuAuX2zVpvkEU8DnJx56faCWd", tab: "AI", status: "live" },
  { symbol: "HIGGSFIELD", name: "Higgsfield", slug: "higgsfield", mint: "Pre2ce4UVGe12icCHmg8Q1DLg2pYoQ6688ewYB1dnFZ", tab: "AI", status: "live" },
  { symbol: "RAMP", name: "Ramp", slug: "ramp", mint: "Pre5Ygpr1i66wM2Jgx22KSXfqG1nzbu6MidxjWkDWht", tab: "Fintech", status: "live" },
  { symbol: "ANDURIL", name: "Anduril", slug: "anduril", mint: "PresTj4Yc2bAR197Er7wz4UUKSfqt6FryBEdAriBoQB", tab: "Space and defense", status: "live" },
  { symbol: "ZIPLINE", name: "Zipline", slug: "zipline", mint: "PreZb5ymo1x6fUf3pgXQWd3oBNWYDwmTa6PJ17dQqng", tab: "Consumer", status: "live" },
  { symbol: "NEURALINK", name: "Neuralink", slug: "neuralink", mint: "PrekqLJvJ3qVdXmBGDiexvwUTF4rLFDa6HWS4HJbw9S", tab: "Consumer", status: "live" },
  { symbol: "OURA", name: "Oura", slug: "oura", mint: "Pre9atBqkocK1QngFy7Q7zvyQictEFpXdLi6bZ2qnYy", tab: "Consumer", status: "live" },
  { symbol: "KALSHI", name: "Kalshi", slug: "kalshi", mint: "PreLWGkkeqG1s4HEfFZSy9moCrJ7btsHuUtfcCeoRua", tab: "Prediction and crypto", status: "live" },
  { symbol: "POLYMARKET", name: "Polymarket", slug: "polymarket", mint: "Pre8AREmFPtoJFT8mQSXQLh56cwJmM7CFDRuoGBZiUP", tab: "Prediction and crypto", status: "live" },
  { symbol: "SPACEX", name: "SpaceX", slug: "spacex", mint: "PreANxuXjsy2pvisWWMNB6YaJNzr7681wJJr2rHsfTh", tab: "Space and defense", status: "post-ipo", convertBy: "2027-03-12", event: "SpaceX is now public" },
  { symbol: "ANTHROPIC", name: "Anthropic", slug: "anthropic", mint: "Pren1FvFX6J3E4kXhJuCiAD5aDmGEb7qJRncwA8Lkhw", tab: "AI", status: "post-ipo", event: "Anthropic is now public" },
  { symbol: "XAI", name: "xAI", slug: "xai", mint: "", tab: "AI", status: "acquired", convertBy: "2026-09-12", event: "xAI was acquired" },
  { symbol: "ELEVENLABS", name: "ElevenLabs", slug: "elevenlabs", mint: "Preyed6v4a4aEdqssFTHqVWmTKgrWG8Yi33KSztpJU1", tab: "AI", status: "not-trading" },
];

export const PREIPO_TABS: PreIpoTab[] = ["AI", "Fintech", "Space and defense", "Consumer", "Prediction and crypto"];
export const isConverting = (d: Pick<PreIpoDef, "status">) => d.status === "post-ipo" || d.status === "acquired";
export const preIpoBySymbol = (s: string) => PREIPO_CATALOG.find((d) => d.symbol.toLowerCase() === s.toLowerCase()) ?? null;
