// Term pool keeper, run by the daily cron (/api/keeper) and scripts/term-keeper.ts.
//  1. once a payout date has passed, claim the dividend income the pool's coupons earned (paid to LPs)
//  2. refresh face / payout date from the dividend calendar when they drift (payout passed, the
//     projected dividends moved by more than 0.5%, or the value weighted payout moved by a day).
//     The program keeps the implied rate continuous across a terms update, and bounds it: updates at
//     least 6 h apart, face within ±5% (down to -60% once a payout has passed), payout date moved by
//     at most 30 days. The keeper walks toward the calendar value inside those bounds (`stepTerms`).
import { Connection, Keypair, Transaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import type { MarketSnapshot } from "../types";
import { CouponVault, type Deployment } from "../vault/sdk";
import { TermClient, type TermDeployment } from "./sdk";
import { couponTerms } from "./core";

/** Mirrors coupon_term check_terms_step */
export const TERMS = { minInterval: 6 * 3600, faceStepBps: 500, faceDropAfterPayoutBps: 6000, maxPayoutShift: 30 * 86_400 } as const;
/**
 * The terms update the program accepts on the way to `want`: null while the 6 h spacing runs,
 * otherwise face clamped to ±5% of the current face (-60% / +5% after a payout passed), the payout
 * date moved at most 30 days, and next payout never earlier than the current one.
 */
export function stepTerms(cur: { face: number; payoutTs: number; nextTs: number; termsTs: number }, want: { face: number; payoutTs: number; nextTs: number }, now: number) {
  if (now - cur.termsTs < TERMS.minInterval) return null;
  const paid = now >= cur.nextTs;
  const lo = cur.face * (1 - (paid ? TERMS.faceDropAfterPayoutBps : TERMS.faceStepBps) / 10_000);
  const hi = cur.face * (1 + TERMS.faceStepBps / 10_000);
  // whole micro USDC inside the bounds
  const faceRaw = BigInt(Math.min(Math.floor(hi * 1e6), Math.max(Math.ceil(lo * 1e6), Math.round(want.face * 1e6))));
  const payoutTs = paid ? want.payoutTs : Math.min(cur.payoutTs + TERMS.maxPayoutShift, Math.max(cur.payoutTs - TERMS.maxPayoutShift, want.payoutTs));
  const nextTs = Math.min(payoutTs, Math.max(cur.nextTs, want.nextTs));
  return { faceRaw, face: Number(faceRaw) / 1e6, payoutTs, nextTs, clamped: Number(faceRaw) !== Math.round(want.face * 1e6) || payoutTs !== want.payoutTs };
}
import { withRetry } from "../farm/revenue";

export type TermKeeperRow = { step: string; market: string; sig?: string; skipped?: string; face?: number; payoutTs?: number };

export async function runTermKeeper(conn: Connection, dep: Deployment, tdep: TermDeployment, snap: { markets: MarketSnapshot[] }, admin: Keypair | null): Promise<TermKeeperRow[]> {
  const rows: TermKeeperRow[] = [];
  const vault = new CouponVault(dep);
  const tc = new TermClient(vault, tdep);
  const ms = dep.markets.filter((m) => !m.testOnly && tdep.pools[m.symbol]);
  const infos = await withRetry(() => conn.getMultipleAccountsInfo([...tc.readKeys(ms), ...ms.map((m) => vault.keys(m).market)], "confirmed"));
  const pools = tc.parse(ms, infos.slice(0, ms.length * 4).map((i) => (i ? Buffer.from(i.data) : null)));
  const now = Math.floor(Date.now() / 1000);
  const send = (ixs: TransactionInstruction[]) => withRetry(() => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [admin!], { commitment: "confirmed" }));
  for (const [i, m] of ms.entries()) {
    const s = pools[m.symbol];
    const mk = infos[ms.length * 4 + i];
    const sm = snap.markets.find((x) => x.x === m.symbol);
    if (!s || !mk || !sm) { rows.push({ step: "term", market: m.symbol, skipped: "pool or market data unavailable" }); continue; }
    if (now >= s.nextTs) {
      if (!admin) rows.push({ step: "claim income", market: m.symbol, skipped: "dry run" });
      else rows.push({ step: "claim income", market: m.symbol, sig: await send([tc.claimIncome(admin.publicKey, m)]).catch((e) => `failed: ${String(e?.message ?? e).slice(0, 120)}`) });
    }
    const t = couponTerms(sm, Number(Buffer.from(mk.data).readBigInt64LE(128)));
    if (!t) { rows.push({ step: "terms", market: m.symbol, skipped: "no dividend projected before maturity" }); continue; }
    const drift = Math.abs(t.face - s.face) / s.face > 0.005 || Math.abs(t.payoutTs - s.payoutTs) > 86_400 || now >= s.nextTs;
    if (!drift) { rows.push({ step: "terms", market: m.symbol, skipped: "up to date" }); continue; }
    // after claiming income the pool's next payout is in the past: the program requires next_ts > now
    const st = stepTerms(s, t, now);
    if (!st) { rows.push({ step: "terms", market: m.symbol, skipped: `last update under 6 h ago (${new Date(s.termsTs * 1000).toISOString()})` }); continue; }
    if (!admin) { rows.push({ step: "set terms", market: m.symbol, skipped: `dry run${st.clamped ? " (clamped toward the calendar)" : ""}`, face: st.face, payoutTs: st.payoutTs }); continue; }
    const sig = await send([tc.setTerms(admin.publicKey, m, st.faceRaw, st.payoutTs, st.nextTs)]).catch((e) => `failed: ${String(e?.message ?? e).slice(0, 120)}`);
    rows.push({ step: st.clamped ? "set terms (clamped)" : "set terms", market: m.symbol, sig, face: st.face, payoutTs: st.payoutTs });
  }
  return rows;
}
