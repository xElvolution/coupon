import { describe, expect, test } from "bun:test";
import {
  PYTH_GRACE_S, WATCHDOG_S, CLOSING_SOON_S, ROLLOVER, TWAP_S, MIN_POOL_USD,
  decodeMemo, encodeMemo, twapBefore, twapFallback, nextDailyEnd, nextWeeklyEnd, overdue, parseQuestion, phaseOf, planRollover, priceSettlement, sideFor, strikeFor,
  type PricePoint,
} from "../src/lib/predict/settle";
import { priceQuestion } from "../src/lib/predict/spec";
import { secretEquals } from "../src/lib/predict/secret";

const END = 1795813200; // SPYx above $700 at Nov 27 21:00 UTC
const FEED = "2817b78438c769357182c04346fddaad1178c82f4048828fe0997c3c64624e14";
const MINT = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
/** what mainnet returned for this feed: the push account last published on Nov 11, before the end */
const stalePyth = async (): Promise<PricePoint | null> => ({ price: 755.7, observedAt: 1794388350, source: "pyth-push-account", ref: "push" });
const noPyth = async () => null;
const twapAt = (price = 735.35) => async () => ({ point: { price, observedAt: END, source: "xstock-twap-mainnet", ref: "twap" } as PricePoint });
type C = [number, number, number, number, number, number];
/** one candle per minute over the window at `px`, optionally ending `gapMin` minutes before the end */
const minutes = (px: number, opts: { every?: number; gapMin?: number; spikeAt?: number; spike?: number } = {}): C[] => {
  const out: C[] = [];
  for (let t = END - TWAP_S - 300; t < END - (opts.gapMin ?? 0) * 60; t += 60 * (opts.every ?? 1)) out.push([t, px, px, px, t === opts.spikeAt ? opts.spike! : px, 1000]);
  return out;
};
const deep = (pool: string, candles: C[], reserveUsd = 250_000) => ({ pool, reserveUsd, candles });

describe("settlement (regression: markets stuck on Settling)", () => {
  test("a stale Pyth push account no longer blocks settlement forever", async () => {
    // before the fix the resolver only accepted Pyth and waited forever for a print that never came
    const r = await priceSettlement(FEED, MINT, END, 700, { now: END + 7 * 86400, pyth: stalePyth, dex: twapAt() });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.point.source).toBe("xstock-twap-mainnet");
      expect(sideFor(r.point.price, 700)).toBe("yes");
    }
  });

  test("a fresh Pyth print at or after the end always wins", async () => {
    const r = await priceSettlement(FEED, MINT, END, 700, { now: END + 3600, pyth: async () => ({ price: 701, observedAt: END + 1, source: "pyth-hermes", ref: "h" }), dex: twapAt(699) });
    expect(r.ok && r.point.source).toBe("pyth-hermes");
  });

  test("inside the grace window it waits for Pyth instead of falling back", async () => {
    const r = await priceSettlement(FEED, MINT, END, 700, { now: END + 60, pyth: noPyth, dex: twapAt() });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.retryAt).toBe(END + PYTH_GRACE_S);
  });

  test("never settles on a missing, refused or broken fallback", async () => {
    const opts = { now: END + 3600, pyth: noPyth };
    expect((await priceSettlement(FEED, MINT, END, 700, { ...opts, dex: noPyth })).ok).toBe(false);
    expect((await priceSettlement(FEED, MINT, END, 700, { ...opts, dex: async () => ({ reason: "thin" }) })).ok).toBe(false);
    expect((await priceSettlement(FEED, MINT, END, 700, { now: END + 3600, pyth: async () => { throw new Error("401"); }, dex: async () => { throw new Error("429"); } })).ok).toBe(false);
    const future = async () => ({ point: { price: 800, observedAt: END + 30, source: "x", ref: "" } });
    expect((await priceSettlement(FEED, MINT, END, 700, { ...opts, dex: future })).ok).toBe(false);
  });

  test("a fallback price within 1% of the strike waits for Pyth", async () => {
    const r = await priceSettlement(FEED, MINT, END, 735, { now: END + 3600, pyth: noPyth, dex: twapAt(738) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("too close");
  });

  test("not before the end", async () => {
    expect((await priceSettlement(FEED, MINT, END, 700, { now: END - 1, pyth: noPyth, dex: twapAt() })).ok).toBe(false);
  });
});

describe("TWAP fallback resists manipulation (security fix)", () => {
  test("a one minute spike at the end barely moves a 30 min TWAP", () => {
    const t = twapBefore(minutes(735, { spikeAt: END - 60, spike: 2000 }), END)!;
    // 29 minutes at 735 and one at 2000 average to 777, versus 2000 with the old last close rule
    expect(t.twap).toBeCloseTo((735 * 29 + 2000) / 30, 6);
    expect(t.traded).toBe(30);
  });
  test("ignores candles at or after the end and carries prices over quiet minutes", () => {
    const c: C[] = [[END - TWAP_S - 120, 700, 700, 700, 700, 1], [END - 600, 710, 710, 710, 710, 1], [END, 9999, 9999, 9999, 9999, 1]];
    const t = twapBefore(c, END)!;
    expect(t.twap).toBeCloseTo((700 * 20 + 710 * 10) / 30, 6);
    expect(t.traded).toBe(1);
  });
  test("a manipulated thin pool is ignored and one deep pool alone is not enough", () => {
    const thin = { pool: "thin", reserveUsd: 5_000, candles: minutes(5000) };
    const r = twapFallback([deep("a", minutes(735)), thin], END);
    expect("reason" in r).toBe(true);
  });
  test("two deep pools that agree settle on their median TWAP", () => {
    const r = twapFallback([deep("a", minutes(735)), deep("b", minutes(737)), { pool: "thin", reserveUsd: MIN_POOL_USD - 1, candles: minutes(9000) }], END);
    expect("point" in r && r.point.price).toBeCloseTo(736, 6);
    expect("point" in r && r.point.observedAt).toBe(END);
  });
  test("pools that disagree by more than 2% are refused", () => {
    const r = twapFallback([deep("a", minutes(735)), deep("b", minutes(780))], END);
    expect("reason" in r && r.reason).toContain("disagree");
  });
  test("stale or sparse pools are refused", () => {
    expect("reason" in twapFallback([deep("a", minutes(735, { gapMin: 15 })), deep("b", minutes(735, { gapMin: 15 }))], END)).toBe(true);
    expect("reason" in twapFallback([deep("a", minutes(735, { every: 5 })), deep("b", minutes(735, { every: 5 }))], END)).toBe(true);
  });
});

describe("cron secret", () => {
  test("constant time compare accepts only the exact secret", () => {
    expect(secretEquals("Bearer s3cret", "Bearer s3cret")).toBe(true);
    expect(secretEquals("Bearer s3cre", "Bearer s3cret")).toBe(false);
    expect(secretEquals("", "Bearer s3cret")).toBe(false);
    expect(secretEquals(null, "Bearer s3cret")).toBe(false);
    expect(secretEquals("x", "")).toBe(false);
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
