"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { usePools, PairLogo, Stat, KV, usd, amt, spAmt, harvestLabel, pct, ago, DASH, Note, txUrl, ActionPanel, PanelTabs } from "@/components/pools/kit";
import { HowItWorks } from "@/components/pools/HowItWorks";
import { DepositSheet, WithdrawSheet } from "@/components/pools/VaultSheets";
import { TxModal } from "@/components/app/ui";
import { harvestCycle, lpValue } from "@/lib/pools/core";
import { pendingOf } from "@/lib/farm/sdk";
import { solscanAddrUrl } from "@/lib/network";

function SpChart({ pts }: { pts: { ts: number; sp: number }[] }) {
  if (pts.length < 2) return <p className="py-6 text-center text-[12px] text-dim">{pts.some((p) => p.sp > 1) ? "One harvest so far. The chart fills in as harvests land." : "No harvests yet. The chart starts at the first harvest."}</p>;
  const W = 320, H = 110, xs = pts.map((p) => p.ts), ys = pts.map((p) => p.sp);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = (t: number) => (x1 === x0 ? 0 : ((t - x0) / (x1 - x0)) * W), Y = (v: number) => (y1 === y0 ? H / 2 : H - 6 - ((v - y0) / (y1 - y0)) * (H - 12));
  const d = pts.map((p, i) => i === 0 ? `M${X(p.ts).toFixed(1)},${Y(p.sp).toFixed(1)}` : `L${X(p.ts).toFixed(1)},${Y(pts[i - 1].sp).toFixed(1)} L${X(p.ts).toFixed(1)},${Y(p.sp).toFixed(1)}`).join(" ");
  const area = `${d} L${X(pts[pts.length - 1].ts).toFixed(1)},${H} L${X(pts[0].ts).toFixed(1)},${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[110px] w-full" preserveAspectRatio="none" role="img" aria-label="Share price after each harvest, stepping up only">
      <path d={area} fill="currentColor" className="text-up/10" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" className="text-up" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function VaultPage() {
  const id = String(useParams()?.pool ?? "");
  const { v, defs, fc, vaultStat, reserves, user, reload } = usePools();
  const [sheet, setSheet] = useState<"deposit" | "withdraw" | null>(null);
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");
  const p = defs.find((d) => d.id === id && d.side === "p");
  if (!p) return <div className="mx-auto max-w-[1160px] px-3 py-10"><Note>{defs.length ? "This vault does not exist." : "Loading vault…"} <Link className="font-semibold text-lime" href="/app/earn">All vaults</Link></Note></div>;
  const vs = vaultStat(p.id), r = reserves(p), u = user?.[p.id];
  const lv = r ? lpValue(r) ?? 0 : 0;
  const state = u?.vault ?? null;
  const totalLp = state ? Number(state.totalLp) / 1e8 : vs?.totalLp ?? 0, totalShares = state ? Number(state.totalShares) / 1e8 : vs?.totalShares ?? 0;
  const empty = totalShares <= 0 && totalLp <= 0;
  const sp = empty ? 1 : totalShares > 0 ? totalLp / totalShares : 1;
  const shares = u?.vaultPos ? Number(u.vaultPos.shares) / 1e8 : 0;
  const cycle = harvestCycle(vs?.points ?? [], vs?.createdTs ?? 0);
  const history = [...cycle.rows].reverse();
  const nowTs = Math.floor(Date.now() / 1000);
  const chartPts = empty ? [] : [
    { ts: cycle.current.startTs, sp: 1 },
    ...cycle.current.rows.map((h) => ({ ts: h.ts, sp: h.after })),
    ...(cycle.current.rows.length ? [{ ts: Math.max(nowTs, cycle.current.rows[cycle.current.rows.length - 1].ts), sp: cycle.current.rows[cycle.current.rows.length - 1].after }] : []),
  ];
  const pending = u?.vaultStake && u?.farm ? Number(pendingOf(u.vaultStake, u.farm)) : 0;
  const done = () => reload(true);
  const position = () => (
    <section className="rounded-[14px] border border-line px-3 py-2">
      <div className="flex items-center justify-between"><h2 className="text-[14px] font-semibold text-ink">Your vault position</h2>{!v.owner && <span className="text-[11.5px] text-faint">Connect a wallet to see it</span>}</div>
      <div className="divide-y divide-line">
        <KV k="Shares" v={amt(shares, 6)} />
        <KV k="LP owned" v={amt(shares * sp, 6)} />
        <KV k="Value" v={usd(shares * sp * lv)} accent />
        <KV k="Vault rewards waiting for harvest" v={usd(pending / 1e6, 4)} />
      </div>
    </section>
  );
  return (
    <div className="mx-auto w-full max-w-[1160px] pb-dock">
      <div className="flex items-center gap-2 px-3 pt-3">
        <Link href="/app/earn" aria-label="Back to vaults" className="-ml-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-dim hover:text-ink"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg></Link>
        <PairLogo p={p} size={30} />
        <div className="min-w-0 flex-1">
          <h1 className="whitespace-nowrap text-[16px] font-semibold leading-6 text-ink sm:text-[18px]">{p.under} share vault</h1>
          <div className="line-clamp-2 text-[12px] leading-4 text-dim">{p.under}-P/USDC LP · farm · auto compound</div>
        </div>
        <HowItWorks topic="earn" />
      </div>
      <div className="md:mx-3 md:mt-4 md:grid md:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)] md:items-start md:gap-6">
        <div className="min-w-0">
          <div className="mx-3 mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5 rounded-[14px] bg-surface-2 px-3 py-2.5 md:mx-0 md:mt-0">
            <Stat k="TVL" v={usd(totalLp * lv, 0)} sub={`${amt(totalLp, 4)} LP`} />
            <Stat k="Share price" v={spAmt(sp)} sub="LP per share" />
            <Stat k="APY (realised)" v={vs?.apy ? pct(vs.apy, 1) : DASH} tone={vs?.apy ? "up" : undefined} />
            <Stat k="Harvests" v={String(vs?.harvests ?? 0)} sub={vs?.points.length ? `last ${ago(vs.points[vs.points.length - 1].ts)}` : undefined} />
            <Stat k="Compounded" v={vs ? usd(vs.harvestedUsdc) : DASH} />
            <Stat k="Perf. fee" v={vs ? `${vs.feeBps / 100}%` : DASH} />
          </div>
          <section className="mx-3 mt-3 rounded-[14px] border border-line px-3 py-2 md:mx-0">
            <div className="flex items-center justify-between text-[12px]"><span className="font-semibold text-ink">Share price from harvests</span>{vs && <a className="text-dim hover:text-ink" href={solscanAddrUrl(vs.vault)} target="_blank" rel="noreferrer">Vault account ↗</a>}</div>
            {empty ? <Note>No deposits yet. First depositor gets share price 1.00</Note> : <SpChart pts={chartPts} />}
          </section>
          <section className="mx-3 mt-3 rounded-[14px] border border-line px-3 py-2 md:hidden">
            <div className="flex items-center justify-between"><h2 className="text-[14px] font-semibold text-ink">Your vault position</h2>{!v.owner && <span className="text-[11.5px] text-faint">Connect a wallet to see it</span>}</div>
            <div className="divide-y divide-line">
              <KV k="Shares" v={amt(shares, 6)} />
              <KV k="LP owned" v={amt(shares * sp, 6)} />
              <KV k="Value" v={usd(shares * sp * lv)} accent />
              <KV k="Vault rewards waiting for harvest" v={usd(pending / 1e6, 4)} />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 pb-1">
              <button onClick={() => setSheet("deposit")} className="btn btn-lime h-11 rounded-full text-[14px] font-semibold">Deposit</button>
              <button onClick={() => setSheet("withdraw")} className="h-11 rounded-full bg-surface-3 text-[14px] font-semibold text-ink">Withdraw</button>
            </div>
          </section>
          <section className="mx-3 mt-3 md:mx-0">
            <h2 className="text-[14px] font-semibold text-ink">Harvest history</h2>
            {history.length ? <div className="mt-1">{history.map((h) => (
              <a key={h.sig} href={txUrl(h.sig)} target="_blank" rel="noreferrer" className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-line py-2 text-[12.5px] last:border-0 hover:bg-surface-2/60">
                <span className="fig text-dim">{harvestLabel(h.before, h.after)}</span><span className="fig font-semibold text-up">+{usd(h.usdc, 4)}</span><span className="text-[11.5px] text-faint">{ago(h.ts)} ↗</span>
              </a>
            ))}</div> : <p className="mt-1 text-[12.5px] text-dim">No harvests yet.</p>}
          </section>
        </div>
        <ActionPanel>
          <PanelTabs items={[["deposit", "Deposit"], ["withdraw", "Withdraw"]]} value={tab} onChange={(k) => setTab(k as "deposit" | "withdraw")} />
          {tab === "deposit" ? <DepositSheet p={p} fc={fc} r={r} vs={state} variant="panel" open onClose={() => {}} onDone={done} /> : <WithdrawSheet p={p} fc={fc} r={r} vs={state} pos={u?.vaultPos ?? null} variant="panel" open onClose={() => {}} onDone={done} />}
          {position()}
        </ActionPanel>
      </div>
      <DepositSheet p={p} fc={fc} r={r} vs={state} open={sheet === "deposit"} onClose={() => setSheet(null)} onDone={done} />
      <WithdrawSheet p={p} fc={fc} r={r} vs={state} pos={u?.vaultPos ?? null} open={sheet === "withdraw"} onClose={() => setSheet(null)} onDone={done} />
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}
