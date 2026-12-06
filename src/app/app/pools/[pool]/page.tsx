"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { usePools, useOwnerLiquidity, usePoolActivity, feesEarned, PairLogo, PairName, Stat, KV, usd, amt, pct, feeAprLabel, DASH, Note, ActivityRow, ActionPanel, PanelTabs, VsOracle, oraclePrice } from "@/components/pools/kit";
import { HowItWorks } from "@/components/pools/HowItWorks";
import { AddSheet, RemoveSheet } from "@/components/pools/LiquiditySheets";
import { TxModal } from "@/components/app/ui";
import { useMarkets } from "@/components/useMarkets";
import { PoolTermCard } from "@/components/term/CouponTerm";
import { depthAt, priceOf, quoteRemove, tvlOf } from "@/lib/pools/core";
import { solscanAddrUrl } from "@/lib/network";

export default function PoolPage() {
  const id = String(useParams()?.pool ?? "");
  const { v, defs, reserves, stat, farm, user, reload } = usePools();
  const { get } = useMarkets();
  const p = defs.find((d) => d.id === id);
  const [sheet, setSheet] = useState<"add" | "remove" | null>(null);
  const [tab, setTab] = useState<"add" | "remove">("add");
  const mine = useOwnerLiquidity(v.owner?.toBase58() ?? null);
  const activity = usePoolActivity(id);
  if (!p) return <div className="mx-auto max-w-[1160px] px-3 py-10"><Note>{defs.length ? "This pool does not exist." : "Loading pool…"} <Link className="font-semibold text-lime" href="/app/pools">All pools</Link></Note></div>;
  const r = reserves(p), st = stat(p.id), f = farm(p.id), u = user?.[p.id];
  const price = r ? priceOf(r) : null;
  const oracle = p.side === "p" ? oraclePrice(get(p.symbol)) : null;
  const tvl = r ? tvlOf(r) : 0;
  const tok = r ? Number(r.token) / 1e8 : 0, usdcR = r ? Number(r.usdc) / 1e6 : 0;
  const tokShare = tvl ? (tok * (price ?? 0)) / tvl : 0.5;
  const lp = u?.lpBal ?? 0n, staked = u?.stake?.amount ?? 0n;
  const held = r ? quoteRemove(lp + staked, r) : null;
  const share = r && r.supply > 0n ? Number(lp + staked) / Number(r.supply) : 0;
  const value = held ? (Number(held.tokenOut) / 1e8) * (price ?? 0) + Number(held.usdcOut) / 1e6 : 0;
  const fees = feesEarned(mine?.[p.id], Number(lp + staked) / 1e8, r);
  const acts = activity ?? [];
  const unit = p.side === "d" ? `${p.under}-D` : `${p.under}-P`;
  const done = () => reload(true);
  const position = () => (
    <section className="rounded-[14px] border border-line px-3 py-2">
      <div className="flex items-center justify-between"><h2 className="text-[14px] font-semibold text-ink">Your position</h2>{v.owner ? null : <span className="text-[11.5px] text-faint">Connect a wallet to see it</span>}</div>
      {lp + staked > 0n ? (
        <div className="divide-y divide-line">
          <KV k="LP tokens" v={`${amt(Number(lp) / 1e8, 6)}${staked ? ` + ${amt(Number(staked) / 1e8, 6)} staked` : ""}`} />
          <KV k="Pooled" v={held ? `${amt(Number(held.tokenOut) / 1e8)} ${unit} + ${usd(Number(held.usdcOut) / 1e6)}` : DASH} />
          <KV k="Value" v={usd(value)} accent />
          <KV k="Share of pool" v={pct(share, 3)} />
          <KV k="Fees earned (est.)" v={fees == null ? DASH : usd(fees, 4)} />
          {staked > 0n && <KV k="Farm rewards pending" v={usd(Number(u?.pending ?? 0n) / 1e6, 4)} />}
        </div>
      ) : <p className="py-1.5 text-[12.5px] text-dim">No liquidity in this pool yet.</p>}
      {fees != null && <p className="pb-1 text-[11px] text-faint">Estimated from the growth of the pool&apos;s reserves per LP token since your deposits.</p>}
    </section>
  );
  return (
    <div className="mx-auto w-full max-w-[1160px] pb-dock">
      <div className="flex items-center gap-2 px-3 pt-3">
        <Link href="/app/pools" aria-label="Back to pools" className="-ml-2 grid h-11 w-11 place-items-center rounded-full text-dim hover:text-ink"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg></Link>
        <PairLogo p={p} size={30} />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[16px] font-semibold leading-6 text-ink sm:text-[18px]"><PairName p={p} className="text-[16px] leading-6 sm:text-[18px]" /><span className="rounded-[4px] bg-surface-3 px-1 text-[10px] font-semibold text-dim">0.30%</span></h1>
          <div className="truncate text-[12px] leading-4 text-dim">{p.side === "d" ? `${p.name} coupon` : `${p.name} share`}</div>
        </div>
        <HowItWorks topic="pools" />
      </div>
      <div className="md:mx-3 md:mt-4 md:grid md:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)] md:items-start md:gap-6">
        <div className="min-w-0">
          <div className="px-3 pt-3 md:px-0 md:pt-0">
            <div className="fig text-[28px] font-semibold leading-8 tracking-[-0.02em] text-ink">{price != null ? usd(price, price < 10 ? 4 : 2) : DASH}</div>
            {p.side === "p" && <VsOracle price={price} oracle={oracle} />}
            <div className="text-[12px] text-dim">Pool price per {p.label} · last activity {st?.lastTs ? new Date(st.lastTs * 1000).toLocaleDateString() : DASH}</div>
          </div>
          {p.side === "d" && <PoolTermCard symbol={p.symbol} under={p.under} />}
          <div className="mx-3 mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5 rounded-[14px] bg-surface-2 px-3 py-2.5 md:mx-0">
            <Stat k="TVL" v={usd(tvl, 0)} />
            <Stat k="24h volume" v={st?.vol24h == null ? DASH : usd(st.vol24h, 0)} />
            <Stat k="24h fees" v={st?.fees24h == null ? DASH : usd(st.fees24h)} />
            <Stat k="Fee APR (7d)" v={feeAprLabel(st?.feeApr)} tone={st?.feeApr ? "up" : undefined} />
            <Stat k="Fee tier" v="0.30%" />
            <Stat k="LP supply" v={r ? amt(Number(r.supply) / 1e8, 2) : DASH} />
          </div>

          <section className="mx-3 mt-3 rounded-[14px] border border-line px-3 py-2.5 md:mx-0">
            <div className="flex items-center justify-between text-[12px] text-faint"><span>Composition</span><a className="text-dim hover:text-ink" href={solscanAddrUrl(p.pool)} target="_blank" rel="noreferrer">Pool account ↗</a></div>
            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-surface-3"><div className="bg-lime" style={{ width: `${tokShare * 100}%` }} /><div className="flex-1 bg-[#2775CA]" /></div>
            <div className="mt-2 grid grid-cols-2 gap-3 text-[12.5px]">
              <div><span className="text-faint">{unit}</span><div className="fig font-semibold text-ink">{amt(tok, 2)}</div><div className="fig text-[11.5px] text-dim">{usd(tok * (price ?? 0), 0)} · {pct(tokShare, 1)}</div></div>
              <div className="text-right"><span className="text-faint">USDC</span><div className="fig font-semibold text-ink">{amt(usdcR, 2)}</div><div className="fig text-[11.5px] text-dim">{usd(usdcR, 0)} · {pct(1 - tokShare, 1)}</div></div>
            </div>
            <div className="mt-2.5 border-t border-line pt-2">
              <div className="text-[12px] text-faint">Depth (USDC to move the price, incl. fee)</div>
              <div className="mt-1 grid grid-cols-4 gap-2 text-center text-[12px]">
                {[-0.05, -0.02, 0.02, 0.05].map((d) => <div key={d} className="rounded-[8px] bg-surface-2 py-1.5"><div className={d < 0 ? "text-down" : "text-up"}>{d > 0 ? "+" : ""}{d * 100}%</div><div className="fig text-ink">{r ? usd(depthAt(r, d), 0) : DASH}</div></div>)}
              </div>
            </div>
          </section>

          <div className="mx-3 mt-3 md:hidden">{position()}</div>

          {f && (
            <Link href={`/app/farms/${p.id}`} className="mx-3 mt-3 flex items-center justify-between rounded-[14px] bg-surface-2 px-3 py-2.5 hover:bg-surface-3 md:mx-0">
              <span><span className="block text-[13.5px] font-semibold text-ink">Stake LP in the Farm</span><span className="text-[12px] text-dim">Earn protocol USDC on top of fees · {f.swept ? `${usd(f.swept)} distributed` : "no distributions yet"}</span></span>
              <span className="text-dim">›</span>
            </Link>
          )}

          <div className="mx-3 mt-3 grid grid-cols-2 gap-2 md:hidden">
            <button onClick={() => setSheet("add")} className="btn btn-lime h-12 rounded-full text-[15px] font-semibold">Add liquidity</button>
            <button onClick={() => setSheet("remove")} className="h-12 rounded-full bg-surface-3 text-[15px] font-semibold text-ink">Remove</button>
          </div>

          <section className="mx-3 mt-3 md:mx-0">
            <h2 className="text-[14px] font-semibold text-ink">Recent activity</h2>
            {acts.length ? <div className="mt-1">{acts.slice(0, 15).map((a) => <ActivityRow key={a.sig + a.kind} a={a} unit={unit} />)}</div> : <p className="mt-1 text-[12.5px] text-dim">{activity ? "No swaps, adds or removes found for this pool." : "Loading activity…"}</p>}
          </section>
        </div>

        <ActionPanel>
          <PanelTabs items={[["add", "Add liquidity"], ["remove", "Remove"]]} value={tab} onChange={(k) => setTab(k as "add" | "remove")} />
          {tab === "add" ? <AddSheet p={p} r={r} variant="panel" open onClose={() => {}} onDone={done} /> : <RemoveSheet p={p} r={r} lp={lp} variant="panel" open onClose={() => {}} onDone={done} />}
          {position()}
        </ActionPanel>
      </div>
      <AddSheet p={p} r={r} open={sheet === "add"} onClose={() => setSheet(null)} onDone={done} />
      <RemoveSheet p={p} r={r} lp={lp} open={sheet === "remove"} onClose={() => setSheet(null)} onDone={done} />
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}
