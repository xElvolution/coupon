// Term pool keeper, run by the daily cron (/api/keeper) and scripts/term-keeper.ts.
//  1. once a payout date has passed, claim the dividend income the pool's coupons earned (paid to LPs)
//  2. refresh face / payout date from the dividend calendar when they drift (payout passed, the
//     projected dividends moved by more than 0.5%, or the value weighted payout moved by a day).
//     The program keeps the implied rate continuous across a terms update.
import { Connection, Keypair, Transaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import type { MarketSnapshot } from "../types";
import { CouponVault, type Deployment } from "../vault/sdk";
import { TermClient, type TermDeployment } from "./sdk";
import { couponTerms } from "./core";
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
    const face = BigInt(Math.round(t.face * 1e6));
    if (!admin) { rows.push({ step: "set terms", market: m.symbol, skipped: "dry run", face: t.face, payoutTs: t.payoutTs }); continue; }
    const sig = await send([tc.setTerms(admin.publicKey, m, face, t.payoutTs, t.nextTs)]).catch((e) => `failed: ${String(e?.message ?? e).slice(0, 120)}`);
    rows.push({ step: "set terms", market: m.symbol, sig, face: t.face, payoutTs: t.payoutTs });
  }
  return rows;
}
