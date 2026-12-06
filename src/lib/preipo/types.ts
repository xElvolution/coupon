import type { PreIpoStatus, PreIpoTab } from "./catalog";

export type TransferFee = { bps: number; maxRaw: string; epoch: number };

export interface PreIpoItem {
  symbol: string;
  name: string;
  slug: string;
  mint: string;
  tab: PreIpoTab;
  status: PreIpoStatus;
  convertBy: string | null;
  event: string | null;
  description: string | null;
  image: string | null;
  /** issuer reference price per token and the company valuation it implies (PreStocks markPrice / markValuation) */
  refPrice: number | null;
  refValuation: number | null;
  /** on-chain token price and the valuation it implies (PreStocks tokenPrice / impliedValuation) */
  tokenPrice: number | null;
  tokenValuation: number | null;
  /** live Solana market price per token (Jupiter) */
  marketPrice: number | null;
  /** market price over the reference price, minus 1 */
  premium: number | null;
  decimals: number | null;
  /** fee taken by the token itself on every transfer, read from the mint (Token-2022 TransferFeeConfig) */
  transferFee: TransferFee | null;
  /** a scheduled fee change, if the newer fee is not yet in force */
  nextTransferFee: TransferFee | null;
  paused: boolean;
  multiplier: number | null;
}

export interface PreIpoPayload {
  at: number;
  epoch: number | null;
  source: { feed: string; feedOk: boolean; jupiterOk: boolean; chainOk: boolean };
  items: PreIpoItem[];
}
