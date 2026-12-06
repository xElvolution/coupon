/**
 * Order logic shared by the keeper and the terminal. Mirrors coupon_perps (trigger_ok, trail_stop,
 * track, the epoch rule) so the keeper only sends fills the program will accept and the UI shows the
 * same trigger levels the chain uses. Prices are 1e6 USD bigints unless a function says otherwise.
 */
import type { PublicKey } from "@solana/web3.js";
import { ORDER_KIND, ORDER_FLAG_EPOCH, isProtection, type OrderState, type PositionState, type Side } from "./sdk";

/** stop level of a trailing stop, null until its high water mark starts */
export function trailStop(o: Pick<OrderState, "side" | "hwm" | "trailBps" | "trailDist">): bigint | null {
  if (o.hwm === 0n) return null;
  const dist = o.trailBps > 0 ? (o.hwm * BigInt(o.trailBps)) / 10_000n : o.trailDist;
  return o.side === 0 ? (o.hwm > dist ? o.hwm - dist : 0n) : o.hwm + dist;
}

/** the high water mark after seeing `mid` (unchanged when it would not move) */
export function trackedHwm(o: Pick<OrderState, "side" | "hwm" | "trigger">, mid: bigint): bigint {
  const long = o.side === 0;
  if (o.hwm === 0n) {
    const active = o.trigger === 0n || (long ? mid >= o.trigger : mid <= o.trigger);
    return active ? mid : 0n;
  }
  return (long && mid > o.hwm) || (!long && mid < o.hwm) ? mid : o.hwm;
}

/** would execute_order accept this order at this oracle print (mid and confidence, 1e6) */
export function wouldTrigger(o: OrderState, mid: bigint, conf: bigint): boolean {
  const long = o.side === 0;
  const ask = mid + conf, bid = mid > conf ? mid - conf : 1n;
  switch (o.kind) {
    case ORDER_KIND.LIMIT: return long ? ask <= o.trigger : bid >= o.trigger;
    case ORDER_KIND.TAKE_PROFIT: return long ? mid >= o.trigger : mid <= o.trigger;
    case ORDER_KIND.STOP_LOSS: return long ? mid <= o.trigger : mid >= o.trigger;
    case ORDER_KIND.LIMIT_CLOSE: return long ? bid >= o.trigger : ask <= o.trigger;
    case ORDER_KIND.TRAILING_STOP: {
      const stop = trailStop({ ...o, hwm: trackedHwm(o, mid) });
      return stop !== null && (long ? mid <= stop : mid >= stop);
    }
    default: return false;
  }
}

/** a protection order whose position is gone or was replaced: the program drops it, anyone may prune it */
export function isStale(o: OrderState, pos: PositionState | undefined): boolean {
  if (!isProtection(o.kind)) return false;
  if (!pos || pos.size === 0n) return true;
  return (o.flags & ORDER_FLAG_EPOCH) !== 0 && o.epoch !== pos.epoch;
}

const samePos = (a: { owner: PublicKey; market: PublicKey; side: Side }, b: { owner: PublicKey; market: PublicKey; side: Side }) =>
  a.side === b.side && a.owner.equals(b.owner) && a.market.equals(b.market);

/** protection orders of a position (live ones only when `pos` carries an epoch) */
export function protectionOf(pos: Pick<PositionState, "owner" | "market" | "side">, orders: OrderState[]): OrderState[] {
  return orders.filter((o) => isProtection(o.kind) && samePos(o, pos));
}
/** the other protection orders of the order's position, for one cancels the other */
export function siblingsOf(o: OrderState, orders: OrderState[]): PublicKey[] {
  return orders.filter((x) => isProtection(x.kind) && !x.address.equals(o.address) && samePos(x, o)).map((x) => x.address);
}

// ---------- ticket math (floats, USD) ----------
/** PnL in USD of a position of `size` USD opened at `entry` if it closes at `price` (before fees) */
export function pnlAt(side: Side, entry: number, size: number, price: number) {
  if (!entry) return 0;
  const units = size / entry;
  return side === 0 ? units * price - size : size - units * price;
}
/** ROI on margin in percent */
export function roiAt(side: Side, entry: number, size: number, margin: number, price: number) {
  return margin > 0 ? (pnlAt(side, entry, size, price) / margin) * 100 : 0;
}
/** price that gives `pnl` USD */
export function priceForPnl(side: Side, entry: number, size: number, pnl: number) {
  if (!entry || !size) return 0;
  const units = size / entry;
  return side === 0 ? (size + pnl) / units : (size - pnl) / units;
}
/** price that gives `roi` percent on `margin` */
export function priceForRoi(side: Side, entry: number, size: number, margin: number, roi: number) {
  return priceForPnl(side, entry, size, (roi / 100) * margin);
}
/** is a take profit (gain) / stop loss (loss) price on the right side of the reference price */
export function tpValid(side: Side, ref: number, px: number) { return side === 0 ? px > ref : px < ref; }
export function slValid(side: Side, ref: number, px: number, liq: number) {
  return (side === 0 ? px < ref : px > ref) && (!liq || (side === 0 ? px > liq : px < liq));
}
/** acceptable fill price for a market order with `slipBps` tolerance */
export function acceptablePrice(buy: boolean, px: number, slipBps: number) {
  return buy ? px * (1 + slipBps / 10_000) : px * (1 - slipBps / 10_000);
}
