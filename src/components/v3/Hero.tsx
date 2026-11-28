"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { animate } from "framer-motion";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Logo } from "@/components/perps/parts";
import { useNow } from "@/components/ui/kit";
import type { Asset } from "@/components/ui/useUniverse";
import { upcoming } from "@/components/dividends/parts";
import { untilText } from "@/lib/dividends";
import { openDeposit } from "@/components/app/DepositSheet";
import FlatIcon from "./FlatIcon";
import { Eye, money, useHidden } from "./ui";

/** counts up to a value the first time it shows */
export function CountUp({ v, hide, d = 2, className = "" }: { v: number; hide: boolean; d?: number; className?: string }) {
  const [n, setN] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    const c = animate(last.current, v, { duration: last.current === 0 ? 1 : 0.4, ease: [0.16, 1, 0.3, 1], onUpdate: (x) => setN(x) });
    last.current = v;
    return () => c.stop();
  }, [v]);
  return <span className={className}>{money(n, hide, d)}</span>;
}

/** compact balance block: label and eye, balance, P&L; the one primary action sits on the right */
export function BalanceBlock({ total, openPnl }: { total: number; openPnl: number }) {
  const { hide, toggle } = useHidden();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-1 text-[12.5px] font-medium text-dim">Total assets{w.connected && <Eye hide={hide} onClick={toggle} />}</div>
        {w.connected ? (
          <>
            <div className="fig mt-1 text-[30px] font-semibold leading-none text-ink"><CountUp v={total} hide={hide} /></div>
            <div className="mt-1.5 flex items-center gap-1.5 text-[12px]"><span className="text-faint">Open P&amp;L</span><span className={`fig font-semibold ${openPnl >= 0 ? "text-up" : "text-down"}`}>{hide ? "••••" : `${openPnl >= 0 ? "+" : "-"}$${Math.abs(openPnl).toFixed(2)}`}</span></div>
          </>
        ) : <div className="mt-1 text-[15px] font-semibold text-ink">Connect to see your balance</div>}
      </div>
      {w.connected
        ? <button onClick={openDeposit} className="btn btn-lime h-10 shrink-0 px-5 text-[14px]">Deposit</button>
        : <button onClick={() => setVisible(true)} className="btn btn-lime h-10 shrink-0 px-5 text-[14px]">Connect wallet</button>}
    </div>
  );
}

/** next dividend as one compact row */
export function NextDividendRow({ assets, claimable, projected }: { assets: Asset[]; claimable: number; projected: number }) {
  const now = useNow(30_000);
  const next = upcoming(assets)[0];
  const w = useWallet();
  return (
    <Link href="/app/dividends" className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3 hover:border-lime/30">
      <span className="grid h-9 w-9 place-items-center rounded-full bg-lime/10 text-lime"><FlatIcon name="calendar" size={18} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
          Next dividend
          {next && <><Logo symbol={next.a.symbol} size={18} /><span>{next.a.ticker}</span>{next.next.kind === "estimated" && <span className="rounded-full bg-white/[0.07] px-1.5 text-[9px] font-bold text-dim">EST.</span>}</>}
        </span>
        {w.connected && <span className="fig block text-[11.5px] text-faint">Ready {money(claimable)} · 12 mo. Est. {money(projected)}</span>}
      </span>
      {next ? <span className="fig shrink-0 text-[17px] font-semibold text-lime">{untilText(next.next.at, now)}</span> : <span className="h-5 w-14 animate-pulse rounded bg-white/[0.05]" />}
      <span className="text-faint"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg></span>
    </Link>
  );
}
