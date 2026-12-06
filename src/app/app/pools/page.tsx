"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { usePools, EarnNav, PairLogo, PairName, Chip, Stat, usd, feeAprCls, feeAprLabel, DASH, Note, VsOracle, oraclePrice } from "@/components/pools/kit";
import { useMarkets } from "@/components/useMarkets";
import { HowItWorks } from "@/components/pools/HowItWorks";
import { lpValue, priceOf } from "@/lib/pools/core";
import { CouponTerm } from "@/components/term/CouponTerm";

type F = "all" | "d" | "p" | "mine";
type S = "tvl" | "vol" | "apr";

export default function PoolsPage() {
  const { defs, stat, reserves, user, data } = usePools();
  const { get } = useMarkets();
  const [f, setF] = useState<F>("all");
  const [s, setS] = useState<S>("tvl");
  const rows = useMemo(() => defs.map((p) => {
    const r = reserves(p), st = stat(p.id), u = user?.[p.id];
    const lv = r ? lpValue(r) ?? 0 : 0;
    const mine = u ? (Number(u.lpBal) + Number(u.stake?.amount ?? 0)) / 1e8 : 0;
    return { p, tvl: r ? (2 * Number(r.usdc)) / 1e6 : 0, price: r ? priceOf(r) : null, vol: st?.vol24h ?? null, apr: st?.feeApr ?? null, mine, mineUsd: mine * lv };
  }), [defs, reserves, stat, user]);
  const shown = rows
    .filter((r) => f === "all" || (f === "mine" ? r.mine > 0 : r.p.side === f))
    .sort((a, b) => (s === "tvl" ? b.tvl - a.tvl : s === "vol" ? (b.vol ?? -1) - (a.vol ?? -1) : (b.apr ?? -1) - (a.apr ?? -1)));
  const tvl = rows.reduce((t, r) => t + r.tvl, 0);
  const vol = data ? data.pools.reduce((t, p) => t + (p.vol24h ?? 0), 0) : null;
  const mine = rows.reduce((t, r) => t + r.mineUsd, 0);
  const sortBtn = (k: S, l: string, cls = "") => <button onClick={() => setS(k)} className={`${cls} ${s === k ? "text-ink" : "text-faint hover:text-dim"}`}>{l}{s === k ? " ↓" : ""}</button>;

  return (
    <div className="mx-auto w-full max-w-[1160px] pb-dock">
      <EarnNav />
      <div className="flex items-start justify-between gap-3 px-3 pt-3">
        <div>
          <h1 className="text-[22px] font-semibold leading-7 tracking-[-0.02em] text-ink">Liquidity pools</h1>
          <p className="text-[12.5px] text-dim">Provide both sides, hold LP, earn the 0.30% fee on every swap.</p>
        </div>
        <HowItWorks topic="pools" />
      </div>
      <div className="mx-3 mt-3 grid grid-cols-3 gap-3 rounded-[14px] bg-surface-2 px-3 py-2.5">
        <Stat k="Total value locked" v={usd(tvl, 0)} />
        <Stat k="24h volume" v={vol == null ? DASH : usd(vol, 0)} />
        <Stat k="Your liquidity" v={mine ? usd(mine) : DASH} />
      </div>
      <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto px-3">
        {([["all", "All"], ["d", "Coupons"], ["p", "Shares"], ["mine", "My positions"]] as [F, string][]).map(([k, l]) => <Chip key={k} on={f === k} onClick={() => setF(k)}>{l}</Chip>)}
      </div>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_76px_64px] gap-2 border-b border-line px-3 py-1.5 text-[11px] font-medium md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-3">
        <span className="text-faint">Pool</span>
        <span className="hidden text-right text-faint md:block">Price</span>
        {sortBtn("tvl", "TVL", "text-right")}
        {sortBtn("vol", "24h vol", "hidden text-right md:block")}
        {sortBtn("apr", "Fee APR", "text-right")}
      </div>
      {shown.map(({ p, tvl, price, vol, apr, mine, mineUsd }) => (
        <Link key={p.id} href={`/app/pools/${p.id}`} className="grid grid-cols-[minmax(0,1fr)_76px_64px] items-center gap-2 border-b border-line px-3 py-2.5 hover:bg-surface-2/60 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-3">
          <span className="flex min-w-0 items-center gap-2.5">
            <PairLogo p={p} size={30} />
            <span className="min-w-0">
              <PairName p={p} className="text-[14.5px] leading-5" />
              <span className="block truncate text-[11.5px] leading-4 text-dim">{mine > 0 ? <span className="text-lime">You: {usd(mineUsd)}</span> : p.side === "d" ? <CouponTerm symbol={p.symbol} short /> : `${p.name} share`}</span>
            </span>
          </span>
          <span className="hidden text-right md:block">
            <span className="fig block text-[13.5px] font-medium text-ink">{price != null ? usd(price, price < 10 ? 4 : 2) : DASH}</span>
            {p.side === "p" ? <VsOracle price={price} oracle={oraclePrice(get(p.symbol))} /> : null}
          </span>
          <span className="fig text-right text-[13.5px] font-medium text-ink">{usd(tvl, 0)}</span>
          <span className="fig hidden text-right text-[13.5px] text-dim md:block">{vol == null ? DASH : usd(vol, 0)}</span>
          <span className={`fig text-right text-[13.5px] font-medium ${feeAprCls(apr)}`}>{feeAprLabel(apr)}</span>
        </Link>
      ))}
      {!shown.length && <div className="px-3 py-6"><Note>{f === "mine" ? "You have no liquidity yet. Open a pool and add both sides to start earning its trading fees." : "No pools match this filter."}</Note></div>}
      <p className="px-3 pt-3 text-[11px] leading-relaxed text-faint">TVL is both reserves at the pool price. Volume and fee APR are realised from onchain swaps over the last 24 hours and 7 days. Pools with no swaps in that window show a fee APR of 0.00%.</p>
    </div>
  );
}
