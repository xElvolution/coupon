/** One fill or cash move on coupon_perps, attributed to the position owner. */
export interface CopyFill {
  sig: string; ts: number; owner: string; symbol: string; side: "long" | "short";
  kind: "open" | "limit" | "close" | "take profit" | "stop loss" | "liquidation";
  /** notional USD of the fill */
  size: number; price: number;
}

/** A finished round trip: the position went from flat to flat. PnL is cash in minus cash out. */
export interface RoundTrip { owner: string; symbol: string; side: "long" | "short"; openedAt: number; closedAt: number; pnl: number; margin: number; peakSize: number; liquidated: boolean }

export interface LeaderStats {
  wallet: string;
  /** realized PnL over 30 days, USDC, after trading fees and funding (cash in minus cash out) */
  pnl30: number;
  /** pnl30 over the margin put to work in those trips */
  roi30: number | null;
  /** largest fall from a peak of cumulative realized PnL, as a share of peak margin plus that peak */
  maxDrawdown30: number | null;
  trips30: number;
  winRate30: number | null;
  /** days since the first fill on record */
  days: number;
  lastTradeAt: number;
  openPositions: number;
  markets: string[];
  /** realized PnL after each 30d trip, oldest first, for the sparkline */
  curve: number[];
  /** the 30d round trips themselves, oldest first; Mock copy replays these */
  tripList: RoundTrip[];
  recent: CopyFill[];
}

export interface LeadersPayload {
  at: number;
  programId: string;
  cluster: string;
  scannedTxs: number;
  /** program transactions not read yet; the indexer catches up a little on every call */
  pendingTxs: number;
  since: number;
  /** wallets with at least MIN_TRIPS round trips in 30 days */
  leaders: LeaderStats[];
  /** wallets that trade but do not have enough closed trips yet */
  building: { wallet: string; trips: number; days: number }[];
  error?: string;
}

export const MIN_TRIPS = 3;
export const PROFIT_SHARE_DEFAULT_BPS = 1_000;
export const PROFIT_SHARE_MAX_BPS = 2_000;
