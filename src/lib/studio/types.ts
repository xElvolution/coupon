import type { MixLeg } from "./math";
import type { BandStatus } from "./band";

export type SessionKind = "open" | "pre" | "post" | "closed";

export interface StudioMarket {
  x: string;
  under: string;
  name: string;
  mint: string;
  price: number | null;
  conf: number | null;
  publish: number | null;
  band: number | null;
  status: BandStatus;
  yield: number;
  perYearUsd: number | null;
  nextAt: number | null;
  nextKind: "scheduled" | "estimated" | null;
  lastPct: number | null;
  priorPct: number | null;
  fair: number | null;
  bid: number | null;
  ask: number | null;
  maturity: number | null;
  poolPrice: number | null;
  reserveUsdc: number | null;
  hasPool: boolean;
}

export interface StudioProof {
  kind: "dividend" | "exercise" | "liquidation" | "trade" | "split" | "claim" | "resolve" | "floor";
  label: string;
  sig: string;
  ts: number;
  href: string;
  symbol?: string;
}

export interface StudioHolder {
  wallet: string;
  couponsUsd: number;
  sharesUsd: number;
  symbols: { x: string; coupons: number; shares: number }[];
}

export interface StudioPredict {
  market: string;
  question: string;
  symbol: string;
  kind: "dividend" | "price" | "raise";
  yes: number | null;
  endTs: number;
  resolved: boolean;
  winner: "yes" | "no" | null;
  volume: number;
  href: string;
}

export interface StudioPreIpo {
  symbol: string;
  name: string;
  mint: string;
  sector: string;
  status: "live" | "post-ipo" | "acquired" | "not-trading";
  price: number | null;
  multiplier: number | null;
  yield: number | null;
}

export interface StudioPayload {
  at: number;
  session: SessionKind;
  sessionLabel: string;
  nextChange: number | null;
  guard: { allowed: boolean; label: string };
  markets: StudioMarket[];
  preipo: StudioPreIpo[];
  proofs: StudioProof[];
  holders: StudioHolder[];
  predictors: { wallet: string; resolved: number; correct: number; pnl: number }[];
  dividendMarkets: StudioPredict[];
  floor: { address: string | null; reservesUsdc: number | null; href: string | null; program: string | null };
  vault: { program: string | null; reservesUsdc: number; markets: number };
  perps: { live: boolean; poolNav: number | null; liquidations: number; program: string | null; markets: { symbol: string; market: string; priceAccount: string; price: number | null; conf: number | null; publish: number | null }[] };
  mixPreview: { monthly: number; result: { legs: MixLeg[]; couponCost: number; notional: number; monthly: number; worstCase: number } };
}
