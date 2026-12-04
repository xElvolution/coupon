import { describe, expect, test } from "bun:test";
import {
  DEX_WINDOW_S, PYTH_GRACE_S, WATCHDOG_S, CLOSING_SOON_S, ROLLOVER,
  decodeMemo, encodeMemo, lastCloseBefore, nextDailyEnd, nextWeeklyEnd, overdue, parseQuestion, phaseOf, planRollover, priceSettlement, sideFor, strikeFor,
  type PricePoint,
} from "../src/lib/predict/settle";
import { priceQuestion } from "../src/lib/predict/spec";

const END = 1795813200; // SPYx above $700 at Nov 27 21:00 UTC
const FEED = "2817b78438c769357182c04346fddaad1178c82f4048828fe0997c3c64624e14";
const MINT = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
/** what mainnet returned for this feed: the push account last published on Nov 11, before the end */
const stalePyth = async (): Promise<PricePoint | null> => ({ price: 755.7, observedAt: 1794388350, source: "pyth-push-account", ref: "push" });
const noPyth = async () => null;
const dexAt = (observedAt: number, price = 735.35) => async (): Promise<PricePoint | null> => ({ price, observedAt, source: "xstock-dex-mainnet", ref: "raydium-clmm:pool" });

describe("settlement (regression: markets stuck on Settling)", () => {
  test("a stale Pyth push account no longer blocks settlement forever", async () => {
    // before the fix the resolver only accepted Pyth and waited forever for a print that never came
    const r = await priceSettlement(FEED, MINT, END, { now: END + 7 * 86400, pyth: stalePyth, dex: dexAt(END - 180) });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.point.source).toBe("xstock-dex-mainnet");
      expect(sideFor(r.point.price, 700)).toBe("yes");
    }
  });

  test("a fresh Pyth print at or after the end always wins", async () => {
    const r = await priceSettlement(FEED, MINT, END, { now: END + 60, pyth: async () => ({ price: 701, observedAt: END + 1, source: "pyth-hermes", ref: "h" }), dex: dexAt(END - 60, 699) });
    expect(r.ok && r.point.source).toBe("pyth-hermes");
  });

  test("inside the grace window it waits for Pyth instead of falling back", async () => {
    const r = await priceSettlement(FEED, MINT, END, { now: END + 60, pyth: noPyth, dex: dexAt(END - 60) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.retryAt).toBe(END + PYTH_GRACE_S);
  });

  test("never settles on a made up or out of window price", async () => {
    const tooOld = await priceSettlement(FEED, MINT, END, { now: END + 3600, pyth: noPyth, dex: dexAt(END - DEX_WINDOW_S - 1) });
    expect(tooOld.ok).toBe(false);
    const afterEnd = await priceSettlement(FEED, MINT, END, { now: END + 3600, pyth: noPyth, dex: dexAt(END + 30) });
    expect(afterEnd.ok).toBe(false);
    const none = await priceSettlement(FEED, MINT, END, { now: END + 3600, pyth: noPyth, dex: noPyth });
    expect(none.ok).toBe(false);
    const broken = await priceSettlement(FEED, MINT, END, { now: END + 3600, pyth: async () => { throw new Error("401"); }, dex: async () => { throw new Error("429"); } });
    expect(broken.ok).toBe(false);
  });

  test("not before the end", async () => {
    expect((await priceSettlement(FEED, MINT, END, { now: END - 1, pyth: noPyth, dex: dexAt(END - 60) })).ok).toBe(false);
  });

  test("candles: last close that started before the end, inside the window", () => {
    const c: [number, number, number, number, number, number][] = [
      [END - DEX_WINDOW_S - 60, 1, 1, 1, 650, 1],
      [END - 240, 1, 1, 1, 733.4, 1],
      [END - 60, 1, 1, 1, 735.2, 1],
      [END, 1, 1, 1, 999, 1],
    ];
    expect(lastCloseBefore(c, END)).toEqual({ price: 735.2, ts: END });
    expect(lastCloseBefore([[END - DEX_WINDOW_S - 60, 1, 1, 1, 650, 1]], END)).toBeNull();
  });
});

describe("UI phases never show an open ended Settling", () => {
  const base = { endTs: END, resolved: false, winner: null, kind: "price" as const };
  test("live and closing soon", () => {
    expect(phaseOf(base, END - CLOSING_SOON_S - 10).phase).toBe("live");
    expect(phaseOf(base, END - 600).phase).toBe("closing");
  });
  test("resolving is time boxed, with a reason and an ETA", () => {
    const p = phaseOf(base, END + 120);
    expect(p.phase).toBe("resolving");
    expect(p.eta).toBeGreaterThan(0);
    expect(p.detail.length).toBeGreaterThan(10);
    for (const late of [WATCHDOG_S + 1, 86400, 30 * 86400]) expect(phaseOf(base, END + late).phase).toBe("delayed");
  });
  test("settled and claimed", () => {
    const s = { ...base, resolved: true, winner: "yes" as const };
    expect(phaseOf(s, END + 999999).label).toBe("Settled YES");
    expect(phaseOf(s, END + 999999, { claimed: true }).phase).toBe("claimed");
  });
});

describe("watchdog", () => {
  test("flags ended markets left unresolved past the window", () => {
    const ms = [
      { market: "a", question: "q", endTs: END, resolved: false },
      { market: "b", question: "q", endTs: END, resolved: true },
      { market: "c", question: "q", endTs: END + 10_000, resolved: false },
    ];
    expect(overdue(ms, END + WATCHDOG_S + 5).map((x) => x.market)).toEqual(["a"]);
  });
});

describe("rollover", () => {
  const now = 1796373000; // Fri Dec 4 2026 08:30 UTC
  test("weekly ends on Friday 21:00 UTC, dailies on weekdays", () => {
    const w = nextWeeklyEnd(now);
    expect(new Date(w * 1000).getUTCDay()).toBe(5);
    expect(new Date(w * 1000).getUTCHours()).toBe(21);
    expect(w - now).toBeGreaterThanOrEqual(ROLLOVER.minRunS);
    // too close to the next close: roll to the following week
    expect(nextWeeklyEnd(w - 3600)).toBe(w + 7 * 86400);
    const d = nextDailyEnd(w + 60);
    expect([1, 2, 3, 4, 5]).toContain(new Date(d * 1000).getUTCDay());
  });
  test("idempotent: a second plan after creating the first is empty", () => {
    const open = [{ kind: "price" as const, symbol: "MSFTx", endTs: nextWeeklyEnd(now), resolved: false }];
    const first = planRollover(open, now);
    expect(first.map((p) => p.symbol).sort()).toEqual(["AAPLx", "NVDAx", "SPYx", "TSLAx"]);
    const after = [...open, ...first.map((p) => ({ kind: "price" as const, symbol: p.symbol, endTs: p.endTs, resolved: false }))];
    expect(planRollover(after, now)).toEqual([]);
  });
  test("next week also opens a SPYx daily", () => {
    const sat = 1796590800; // Sat Dec 6 21:00 UTC
    const plan = planRollover([], sat);
    expect(plan.filter((p) => p.cadence === "daily").map((p) => p.symbol)).toEqual(["SPYx"]);
    expect(plan.filter((p) => p.cadence === "weekly")).toHaveLength(5);
  });
  test("strikes near spot, names round trip", () => {
    expect(strikeFor(731.3)).toBe(730);
    expect(strikeFor(42.6)).toBe(43);
    const q = priceQuestion("SPYx", 730, nextWeeklyEnd(now));
    expect(Buffer.byteLength(q)).toBeLessThanOrEqual(64);
    expect(parseQuestion(q)).toEqual({ kind: "price", symbol: "SPYx", strike: 730 });
    expect(parseQuestion("QQQx pays a dividend by Dec 31 23:00 UTC?")).toEqual({ kind: "dividend", symbol: "QQQx" });
  });
});

describe("resolve memo", () => {
  test("round trips through the memo program log line", () => {
    const m = { side: "yes" as const, source: "xstock-dex-mainnet", value: 735.3453, observedAt: END - 180, ref: "raydium-clmm:6tru@1795813020=733.4074" };
    const raw = encodeMemo(m);
    const log = `Program log: Memo (len ${raw.length}): "${raw.replace(/"/g, '\\"')}"`;
    expect(decodeMemo(["Program log: Instruction: ResolveMarket", log])).toEqual(m);
    expect(decodeMemo(["Program log: Memo (len 5): \"hello\""])).toBeNull();
  });
});
