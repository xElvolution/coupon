// Live facts for the alert evaluator, read on the server from the same sources the app uses.
import { Connection, PublicKey } from "@solana/web3.js";
import { getSnapshot } from "../cache";
import { dividendInfo } from "../dividends";
import { perpsState } from "../perps/server";
import { PerpsClient } from "../perps/sdk";
import { positionView } from "../../components/perps/view";
import { PRO } from "../pro/deployment";
import { LendClient, loanDebt, projectIndex } from "../pro/sdk";
import { CouponVault } from "../vault/sdk";
import { DEPLOYMENT_ALL, RPC_URL } from "../vault/deployment";
import type { Facts } from "./evaluate";

export type Shared = Omit<Facts, "perps" | "loans"> & { perpsState: Awaited<ReturnType<typeof perpsState>> | null };

export async function sharedFacts(): Promise<Shared> {
  const now = Date.now();
  const [snap, ps] = await Promise.all([getSnapshot().catch(() => null), perpsState().catch(() => null)]);
  const prices: Record<string, number> = {};
  const dividends: Facts["dividends"] = {};
  for (const m of snap?.markets ?? []) {
    if (m.xPrice) prices[m.x] = m.xPrice;
    const d = dividendInfo(m, now);
    if (d.next) dividends[m.x] = { x: m.x, under: m.under, at: d.next.at, kind: d.next.kind };
  }
  for (const m of ps?.markets ?? []) if (m.price > 0) prices[m.symbol] = m.price;
  return { now, prices, dividends, competitionsOpen: process.env.COMPETITIONS_OPEN === "1", perpsState: ps };
}

export async function ownerFacts(conn: Connection, sh: Shared, owners: { wallet?: string; perps?: string }): Promise<Pick<Facts, "perps" | "loans">> {
  const perps: Facts["perps"] = [];
  const loans: Facts["loans"] = [];
  const ps = sh.perpsState;
  if (owners.perps && ps?.live) {
    try {
      const client = new PerpsClient(new PublicKey(ps.programId));
      for (const p of await client.fetchPositions(conn, new PublicKey(owners.perps))) {
        const m = ps.markets.find((x) => x.market === p.market.toBase58());
        const v = positionView(p, m, ps);
        if (m && v) perps.push({ symbol: m.symbol, side: p.side === 0 ? "long" : "short", mark: v.mark, liq: v.liq });
      }
    } catch { /* RPC hiccup: skip this pass */ }
  }
  if (owners.wallet && PRO && DEPLOYMENT_ALL) {
    try {
      const lend = new LendClient(new CouponVault(DEPLOYMENT_ALL), PRO.lend);
      const mine = await lend.readLoans(conn, new PublicKey(owners.wallet));
      if (mine.length) {
        const c = await lend.readConfig(conn);
        const deps = DEPLOYMENT_ALL.markets.filter((m) => PRO!.lendMarkets.includes(m.symbol));
        const ms = await lend.readMarkets(conn, deps);
        if (c) {
          const index = projectIndex(c.config, c.cash, Math.floor(Date.now() / 1000));
          for (const l of mine) {
            const row = ms.find((x) => x.market?.address.equals(l.market));
            if (!row?.market) continue;
            const debt = Number(loanDebt(l, index)) / 1e6;
            const value = (Number(l.collateral) / 1e8) * (Number(row.market.riskD) / 1e6);
            if (debt > 0) loans.push({ symbol: row.m.symbol, debt, health: (value * row.market.liqBps) / 10_000 / debt });
          }
        }
      }
    } catch { /* skip */ }
  }
  return { perps, loans };
}

export const alertsConn = () => new Connection(process.env.KEEPER_RPC || RPC_URL, "confirmed");
