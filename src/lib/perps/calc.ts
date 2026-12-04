/**
 * Perps calculator math. Mirrors coupon_perps (program/programs/coupon_perps/src/lib.rs):
 *   units       = size * 1e6 / entry                      (increase)
 *   pnl         = long: units*px/1e6 - size | short: size - units*px/1e6
 *   equity      = collateral + pnl + funding              (funding is not predictable, so it is left out here)
 *   liquidatable when equity < size * maint_bps / 10_000
 *   fee         = size * open_fee_bps / 10_000, paid on open and again on close, on the entry notional
 * Margin is isolated per position.
 */
export const CALC_DEFAULTS = { feeBps: 6, maintBps: 250, maxLeverage: 20 } as const;

export type CalcSide = "long" | "short";
export type CalcParams = { feeBps: number; maintBps: number };

const sgn = (side: CalcSide) => (side === "long" ? 1 : -1);

/** Notional (USD) from margin and leverage. */
export const sizeFromMargin = (margin: number, lev: number) => margin * lev;
/** Margin (USDC) needed to hold `qty` base units at `entry` with `lev`. */
export const marginFromQty = (qty: number, entry: number, lev: number) => (lev > 0 ? (qty * entry) / lev : 0);

export function pnlCalc(i: { side: CalcSide; lev: number; entry: number; exit: number; margin: number } & CalcParams) {
  const size = sizeFromMargin(i.margin, i.lev);
  const units = i.entry > 0 ? size / i.entry : 0;
  const gross = units * (i.exit - i.entry) * sgn(i.side);
  const openFee = (size * i.feeBps) / 10_000;
  const closeFee = (size * i.feeBps) / 10_000;
  const net = gross - openFee - closeFee;
  return { size, units, margin: i.margin, gross, openFee, closeFee, fees: openFee + closeFee, net, roi: i.margin > 0 ? net / i.margin : 0 };
}

/** Price where equity (margin + pnl) equals the maintenance margin. Null when the position cannot be liquidated at a positive price. */
export function liqCalc(i: { side: CalcSide; lev: number; entry: number; qty: number; extraMargin?: number } & CalcParams) {
  const size = i.qty * i.entry;
  const margin = i.lev > 0 ? size / i.lev : 0;
  const c = margin + (i.extraMargin ?? 0);
  const units = i.qty;
  const maint = (size * i.maintBps) / 10_000;
  if (!(units > 0) || !(size > 0)) return { size, margin, price: null as number | null, distance: null as number | null };
  const px = i.side === "long" ? (maint + size - c) / units : (size + c - maint) / units;
  const price = i.side === "long" && px <= 0 ? null : px;
  return { size, margin, price, distance: price == null ? null : Math.abs(price - i.entry) / i.entry };
}

/** Exit price that returns `roi` (fraction of margin, after open and close fees). Independent of size. */
export function targetCalc(i: { side: CalcSide; lev: number; entry: number; roi: number } & CalcParams) {
  const move = i.lev > 0 ? i.roi / i.lev + (2 * i.feeBps) / 10_000 : 0;
  const price = i.entry * (1 + sgn(i.side) * move);
  return { price: price > 0 ? price : null, move };
}
