"use client";
import Link from "next/link";
import { usePools, EarnNav, PairLogo, Stat, usd, pct, spAmt, DASH, Note } from "@/components/pools/kit";
import { HowItWorks } from "@/components/pools/HowItWorks";
import { harvestCycle, lpValue } from "@/lib/pools/core";

export default function EarnPage() {
  const { defs, vaultStat, reserves, user, data } = usePools();
  const rows = defs.filter((p) => p.side === "p").map((p) => {
    const vs = vaultStat(p.id), r = reserves(p), u = user?.[p.id];
    const lv = r ? lpValue(r) ?? 0 : 0;
    const totalLp = u?.vault ? Number(u.vault.totalLp) / 1e8 : vs?.totalLp ?? 0;
    const totalShares = u?.vault ? Number(u.vault.totalShares) / 1e8 : vs?.totalShares ?? 0;
    const sp = totalShares > 0 ? totalLp / totalShares : 1;
    const mine = u?.vaultPos ? Number(u.vaultPos.shares) / 1e8 : 0;
    const growth = totalShares > 0 ? (harvestCycle(vs?.points ?? [], vs?.createdTs ?? 0).current.rows.at(-1)?.after ?? 1) - 1 : null;
    return { p, vs, tvl: totalLp * lv, sp, mineUsd: mine * sp * lv, growth: growth && growth > 0 ? growth : null };
  }).filter((x) => x.vs || user?.[x.p.id]?.vault);
  const mine = rows.reduce((t, r) => t + r.mineUsd, 0);
  return (
    <div className="mx-auto w-full max-w-[1160px] pb-dock">
      <EarnNav />
      <div className="flex items-start justify-between gap-3 px-3 pt-3">
        <div>
          <h1 className="text-[22px] font-semibold leading-7 tracking-[-0.02em] text-ink">Earn vaults</h1>
          <p className="text-[12.5px] text-dim">One deposit: zap into the pool, stake in the farm, auto compound.</p>
        </div>
        <HowItWorks topic="earn" />
      </div>
      <div className="mx-3 mt-3 grid grid-cols-3 gap-3 rounded-[14px] bg-surface-2 px-3 py-2.5">
        <Stat k="Vault TVL" v={usd(rows.reduce((t, r) => t + r.tvl, 0), 0)} />
        <Stat k="Harvested" v={data ? usd(data.vaults.reduce((t, v) => t + v.harvestedUsdc, 0)) : DASH} />
        <Stat k="Your deposits" v={mine ? usd(mine) : DASH} />
      </div>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_76px_70px_64px] gap-2 border-b border-line px-3 py-1.5 text-[11px] font-medium text-faint">
        <span>Vault</span><span className="text-right">TVL</span><span className="text-right">Share price</span><span className="text-right">APY</span>
      </div>
      {rows.map(({ p, vs, tvl, sp, mineUsd, growth }) => (
        <Link key={p.id} href={`/app/earn/${p.id}`} className="grid grid-cols-[minmax(0,1fr)_76px_70px_64px] items-center gap-2 border-b border-line px-3 py-2.5 hover:bg-surface-2/60">
          <span className="flex min-w-0 items-center gap-2.5">
            <PairLogo p={p} size={30} />
            <span className="min-w-0">
              <span className="block truncate text-[14.5px] font-semibold leading-5 text-ink">{p.under} share vault</span>
              <span className="block truncate text-[11.5px] leading-4 text-dim">{mineUsd ? <span className="text-lime">You: {usd(mineUsd)}</span> : `${vs?.harvests ?? 0} harvests${growth ? ` · +${pct(growth, 1)} share price` : ""}`}</span>
            </span>
          </span>
          <span className="fig text-right text-[13.5px] font-medium text-ink">{usd(tvl, 0)}</span>
          <span className="fig text-right text-[13px] text-dim">{spAmt(sp)}</span>
          <span className={`fig text-right text-[13.5px] font-medium ${vs?.apy ? "text-up" : "text-faint"}`}>{vs?.apy ? pct(vs.apy, 1) : DASH}</span>
        </Link>
      ))}
      {!rows.length && <div className="px-3 py-6"><Note>{data ? "No vaults are deployed on this network yet." : "Loading vaults…"}</Note></div>}
      <p className="px-3 pt-3 text-[11px] leading-relaxed text-faint">Vaults run on share pools. Share price is LP per share, starts at 1.00, and only rises when a harvest compounds farm USDC. An empty vault shows 1.00, the price the first depositor gets. APY is realised from the current harvest cycle (at least a day of it); otherwise a dash. The perps house pool stays on the <Link href="/app/perps" className="text-dim underline">perps page</Link>.</p>
    </div>
  );
}
