import { describe, expect, test } from "bun:test";
import { secretEquals } from "../src/lib/security";
import { harvestMinLp, pendingOf, farmAt, streamingOf, type FarmState, type StakeState } from "../src/lib/farm/sdk";
import { stepTerms } from "../src/lib/term/keeper";

const farm = (o: Partial<FarmState>): FarmState => ({ lpMint: "", pool: "", totalStaked: 100n, totalWeight: 100n, acc: 0n, undistributed: 0n, totalSwept: 0n, totalClaimed: 0n, lastSweepTs: 0, sweeps: 0, createdTs: 0, bySource: [], rewardRate: 0n, periodFinish: 0, lastUpdate: 0, ...o });
const stake: StakeState = { amount: 50n, weight: 50n, debt: 0n, pending: 0n, claimed: 0n, boostBps: 0 };

describe("keeper secret", () => {
  test("constant time compare", () => {
    expect(secretEquals("Bearer abc", "Bearer abc")).toBe(true);
    expect(secretEquals("Bearer abd", "Bearer abc")).toBe(false);
    expect(secretEquals("Bearer", "Bearer abc")).toBe(false);
    expect(secretEquals(null, "Bearer abc")).toBe(false);
  });
});

describe("farm stream mirror", () => {
  // 604.8 USDC over 7 days = 1000 raw per second
  const f = farm({ rewardRate: 1_000n * 1_000_000_000n, periodFinish: 1_000 + 604_800, lastUpdate: 1_000 });
  test("pending grows per second, half the farm gets half", () => {
    expect(pendingOf(stake, f, 1_000)).toBe(0n);
    expect(pendingOf(stake, f, 1_010)).toBe(5_000n);
    expect(streamingOf(f, 1_010)).toBe(604_790_000n);
  });
  test("stops at the end of the period", () => {
    expect(pendingOf(stake, f, 1_000 + 604_800 + 50)).toBe(302_400_000n);
    expect(farmAt(farm({ ...f, totalWeight: 0n }), 1_100).undistributed).toBe(100_000n);
  });
});

describe("harvest min_lp", () => {
  test("values the zapped USDC at the LP price less 2%", () => {
    // pool 1000 USDC, 100 LP: 10 USDC zapped is worth 0.5 LP
    expect(harvestMinLp(10_000_000n, 0, 0n, { usdc: 1_000_000_000n, supply: 100_00000000n })).toBe(49_000_000n);
    expect(harvestMinLp(10_000_000n, 1_000, 1_000_000n, { usdc: 1_000_000_000n, supply: 100_00000000n })).toBe(49_000_000n);
    expect(harvestMinLp(500n, 0, 0n, { usdc: 1n, supply: 1n })).toBe(0n);
  });
});

describe("term keeper steps inside the program bounds", () => {
  const cur = { face: 1, payoutTs: 10_000_000, nextTs: 9_000_000, termsTs: 0 };
  test("waits 6 h between updates", () => {
    expect(stepTerms({ ...cur, termsTs: 100 }, { face: 1.01, payoutTs: 10_000_000, nextTs: 9_000_000 }, 100 + 6 * 3600 - 1)).toBeNull();
  });
  test("clamps face to ±5% and the payout move to 30 days", () => {
    const s = stepTerms(cur, { face: 1.5, payoutTs: 20_000_000, nextTs: 9_000_000 }, 1_000_000)!;
    expect(s.faceRaw).toBe(1_050_000n);
    expect(s.payoutTs).toBe(10_000_000 + 30 * 86_400);
    expect(s.clamped).toBe(true);
    expect(stepTerms(cur, { face: 0.5, payoutTs: 10_000_000, nextTs: 9_000_000 }, 1_000_000)!.faceRaw).toBe(950_000n);
  });
  test("after a payout the face may drop up to 60%", () => {
    const s = stepTerms(cur, { face: 0.3, payoutTs: 30_000_000, nextTs: 25_000_000 }, 9_500_000)!;
    expect(s.faceRaw).toBe(400_000n);
    expect(s.payoutTs).toBe(30_000_000);
  });
  test("small drift passes through unclamped", () => {
    const s = stepTerms(cur, { face: 1.02, payoutTs: 10_100_000, nextTs: 9_050_000 }, 1_000_000)!;
    expect(s.clamped).toBe(false);
    expect(s.faceRaw).toBe(1_020_000n);
  });
});
