import { dividendMicro, maxPayoutMicro, type FloorConfig, type FloorCoverState, type FloorSeries } from "@/lib/floor/sdk";

/** The nine user-facing states of a cover (STUDY 6.5.5). Quoted and Signing live in the form. */
export type CoverPhase = "active" | "due" | "recording" | "paid" | "nothing" | "ended-nodiv" | "ended-corporate" | "settle-now" | "delayed";
export type CoverChip = "Active" | "Dividend due" | "Paid" | "No payout needed" | "Ended";

/** How long after a cover becomes due before it counts as late (the keeper runs every few minutes). */
export const DELAY_AFTER_SEC = 6 * 3_600;
export const DUE_WITHIN_SEC = 14 * 86_400;

export type CoverView = {
  phase: CoverPhase;
  chip: CoverChip;
  floor: number; shares: number; fee: number; max: number;
  /** dividend per share recorded, or seen on chain and waiting to be paid */
  dividend: number | null;
  payout: number | null;
  /** seconds when "no dividend" starts paying */
  dueAt: number;
  /** anyone, including the owner, can settle this cover now */
  settleable: boolean;
};

export function coverView(c: FloorCoverState, s: FloorSeries | undefined, cfg: FloorConfig | null, mNow: bigint | undefined, now: number): CoverView {
  const floor = Number(c.floorMicro) / 1e6, shares = Number(c.shares) / 1e8, fee = Number(c.fee) / 1e6;
  const max = Number(maxPayoutMicro(c.floorMicro, c.shares)) / 1e6;
  const dueAt = Math.max(c.maturity, c.exTs + (cfg?.grace ?? 0));
  const base = { floor, shares, fee, max, dueAt };
  if (c.state === 2) return { ...base, phase: "ended-corporate", chip: "Ended", dividend: null, payout: Number(c.payout) / 1e6, settleable: false };
  if (c.state === 1) {
    const payout = Number(c.payout) / 1e6;
    const dividend = Number(c.actualMicro) / 1e6;
    if (c.mEnd <= c.m0) return { ...base, phase: "ended-nodiv", chip: "Paid", dividend: 0, payout, settleable: false };
    return { ...base, phase: payout > 0 ? "paid" : "nothing", chip: payout > 0 ? "Paid" : "No payout needed", dividend, payout, settleable: false };
  }
  const rose = mNow != null && mNow > c.m0;
  if (rose) {
    const fresh = !!s && !!cfg && s.priceMicro > 0n && now - s.priceTs <= cfg.maxAge;
    const dividend = s && s.priceMicro > 0n ? Number(dividendMicro(c.m0, mNow as bigint, s.priceMicro)) / 1e6 : null;
    return { ...base, phase: "recording", chip: "Dividend due", dividend, payout: null, settleable: fresh };
  }
  if (now >= dueAt) {
    return { ...base, phase: now - dueAt > DELAY_AFTER_SEC ? "delayed" : "settle-now", chip: "Dividend due", dividend: 0, payout: null, settleable: true };
  }
  if (c.exTs - now <= DUE_WITHIN_SEC) return { ...base, phase: "due", chip: "Dividend due", dividend: null, payout: null, settleable: false };
  return { ...base, phase: "active", chip: "Active", dividend: null, payout: null, settleable: false };
}

/** Pure what-if: what this cover pays for a given dividend per share. */
export function whatIf(floor: number, shares: number, dividend: number) {
  return Math.max(0, floor - dividend) * shares;
}
