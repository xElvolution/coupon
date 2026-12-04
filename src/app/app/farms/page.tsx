"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { usePools, EarnNav, PairLogo, Chip, Stat, usd, pct, DASH, Note } from "@/components/pools/kit";
import { HowItWorks } from "@/components/pools/HowItWorks";
import { SOURCES, lpValue } from "@/lib/pools/core";

type F = "all" | "d" | "p" | "mine";

export default function FarmsPage() {
  const { defs, farm, reserves, user, data } = usePools();
  const [f, setF] = useState<F>("all");
  const rows = useMemo(() => defs.map((p) => {
    const fs = farm(p.id), r = reserves(p), u = user?.[p.id];
    const lv = r ? lpValue(r) ?? 0 : 0;
    const staked = u?.farm ? Number(u.farm.totalStaked) / 1e8 : fs ? Number(fs.totalStaked) / 1e8 : 0;
    const mine = u?.stake ? Number(u.stake.amount) / 1e8 : 0;
    return { p, fs, stakedUsd: staked * lv, mine, mineUsd: mine * lv, pending: u ? Number(u.pending) / 1e6 : 0, swept: u?.farm ? Number(u.farm.totalSwept) / 1e6 : fs?.swept ?? 0 };
  }).filter((x) => x.fs || user?.[x.p.id]?.farm), [defs, farm, reserves, user]);
  const shown = rows.filter((r) => f === "all" || (f === "mine" ? r.mine > 0 || r.pending > 0 : r.p.side === f)).sort((a, b) => b.swept - a.swept || b.stakedUsd - a.stakedUsd);
  const by = [0, 1, 2, 3].map((i) => (data?.farms ?? []).reduce((t, x) => t + (x.bySource[i] ?? 0), 0));
  const total = by.reduce((a, b) => a + b, 0);
  const pending = rows.reduce((t, r) => t + r.pending, 0);
  return (
    <div className="mx-auto w-full max-w-[880px] pb-dock">
      <EarnNav />
      <div className="flex items-start justify-between gap-3 px-3 pt-3">
        <div>
          <h1 className="text-[22px] font-semibold leading-7 tracking-[-0.02em] text-ink">Farms</h1>
          <p className="text-[12.5px] text-dim">Stake LP and earn real protocol revenue in USDC. No emissions.</p>
        </div>
        <HowItWorks topic="farms" />
      </div>
      <div className="mx-3 mt-3 grid grid-cols-3 gap-3 rounded-[14px] bg-surface-2 px-3 py-2.5">
        <Stat k="USDC distributed" v={data ? usd(total) : DASH} />
        <Stat k="Staked value" v={usd(rows.reduce((t, r) => t + r.stakedUsd, 0), 0)} />
        <Stat k="Your pending" v={pending ? usd(pending, 4) : DASH} tone={pending ? "up" : undefined} />
      </div>
      {total > 0 && (
        <div className="mx-3 mt-2 rounded-[14px] border border-line px-3 py-2">
          <div className="text-[11.5px] text-faint">Revenue sources so far</div>
          <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-surface-3">{by.map((b, i) => b > 0 && <div key={i} style={{ width: `${(b / total) * 100}%`, background: ["#c6f432", "#2BD9A0", "#7aa2ff", "#ff9f43"][i] }} />)}</div>
          <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11.5px]">{by.map((b, i) => <span key={i} className="flex justify-between gap-2"><span className="flex items-center gap-1.5 truncate text-dim"><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: ["#c6f432", "#2BD9A0", "#7aa2ff", "#ff9f43"][i] }} />{SOURCES[i + 1]}</span><span className="fig text-ink">{b ? usd(b) : DASH}</span></span>)}</div>
        </div>
      )}
      <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto px-3">
        {([["all", "All"], ["d", "Coupons"], ["p", "Shares"], ["mine", "My positions"]] as [F, string][]).map(([k, l]) => <Chip key={k} on={f === k} onClick={() => setF(k)}>{l}</Chip>)}
      </div>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_80px_72px] gap-2 border-b border-line px-3 py-1.5 text-[11px] font-medium text-faint sm:grid-cols-[minmax(0,1fr)_100px_100px_90px]">
        <span>Farm</span><span className="text-right">Staked</span><span className="hidden text-right sm:block">Distributed</span><span className="text-right">Reward APR</span>
      </div>
      {shown.map(({ p, fs, stakedUsd, mine, mineUsd, pending, swept }) => (
        <Link key={p.id} href={`/app/farms/${p.id}`} className="grid grid-cols-[minmax(0,1fr)_80px_72px] items-center gap-2 border-b border-line px-3 py-2.5 hover:bg-surface-2/60 sm:grid-cols-[minmax(0,1fr)_100px_100px_90px]">
          <span className="flex min-w-0 items-center gap-2.5">
            <PairLogo p={p} size={30} />
            <span className="min-w-0">
              <span className="block truncate text-[14.5px] font-semibold leading-5 text-ink">{p.under}{p.side === "d" ? "-D" : "-P"}/USDC LP</span>
              <span className="block truncate text-[11.5px] leading-4 text-dim">{mine > 0 || pending > 0 ? <span className="text-lime">You: {usd(mineUsd)}{pending ? ` · ${usd(pending, 4)} pending` : ""}</span> : "Earns USDC"}</span>
            </span>
          </span>
          <span className="fig text-right text-[13.5px] font-medium text-ink">{usd(stakedUsd, 0)}</span>
          <span className="fig hidden text-right text-[13.5px] text-dim sm:block">{swept ? usd(swept) : DASH}</span>
          <span className={`fig text-right text-[13.5px] font-medium ${fs?.rewardApr ? "text-up" : "text-faint"}`}>{fs?.rewardApr ? pct(fs.rewardApr) : DASH}</span>
        </Link>
      ))}
      {!shown.length && <div className="px-3 py-6"><Note>{f === "mine" ? "You are not staked in any farm. Add liquidity to a pool, then stake its LP here." : rows.length ? "No farms match this filter." : "Loading farms…"}</Note></div>}
      <p className="px-3 pt-3 text-[11px] leading-relaxed text-faint">Reward APR = USDC actually distributed to a farm over the last 30 days, annualised against the value staked now. A dash means nothing was distributed in that window. Rewards are swept from measured perps trading and liquidation fees; prediction fees and floor premiums plug into the same farm sources.</p>
    </div>
  );
}
