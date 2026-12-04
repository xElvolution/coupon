// The calculator must agree with the on-chain math in coupon_perps (see src/lib/perps/calc.ts header).
import { test, expect } from "bun:test";
import { liqPrice, type PositionState } from "../src/lib/perps/sdk";
import { liqCalc, pnlCalc, targetCalc, CALC_DEFAULTS } from "../src/lib/perps/calc";

const P = 1_000_000n; // PRICE_SCALE
const MAINT = CALC_DEFAULTS.maintBps, FEE = CALC_DEFAULTS.feeBps;

/** Integer re-implementation of the program: open(), Position::pnl/equity, and the liquidate() threshold check. */
function open(side: 0 | 1, sizeUsd: number, collUsd: number, entryUsd: number) {
  const size = BigInt(Math.round(sizeUsd * 1e6)), collateral = BigInt(Math.round(collUsd * 1e6)), price = BigInt(Math.round(entryUsd * 1e6));
  const units = (size * P) / price;
  return { side, size, units, collateral };
}
const pnlAt = (p: { side: number; size: bigint; units: bigint }, px: bigint) => {
  const value = (p.units * px) / P;
  return p.side === 0 ? value - p.size : p.size - value;
};
const liquidatable = (p: { side: number; size: bigint; units: bigint; collateral: bigint }, px: bigint) =>
  p.collateral + pnlAt(p, px) < (p.size * BigInt(MAINT)) / 10_000n;

const cases: { side: 0 | 1; lev: number; entry: number; margin: number; extra: number }[] = [
  { side: 0, lev: 20, entry: 150, margin: 100, extra: 0 },
  { side: 0, lev: 5, entry: 67.29, margin: 250, extra: 0 },
  { side: 1, lev: 20, entry: 346.85, margin: 40, extra: 0 },
  { side: 1, lev: 3, entry: 0.8351, margin: 1000, extra: 0 },
  { side: 0, lev: 10, entry: 51731.8, margin: 500, extra: 125 },
  { side: 1, lev: 7, entry: 1551.81, margin: 80, extra: 20 },
];

for (const c of cases) {
  test(`liquidation price matches coupon_perps: ${c.side ? "short" : "long"} ${c.lev}x @ ${c.entry} +${c.extra}`, () => {
    const size = c.margin * c.lev;
    const qty = size / c.entry;
    const calc = liqCalc({ side: c.side ? "short" : "long", lev: c.lev, entry: c.entry, qty, extraMargin: c.extra, feeBps: FEE, maintBps: MAINT });
    expect(calc.price).not.toBeNull();
    const pos = open(c.side, size, c.margin + c.extra, c.entry);
    // 1. the SDK's liqPrice (itself the program formula) gives the same number
    const sdk = liqPrice(pos as unknown as Pick<PositionState, "side" | "size" | "units" | "collateral">, 0n, MAINT);
    expect(Math.abs(calc.price! - sdk) / sdk).toBeLessThan(1e-4);
    // 2. integer program check: healthy a hair on the safe side, liquidatable a hair past the price
    const px = BigInt(Math.round(calc.price! * 1e6));
    const tick = px / 10_000n + 1n; // 1 bp window absorbs integer rounding of units
    const safe = c.side === 0 ? px + tick : px - tick;
    const past = c.side === 0 ? px - tick : px + tick;
    expect(liquidatable(pos, safe)).toBe(false);
    expect(liquidatable(pos, past)).toBe(true);
  });
}

test("a 1x long liquidates only near zero", () => {
  const r = liqCalc({ side: "long", lev: 1, entry: 100, qty: 1, feeBps: FEE, maintBps: MAINT });
  expect(r.price).not.toBeNull(); // 1x long liquidates only near zero: (2.5 + 100 - 100) / 1 = 2.5
  expect(r.price!).toBeCloseTo(2.5, 6);
});

test("pnl, fees and roi follow the program (fee on entry notional, open and close)", () => {
  const r = pnlCalc({ side: "long", lev: 10, entry: 100, exit: 110, margin: 100, feeBps: FEE, maintBps: MAINT });
  expect(r.size).toBe(1000);
  expect(r.gross).toBeCloseTo(100, 8);
  expect(r.fees).toBeCloseTo(1.2, 8);
  expect(r.roi).toBeCloseTo(0.988, 8);
  const s = pnlCalc({ side: "short", lev: 10, entry: 100, exit: 110, margin: 100, feeBps: FEE, maintBps: MAINT });
  expect(s.gross).toBeCloseTo(-100, 8);
});

test("target price returns the requested ROI after fees (round trip through pnlCalc)", () => {
  for (const side of ["long", "short"] as const) {
    for (const roi of [0.1, 0.5, 1, 2]) {
      const t = targetCalc({ side, lev: 10, entry: 250, roi, feeBps: FEE, maintBps: MAINT });
      const back = pnlCalc({ side, lev: 10, entry: 250, exit: t.price!, margin: 100, feeBps: FEE, maintBps: MAINT });
      expect(back.roi).toBeCloseTo(roi, 8);
    }
  }
});
