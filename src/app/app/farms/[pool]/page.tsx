"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { usePools, PairLogo, PairName, Stat, KV, usd, amt, pct, ago, feeAprLabel, DASH, Note, txUrl, ActionPanel, PanelTabs } from "@/components/pools/kit";
import { HowItWorks } from "@/components/pools/HowItWorks";
import { StakeSheet, ClaimSheet } from "@/components/pools/FarmSheets";
import { TxModal } from "@/components/app/ui";
import { SOURCES, lpValue } from "@/lib/pools/core";
import { FarmSweepChart, HowRewardsPaid } from "@/components/pools/EarnCharts";
import { solscanAddrUrl } from "@/lib/network";

export default function FarmPage() {
  const id = String(useParams()?.pool ?? "");
  const { v, defs, fc, farm, reserves, user, reload } = usePools();
  const [sheet, setSheet] = useState<"stake" | "unstake" | "claim" | null>(null);
  const [tab, setTab] = useState<"stake" | "unstake" | "claim">("stake");
  const p = defs.find((d) => d.id === id);
  if (!p) return <div className="mx-auto max-w-[1160px] px-3 py-10"><Note>{defs.length ? "This farm does not exist." : "Loading farm…"} <Link className="font-semibold text-lime" href="/app/farms">All farms</Link></Note></div>;
  const fs = farm(p.id), r = reserves(p), u = user?.[p.id];
  const lv = r ? lpValue(r) ?? 0 : 0;
  const total = u?.farm ? Number(u.farm.totalStaked) / 1e8 : fs ? Number(fs.totalStaked) / 1e8 : 0;
  const staked = u?.stake?.amount ?? 0n, pending = u?.pending ?? 0n, wallet = u?.lpBal ?? 0n;
  const share = total > 0 ? Number(staked) / 1e8 / total : 0;
  const swept = u?.farm ? Number(u.farm.totalSwept) / 1e6 : fs?.swept ?? 0;
  const done = () => reload(true);
  const position = () => (
    <section className="rounded-[14px] border border-line px-3 py-2">
      <div className="flex items-center justify-between"><h2 className="text-[14px] font-semibold text-ink">Your farm position</h2>{!v.owner && <span className="text-[11.5px] text-faint">Connect a wallet to see it</span>}</div>
      <div className="divide-y divide-line">
        <KV k="Staked LP" v={`${amt(Number(staked) / 1e8, 6)} · ${usd((Number(staked) / 1e8) * lv)}`} />
        <KV k="Share of farm" v={pct(share, 3)} />
        <KV k="Pending rewards" v={<span className={pending ? "text-up" : ""}>{usd(Number(pending) / 1e6, 4)}</span>} accent />
        <KV k="Claimed so far" v={usd(Number(u?.stake?.claimed ?? 0n) / 1e6, 4)} />
        <KV k="LP in wallet" v={amt(Number(wallet) / 1e8, 6)} />
      </div>
      {wallet === 0n && staked === 0n && <p className="pb-1.5 pt-1 text-[12px] text-dim">Need LP? <Link href={`/app/pools/${p.id}`} className="font-semibold text-lime">Add liquidity to the pool</Link>.</p>}
    </section>
  );
  return (
    <div className="mx-auto w-full max-w-[1160px] pb-dock">
      <div className="flex items-center gap-2 px-3 pt-3">
        <Link href="/app/farms" aria-label="Back to farms" className="-ml-2 grid h-11 w-11 place-items-center rounded-full text-dim hover:text-ink"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg></Link>
        <PairLogo p={p} size={30} />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-baseline gap-1 text-[16px] font-semibold leading-6 text-ink sm:text-[18px]"><PairName p={p} className="text-[16px] leading-6 sm:text-[18px]" /><span className="whitespace-nowrap">Farm</span></h1>
          <div className="line-clamp-2 text-[12px] leading-4 text-dim">Stake LP · earn USDC protocol revenue</div>
        </div>
        <HowItWorks topic="farms" />
      </div>
      <div className="md:mx-3 md:mt-4 md:grid md:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)] md:items-start md:gap-6">
        <div className="min-w-0">
          <div className="mx-3 mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5 rounded-[14px] bg-surface-2 px-3 py-2.5 md:mx-0 md:mt-0">
            <Stat k="Total staked" v={usd(total * lv, 0)} sub={`${amt(total, 4)} LP`} />
            <Stat k="Distributed" v={usd(swept)} sub={`${fs?.sweeps ?? 0} sweeps`} />
            <Stat k="Reward APR (30d)" v={feeAprLabel(fs?.rewardApr)} tone={fs?.rewardApr ? "up" : undefined} />
            <Stat k="Last 30 days" v={fs?.reward30d != null ? usd(fs.reward30d) : (fs ? usd(0) : DASH)} />
            <Stat k="Claimed" v={fs ? usd(fs.claimed) : DASH} />
            <Stat k="Last sweep" v={fs?.lastSweepTs ? ago(fs.lastSweepTs) : DASH} />
          </div>
          <section className="mx-3 mt-3 rounded-[14px] border border-line px-3 py-2 md:hidden">
            <div className="flex items-center justify-between"><h2 className="text-[14px] font-semibold text-ink">Your farm position</h2>{!v.owner && <span className="text-[11.5px] text-faint">Connect a wallet to see it</span>}</div>
            <div className="divide-y divide-line">
              <KV k="Staked LP" v={`${amt(Number(staked) / 1e8, 6)} · ${usd((Number(staked) / 1e8) * lv)}`} />
              <KV k="Share of farm" v={pct(share, 3)} />
              <KV k="Pending rewards" v={<span className={pending ? "text-up" : ""}>{usd(Number(pending) / 1e6, 4)}</span>} accent />
              <KV k="Claimed so far" v={usd(Number(u?.stake?.claimed ?? 0n) / 1e6, 4)} />
              <KV k="LP in wallet" v={amt(Number(wallet) / 1e8, 6)} />
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 pb-1">
              <button onClick={() => setSheet("stake")} className="btn btn-lime h-11 rounded-full text-[14px] font-semibold">Stake</button>
              <button onClick={() => setSheet("unstake")} className="h-11 rounded-full bg-surface-3 text-[14px] font-semibold text-ink">Unstake</button>
              <button onClick={() => setSheet("claim")} className="h-11 rounded-full bg-surface-3 text-[14px] font-semibold text-ink">Claim</button>
            </div>
            {wallet === 0n && staked === 0n && <p className="pb-1.5 text-[12px] text-dim">Need LP? <Link href={`/app/pools/${p.id}`} className="font-semibold text-lime">Add liquidity to the pool</Link>.</p>}
          </section>
          <section className="mx-3 mt-3 rounded-[14px] border border-line px-3 py-2.5 md:mx-0">
            <div className="flex items-center justify-between"><h2 className="text-[14px] font-semibold text-ink">Revenue distributed</h2>{fs && <a className="text-[12px] text-dim hover:text-ink" href={solscanAddrUrl(fs.farm)} target="_blank" rel="noreferrer">Farm account ↗</a>}</div>
            <div className="mt-2"><FarmSweepChart history={fs?.history ?? []} /></div>
          </section>
          <div className="mx-3 mt-3 md:mx-0"><HowRewardsPaid /></div>
          <section className="mx-3 mt-3 md:mx-0">
            <h2 className="text-[14px] font-semibold text-ink">Sweeps</h2>
            {fs?.history.length ? (
              <div className="mt-1">{fs.history.map((h) => (
                <a key={h.sig} href={txUrl(h.sig)} target="_blank" rel="noreferrer" className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-line py-2 text-[12.5px] last:border-0 hover:bg-surface-2/60">
                  <span className="truncate text-dim">{SOURCES[h.source] ?? "Revenue"}</span><span className="fig font-semibold text-up">+{usd(h.usdc, 4)}</span><span className="text-[11.5px] text-faint">{ago(h.ts)} ↗</span>
                </a>
              ))}</div>
            ) : <p className="mt-1 text-[12.5px] text-dim">No revenue has been swept into this farm yet, so there is no reward rate.</p>}
          </section>
        </div>
        <ActionPanel>
          <PanelTabs items={[["stake", "Stake"], ["unstake", "Unstake"], ["claim", "Claim"]]} value={tab} onChange={(k) => setTab(k as "stake" | "unstake" | "claim")} />
          {tab === "stake" && <StakeSheet p={p} fc={fc} mode="stake" max={wallet} lpValue={lv} variant="panel" open onClose={() => {}} onDone={done} />}
          {tab === "unstake" && <StakeSheet p={p} fc={fc} mode="unstake" max={staked} lpValue={lv} variant="panel" open onClose={() => {}} onDone={done} />}
          {tab === "claim" && <ClaimSheet p={p} fc={fc} pending={pending} variant="panel" open onClose={() => {}} onDone={done} />}
          {position()}
        </ActionPanel>
      </div>
      <StakeSheet p={p} fc={fc} mode="stake" max={wallet} lpValue={lv} open={sheet === "stake"} onClose={() => setSheet(null)} onDone={done} />
      <StakeSheet p={p} fc={fc} mode="unstake" max={staked} lpValue={lv} open={sheet === "unstake"} onClose={() => setSheet(null)} onDone={done} />
      <ClaimSheet p={p} fc={fc} pending={pending} open={sheet === "claim"} onClose={() => setSheet(null)} onDone={done} />
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}
