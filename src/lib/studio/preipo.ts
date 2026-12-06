import { PREIPO_CATALOG } from "@/lib/preipo/catalog";

/** PreStocks mints COUPON reads (Token-2022). Source of truth: src/lib/preipo/catalog.ts. */
export const PREIPO = PREIPO_CATALOG.filter((p) => p.mint).map((p) => ({ symbol: p.symbol, name: p.name, mint: p.mint, sector: p.tab, status: p.status }));
export type PreIpoRow = (typeof PREIPO)[number];
