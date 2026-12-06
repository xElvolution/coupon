"use client";
import Link from "next/link";
import { usePools, PairLogo, usd, pct, DASH } from "./kit";
import { CouponTerm } from "@/components/term/CouponTerm";

/** compact pool list for the Markets page */
export function PoolRows() {
  const { defs, reserves, stat } = usePools();
  const rows = defs.map((p) => ({ p, r: reserves(p), st: stat(p.id) })).sort((a, b) => Number((b.r?.usdc ?? 0n) - (a.r?.usdc ?? 0n)));
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_80px_64px] gap-2 border-b border-line px-3 py-1.5 text-[11px] font-medium text-faint"><span>Pool</span><span className="text-right">TVL</span><span className="text-right">Fee APR</span></div>
      {rows.map(({ p, r, st }) => (
        <Link key={p.id} href={`/app/pools/${p.id}`} className="grid grid-cols-[minmax(0,1fr)_80px_64px] items-center gap-2 border-b border-line px-3 py-2.5 hover:bg-surface-2/60">
          <span className="flex min-w-0 items-center gap-2.5"><PairLogo p={p} size={30} /><span className="min-w-0"><span className="block truncate text-[14.5px] font-semibold leading-5 text-ink">{p.under}{p.side === "d" ? "-D" : "-P"}/USDC</span><span className="block truncate text-[11.5px] text-dim">0.30% · {p.side === "d" ? <CouponTerm symbol={p.symbol} short /> : `${p.name} share`}</span></span></span>
          <span className="fig text-right text-[13.5px] text-ink">{r ? usd((2 * Number(r.usdc)) / 1e6, 0) : DASH}</span>
          <span className={`fig text-right text-[13.5px] ${st?.feeApr ? "text-up" : "text-faint"}`}>{st?.feeApr ? pct(st.feeApr) : DASH}</span>
        </Link>
      ))}
      <Link href="/app/pools" className="flex min-h-11 items-center justify-center text-[13px] font-semibold text-lime">Pools, farms and vaults ›</Link>
    </div>
  );
}
