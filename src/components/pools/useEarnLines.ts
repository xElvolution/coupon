"use client";
// Portfolio rows for liquidity: LP in the wallet, LP staked in farms (with pending USDC) and Earn
// vault shares, valued at each pool's own reserves.
import { lpValue } from "@/lib/pools/core";
import { pendingOf } from "@/lib/farm/sdk";
import { usePools } from "./kit";

export type EarnLine = { k: string; sub: string; v: number; href: string; logo?: string; sub2?: string };

export function useEarnLines() {
  const { defs, reserves, user } = usePools();
  const lines: EarnLine[] = [];
  for (const p of defs) {
    const u = user?.[p.id], r = reserves(p);
    if (!u || !r) continue;
    const lv = lpValue(r) ?? 0;
    const pair = `${p.under}${p.side === "d" ? "-D" : "-P"}/USDC`;
    if (u.lpBal > 0n) lines.push({ k: `${pair} LP`, logo: p.symbol, sub: "Liquidity pool", v: (Number(u.lpBal) / 1e8) * lv, href: `/app/pools/${p.id}`, sub2: `${(Number(u.lpBal) / 1e8).toFixed(6)} LP` });
    if (u.stake && (u.stake.amount > 0n || u.pending > 0n)) lines.push({ k: `${pair} Farm`, logo: p.symbol, sub: `Staked LP · ${(Number(u.pending) / 1e6).toFixed(4)} USDC pending`, v: (Number(u.stake.amount) / 1e8) * lv + Number(u.pending) / 1e6, href: `/app/farms/${p.id}`, sub2: `${(Number(u.stake.amount) / 1e8).toFixed(6)} LP` });
    if (u.vaultPos && u.vaultPos.shares > 0n && u.vault && u.vault.totalShares > 0n) {
      const lp = (Number(u.vaultPos.shares) * Number(u.vault.totalLp)) / Number(u.vault.totalShares) / 1e8;
      const pend = u.vaultStake && u.farm ? Number(pendingOf(u.vaultStake, u.farm)) / 1e6 : 0;
      const share = Number(u.vaultPos.shares) / Number(u.vault.totalShares);
      lines.push({ k: `${p.under} share vault`, logo: p.symbol, sub: "Earn vault · auto compound", v: lp * lv + pend * share, href: `/app/earn/${p.id}`, sub2: `${(Number(u.vaultPos.shares) / 1e8).toFixed(6)} shares` });
    }
  }
  lines.sort((a, b) => b.v - a.v);
  return { lines, total: lines.reduce((t, l) => t + l.v, 0) };
}
