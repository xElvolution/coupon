import { describe, expect, test } from "bun:test";
import { DEFAULT_MOCK, simulate, clampShare } from "../src/lib/copy/mock";
import type { RoundTrip } from "../src/lib/copy/types";

const trip = (o: number, c: number, pnl: number, margin = 100, peak = 500): RoundTrip => ({ owner: "L", symbol: "SOL", side: "long", openedAt: o, closedAt: c, pnl, margin, peakSize: peak, liquidated: false });

describe("mock copy", () => {
  test("fixed margin scales by the leader's return per dollar and caps leverage", () => {
    // leader 5x, +10% on size; follower caps at 2x with $100 => $200 notional => +$20, minus 0 slippage
    const r = simulate([trip(0, 10, 50)], { ...DEFAULT_MOCK, maxLev: 2, slippage: 0, shareBps: 0 });
    expect(r.trips[0].notional).toBe(200);
    expect(r.gross).toBeCloseTo(20);
  });
  test("ratio mode follows the leader's margin", () => {
    const r = simulate([trip(0, 10, 50)], { ...DEFAULT_MOCK, mode: "ratio", ratio: 0.5, maxLev: 10, slippage: 0, shareBps: 0 });
    expect(r.trips[0].margin).toBe(50);
    expect(r.gross).toBeCloseTo(25);
  });
  test("slippage is charged in and out", () => {
    const r = simulate([trip(0, 10, 0)], { ...DEFAULT_MOCK, maxLev: 5, slippage: 0.01, shareBps: 0 });
    expect(r.gross).toBeCloseTo(-10);
  });
  test("per-trade TP and SL clip the result, loss never exceeds margin", () => {
    const s = { ...DEFAULT_MOCK, slippage: 0, shareBps: 0, tp: 0.2, sl: 0.1 };
    const r = simulate([trip(0, 10, 100), trip(11, 20, -400)], s);
    expect(r.trips.map((x) => x.pnl)).toEqual([20, -10]);
    const r2 = simulate([trip(0, 10, -1000)], { ...s, sl: 0 });
    expect(r2.trips[0].pnl).toBe(-100);
  });
  test("cumulative stop loss stops new trades; close-all cuts open ones, follow-out lets them finish", () => {
    const list = [trip(0, 10, -100), trip(5, 30, 100), trip(20, 40, 100)];
    const base = { ...DEFAULT_MOCK, slippage: 0, shareBps: 0, stopLoss: 50 };
    const follow = simulate(list, { ...base, stopMode: "follow-out" });
    expect(follow.stoppedAt).toBe(10);
    expect(follow.trips.length).toBe(2);
    expect(follow.trips[1].pnl).toBeCloseTo(100);
    expect(follow.skipped).toBe(1);
    const cut = simulate(list, { ...base, stopMode: "close-all" });
    expect(cut.trips[1].cut).toBe(true);
    expect(cut.trips[1].pnl).toBeCloseTo(0);
  });
  test("profit share defaults to 10%, is capped at 20%, and is only taken on profit", () => {
    expect(DEFAULT_MOCK.shareBps).toBe(1000);
    expect(clampShare(5000)).toBe(2000);
    const win = simulate([trip(0, 10, 100)], { ...DEFAULT_MOCK, slippage: 0, maxLev: 5 });
    expect(win.share).toBeCloseTo(10);
    expect(win.net).toBeCloseTo(90);
    const lose = simulate([trip(0, 10, -100)], { ...DEFAULT_MOCK, slippage: 0, maxLev: 5 });
    expect(lose.share).toBe(0);
  });
  test("only trips opened after the start count", () => {
    expect(simulate([trip(0, 10, 50), trip(20, 30, 50)], DEFAULT_MOCK, 15).trips.length).toBe(1);
  });
});
