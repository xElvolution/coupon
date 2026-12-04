"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { BottomSheet } from "@/components/perps/parts";
import { solscanAddrUrl } from "@/lib/network";
import type { LeaderStats, LeadersPayload } from "@/lib/copy/types";
import { PROFIT_SHARE_DEFAULT_BPS, PROFIT_SHARE_MAX_BPS, MIN_TRIPS } from "@/lib/copy/types";
import { DEFAULT_MOCK, simulate, type MockSettings, type MockResult } from "@/lib/copy/mock";
import { QChips, QCta, QEmpty, QError, QFact, QGroup, QLoading, QRisks, QRow, QSection, QSeg, WalletAvatar, haptic, walletLabel } from "@/components/studio/quiet/kit";

const MOCK_KEY = "coupon.copy.mock.v1";
type MockRun = { wallet: string; startedAt: number; s: MockSettings };

const signed = (n: number, d = 2) => Math.abs(n) < 0.005 ? "$0.00" : `${n >= 0 ? "+" : "-"}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const tone = (n: number) => (Math.abs(n) < 0.005 ? "text-ink" : n > 0 ? "text-up" : "text-down");
const pctS = (n: number | null, d = 1) => (n == null ? "-" : `${n >= 0 ? "+" : ""}${(n * 100).toFixed(d)}%`);
const ago = (ts: number) => { const s = Math.max(0, Date.now() / 1000 - ts); return s < 3600 ? `${Math.max(1, Math.round(s / 60))}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`; };

export function usePerpsLeaders() {
  const [data, setData] = useState<LeadersPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => fetch("/api/copy").then((r) => r.json()).then((j) => { if (!live) return; if (j.error && !j.leaders) setErr(j.error); else { setData(j); setErr(null); } }).catch((e) => live && setErr(String(e)));
    load();
    const id = setInterval(load, 30_000);
    return () => { live = false; clearInterval(id); };
  }, []);
  return { data, err, loading: !data && !err };
}

function useMockRuns() {
  const [runs, setRuns] = useState<MockRun[]>([]);
  useEffect(() => { try { setRuns(JSON.parse(localStorage.getItem(MOCK_KEY) ?? "[]")); } catch {} }, []);
  const save = useCallback((n: MockRun[]) => { setRuns(n); try { localStorage.setItem(MOCK_KEY, JSON.stringify(n)); } catch {} }, []);
  return {
    runs,
    start: (r: MockRun) => save([...runs.filter((x) => x.wallet !== r.wallet), r]),
    stop: (w: string) => save(runs.filter((x) => x.wallet !== w)),
  };
}

function Curve({ data, h = 34 }: { data: number[]; h?: number }) {
  if (data.length < 2) return <div className="flex items-center text-[11px] text-dim" style={{ height: h }}>{data.length ? "1 trip" : "No closed trips"}</div>;
  const pts = [0, ...data];
  const W = 120, min = Math.min(...pts), max = Math.max(...pts), r = max - min || 1;
  const y = (v: number) => 3 + (h - 6) * (1 - (v - min) / r);
  const d = pts.map((v, i) => `${i ? "L" : "M"}${((i / (pts.length - 1)) * W).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const up = pts[pts.length - 1] >= 0;
  return (
    <svg viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" className="block w-full" style={{ height: h }} aria-hidden>
      <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--color-line-2)" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
      <path d={d} fill="none" strokeWidth="1.6" vectorEffect="non-scaling-stroke" className={up ? "cp-line-up" : "cp-line-dn"} />
    </svg>
  );
}

function LeaderCard({ l, rank, idx, onOpen, mocking }: { l: LeaderStats; rank: number; idx: number; onOpen: () => void; mocking: boolean }) {
  const mdd = l.maxDrawdown30 == null ? "-" : `${(l.maxDrawdown30 * 100).toFixed(1)}%`;
  const win = l.winRate30 == null ? "-" : `${Math.round(l.winRate30 * 100)}%`;
  return (
    <motion.button type="button" onClick={onOpen} aria-label={`${walletLabel(l.wallet)} trader`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(idx * 0.03, 0.3), duration: 0.25 }} whileTap={{ scale: 0.97 }}
      className="pm-card flex w-full min-w-0 flex-col gap-1.5 rounded-[20px] px-3.5 py-3 text-left">
      <div className="flex min-w-0 items-center gap-3">
        <WalletAvatar addr={l.wallet} size={40} />
        <div className="min-w-0 flex-1">
          <div className="pm-t truncate text-[14px] font-semibold">{walletLabel(l.wallet)}</div>
          <div className="pm-s num truncate text-[11px]">{`#${rank} · ${l.days}d${mocking ? " · Mock" : ""}`}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={`num text-[18px] font-semibold leading-none tracking-[-0.03em] ${tone(l.pnl30)}`}>{signed(l.pnl30)}</div>
          <div className="mt-1 text-[11px] text-dim">30d PnL</div>
        </div>
        <div className="w-[72px] shrink-0"><Curve data={l.curve} h={36} /></div>
      </div>
      <div className="flex flex-wrap gap-x-3 pl-[52px] text-[11px] text-dim">
        <span>ROI <span className={`num font-semibold ${tone(l.roi30 ?? 0)}`}>{pctS(l.roi30)}</span></span>
        <span>MDD <span className="num font-semibold text-ink">{mdd}</span></span>
        <span>Win <span className="num font-semibold text-ink">{win}</span></span>
        <span>Trips <span className="num font-semibold text-ink">{l.trips30}</span></span>
      </div>
    </motion.button>
  );
}

function leaderBoardClass(n: number) {
  if (n <= 2) return "flex flex-col gap-2";
  if (n === 3) return "grid grid-cols-1 gap-2 xl:grid-cols-3";
  return "grid grid-cols-1 gap-2 md:grid-cols-2";
}

function leaderSpan(n: number, i: number) {
  // a leftover last card in a 2-col grid takes the full row, so it never sits beside a void
  if (n > 3 && i === n - 1 && n % 2 === 1) return "md:col-span-2";
  return "";
}

function Stepper({ label, value, set, step, min, max, fmt, sub }: { label: string; value: number; set: (n: number) => void; step: number; min: number; max: number; fmt: (n: number) => string; sub?: string }) {
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step));
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-0">
      <div className="min-w-0"><div className="text-[14px] text-ink">{label}</div>{sub && <div className="text-[12px] text-dim">{sub}</div>}</div>
      <div className="flex shrink-0 items-center gap-1">
        <button type="button" aria-label={`Less ${label}`} onClick={() => { haptic(6); set(clamp(value - step)); }} className="h-11 w-11 rounded-full bg-surface-3 text-[18px] font-semibold text-ink">−</button>
        <div className="num w-[76px] text-center text-[14px] font-semibold text-ink">{fmt(value)}</div>
        <button type="button" aria-label={`More ${label}`} onClick={() => { haptic(6); set(clamp(value + step)); }} className="h-11 w-11 rounded-full bg-surface-3 text-[18px] font-semibold text-ink">+</button>
      </div>
    </div>
  );
}

function ResultFacts({ r, label }: { r: MockResult; label: string }) {
  return (
    <QGroup>
      <QFact k={label} v={<span className={tone(r.net)}>{signed(r.net)}</span>} sub={`${r.trips.length} trades copied${r.skipped ? `, ${r.skipped} skipped` : ""}`} />
      <QFact k="Trade results" v={signed(r.gross)} sub="After the leader's fees, funding and your slippage" />
      <QFact k="Leader's profit share" v={r.share > 0 ? `-$${r.share.toFixed(2)}` : "$0.00"} sub="Only taken from net profit" />
      <QFact k="Most margin in use at once" v={`$${r.peakMargin.toFixed(2)}`} />
      {r.stoppedAt != null && <QFact k="Copy stop hit" v={new Date(r.stoppedAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} />}
    </QGroup>
  );
}

function MockSheet({ l, open, onClose, onStart, current }: { l: LeaderStats; open: boolean; onClose: () => void; onStart: (s: MockSettings) => void; current?: MockSettings }) {
  const [s, setS] = useState<MockSettings>(current ?? DEFAULT_MOCK);
  useEffect(() => { if (open) setS(current ?? DEFAULT_MOCK); }, [open, current]);
  const up = (p: Partial<MockSettings>) => setS((x) => ({ ...x, ...p }));
  const back = useMemo(() => simulate(l.tripList, s), [l.tripList, s]);
  const leaderLev = Math.max(0, ...l.tripList.map((t) => (t.margin > 0 ? t.peakSize / t.margin : 0)));
  return (
    <BottomSheet always open={open} onClose={onClose} >
      <div className="space-y-5 pb-2">
        <div>
          <div className="text-[19px] font-semibold text-ink">Mock copy {walletLabel(l.wallet)}</div>
          <p className="mt-1 text-[13px] leading-relaxed text-dim">Paper copy against this trader&apos;s real fills. No money moves and no order is sent. Settings are saved on this device.</p>
        </div>
        <div className="rounded-[20px] bg-surface px-4 py-3">
          <div className="flex items-center justify-between"><span className="text-[13px] text-dim">Leader&apos;s profit share</span><span className="num text-[15px] font-semibold text-ink">{(PROFIT_SHARE_DEFAULT_BPS / 100).toFixed(0)}%</span></div>
          <p className="mt-1 text-[12px] text-dim">Taken only from your net profit when a copy ends. Default {PROFIT_SHARE_DEFAULT_BPS / 100}%, never above {PROFIT_SHARE_MAX_BPS / 100}%. Nothing is taken on a loss.</p>
        </div>
        <QSection title="Amount per trade">
          <QSeg id="mk-mode" value={s.mode} onPick={(m) => up({ mode: m })} items={[{ id: "fixed", label: "Fixed USDC" }, { id: "ratio", label: "Ratio" }]} />
          <div className="mt-2"><QGroup>
            {s.mode === "fixed"
              ? <Stepper label="Margin per trade" sub="The same margin on every copied trade" value={s.fixed} set={(n) => up({ fixed: n })} step={10} min={10} max={10_000} fmt={(n) => `$${n}`} />
              : <Stepper label="Copy ratio" sub="Your margin as a share of the leader's" value={s.ratio} set={(n) => up({ ratio: n })} step={0.05} min={0.05} max={5} fmt={(n) => `${n.toFixed(2)}x`} />}
          </QGroup></div>
        </QSection>
        <QSection title="Risk controls">
          <QGroup>
            <Stepper label="Leverage cap" sub={leaderLev > 0 ? `Leader went up to ${leaderLev.toFixed(1)}x` : undefined} value={s.maxLev} set={(n) => up({ maxLev: n })} step={1} min={1} max={20} fmt={(n) => `${n}x`} />
            <Stepper label="Take profit per trade" sub="Share of that trade's margin" value={s.tp * 100} set={(n) => up({ tp: n / 100 })} step={5} min={0} max={500} fmt={(n) => (n ? `${n}%` : "Off")} />
            <Stepper label="Stop loss per trade" sub="Share of that trade's margin" value={s.sl * 100} set={(n) => up({ sl: n / 100 })} step={5} min={0} max={100} fmt={(n) => (n ? `${n}%` : "Off")} />
            <Stepper label="Copy stop loss" sub="Stop copying after this total loss" value={s.stopLoss} set={(n) => up({ stopLoss: n })} step={25} min={0} max={100_000} fmt={(n) => (n ? `$${n}` : "Off")} />
            <Stepper label="Slippage" sub="Worst price accepted on each fill" value={s.slippage * 100} set={(n) => up({ slippage: n / 100 })} step={0.1} min={0.1} max={5} fmt={(n) => `${n.toFixed(1)}%`} />
          </QGroup>
        </QSection>
        <QSection title="When the copy stops">
          <QChips value={s.stopMode} onPick={(m) => up({ stopMode: m })} items={[{ id: "follow-out", label: "Follow trades out" }, { id: "close-all", label: "Close all now" }]} />
          <p className="mt-1 text-[12px] text-dim">{s.stopMode === "follow-out" ? "Trades already open keep running and close when the leader closes them. No new trades are copied." : "Every copied trade still open is closed at once, at the market price."}</p>
        </QSection>
        <QSection title="Last 30 days with these settings">
          <ResultFacts r={back} label="You would have" />
          <p className="mt-2 text-[11.5px] leading-relaxed text-dim">Replays {l.tripList.length} closed trades from {l.days}d of history. Fills are known at entry and exit only, so take profit and stop loss apply to each trade&apos;s final result. Past results do not predict future ones.</p>
        </QSection>
        <QCta onClick={() => { haptic(14); onStart(s); }}>{current ? "Save settings" : "Start Mock copy"}</QCta>
      </div>
    </BottomSheet>
  );
}

function LeaderSheet({ l, rank, open, onClose, onMock, run, onStop }: { l: LeaderStats; rank: number; open: boolean; onClose: () => void; onMock: () => void; run?: MockRun; onStop: () => void }) {
  const live = run ? simulate(l.tripList, run.s, run.startedAt) : null;
  return (
    <BottomSheet always open={open} onClose={onClose}>
      <div className="space-y-5 pb-2">
        <div className="flex items-center gap-3">
          <WalletAvatar addr={l.wallet} size={52} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[19px] font-semibold text-ink">{walletLabel(l.wallet)}</div>
            <div className="num truncate text-[12.5px] text-dim">{[`#${rank} by 30d PnL`, `trading ${l.days}d`, l.markets.filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</div>
          </div>
          <a href={solscanAddrUrl(l.wallet)} target="_blank" rel="noreferrer" className="cp-chip inline-flex h-9 shrink-0 items-center rounded-full px-3 text-[12px] font-semibold">Solscan ↗</a>
        </div>
        <div>
          <div className="text-[12px] text-dim">Realized PnL, 30 days</div>
          <div className={`num text-[26px] font-semibold tracking-[-0.03em] ${l.pnl30 >= 0 ? "text-up" : "text-down"}`}>{signed(l.pnl30)}</div>
          <div className="mt-1"><Curve data={l.curve} h={90} /></div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[["ROI 30d", pctS(l.roi30)], ["Max drawdown", l.maxDrawdown30 == null ? "-" : `${(l.maxDrawdown30 * 100).toFixed(1)}%`], ["Win rate", l.winRate30 == null ? "-" : `${Math.round(l.winRate30 * 100)}%`], ["Closed trades", String(l.trips30)], ["Open now", String(l.openPositions)], ["Days", String(l.days)], ["Copier assets", "$0"], ["Copiers", "0"], ["Last trade", l.lastTradeAt ? ago(l.lastTradeAt) : "-"]].map(([k, v]) => (
            <div key={k} className="rounded-[16px] bg-surface px-3 py-2.5"><div className="text-[11px] text-dim">{k}</div><div className="num mt-0.5 truncate text-[14px] font-semibold text-ink">{v}</div></div>
          ))}
        </div>
        <p className="text-[11.5px] leading-relaxed text-dim">Copier assets and copiers count live copies, which open with the on-chain copy vault. Mock copies on this device are not counted. PnL is cash in minus cash out per closed trade, so fees and funding are included.</p>
        {live && run && (
          <QSection title="Your Mock copy" aside={<button type="button" onClick={onStop} className="h-9 rounded-full bg-surface-3 px-3 text-[12.5px] font-semibold text-ink">Stop</button>}>
            <ResultFacts r={live} label={`Since ${new Date(run.startedAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`} />
          </QSection>
        )}
        <QSection title="Recent fills">
          {l.recent.length ? (
            <QGroup>
              {l.recent.slice(0, 8).map((f) => (
                <QRow key={`${f.sig}-${f.kind}`} href={`https://solscan.io/tx/${f.sig}?cluster=devnet`} external title={`${f.kind === "open" || f.kind === "limit" ? "Opened" : f.kind === "close" ? "Closed" : f.kind === "liquidation" ? "Liquidated" : f.kind === "take profit" ? "Take profit" : "Stop loss"} ${f.side} ${f.symbol}`} sub={ago(f.ts)} value={`$${f.size.toLocaleString("en-US", { maximumFractionDigits: 0 })}`} valueSub={f.price ? `@ ${f.price.toLocaleString("en-US", { maximumFractionDigits: 4 })}` : undefined} />
              ))}
            </QGroup>
          ) : <div className="rounded-[20px] bg-surface px-4 py-4 text-[13px] text-dim">No fills on record.</div>}
        </QSection>
        <QCta onClick={() => { haptic(12); onMock(); }} note={`Leader's profit share ${PROFIT_SHARE_DEFAULT_BPS / 100}%, capped at ${PROFIT_SHARE_MAX_BPS / 100}%`}>{run ? "Edit Mock copy" : "Mock copy"}</QCta>
      </div>
    </BottomSheet>
  );
}

export function PerpsCopy() {
  const { data, err, loading } = usePerpsLeaders();
  const mock = useMockRuns();
  const [pick, setPick] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"leader" | "mock" | null>(null);
  const [sort, setSort] = useState<"pnl" | "roi" | "mdd">("pnl");
  const leaders = useMemo(() => [...(data?.leaders ?? [])].sort((a, b) => sort === "pnl" ? b.pnl30 - a.pnl30 : sort === "roi" ? (b.roi30 ?? -9) - (a.roi30 ?? -9) : (a.maxDrawdown30 ?? 9) - (b.maxDrawdown30 ?? 9)), [data, sort]);
  const rank = (w: string) => (data?.leaders.findIndex((x) => x.wallet === w) ?? -1) + 1;
  const l = data?.leaders.find((x) => x.wallet === pick) ?? null;
  const run = mock.runs.find((r) => r.wallet === pick);
  const mine = mock.runs.map((r) => ({ r, l: data?.leaders.find((x) => x.wallet === r.wallet) })).filter((x) => x.l) as { r: MockRun; l: LeaderStats }[];

  if (loading) return <QLoading label="Reading perps trades" />;
  if (err && !data) return <QError label="Perps traders" title="Traders are unavailable" message="The perps history did not load. Retrying in a moment." />;
  if (!data) return null;
  return (
    <div className="space-y-8">
      <div>
        <div className="text-[13px] text-dim">{data.leaders.length} {data.leaders.length === 1 ? "trader" : "traders"} with {MIN_TRIPS}+ closed trades in 30 days</div>
        <div className="text-[22px] font-semibold tracking-[-0.02em] text-ink">Copy a perps trader</div>
        <p className="mt-1 text-[12px] text-dim">Read from every coupon_perps trade on {data.cluster}. {data.pendingTxs > 0 ? `${data.pendingTxs} older trades are still being read, so numbers can grow.` : "History is fully read."}</p>
      </div>
      {mine.length > 0 && (
        <QSection title="Your Mock copies">
          <QGroup>
            {mine.map(({ r, l: x }) => { const res = simulate(x.tripList, r.s, r.startedAt); return (
              <QRow key={r.wallet} onClick={() => { setPick(r.wallet); setSheet("leader"); }} left={<WalletAvatar addr={r.wallet} size={36} />} title={walletLabel(r.wallet)} sub={`${res.trips.length} trades since ${new Date(r.startedAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`} value={<span className={tone(res.net)}>{signed(res.net)}</span>} valueSub="Paper" />
            ); })}
          </QGroup>
        </QSection>
      )}
      {leaders.length > 0 ? (
        <>
          <QSeg id="pc-sort" value={sort} onPick={setSort} items={[{ id: "pnl", label: "30d PnL" }, { id: "roi", label: "ROI" }, { id: "mdd", label: "Drawdown" }]} />
          <div className={leaderBoardClass(leaders.length)}>
            {leaders.map((x, i) => (
              <div key={x.wallet} className={leaderSpan(leaders.length, i)}>
                <LeaderCard l={x} rank={rank(x.wallet)} idx={i} mocking={mock.runs.some((r) => r.wallet === x.wallet)} onOpen={() => { haptic(10); setPick(x.wallet); setSheet("leader"); }} />
              </div>
            ))}
          </div>
        </>
      ) : <QEmpty title="No perps traders yet" message={`A wallet appears here after ${MIN_TRIPS} closed trades in 30 days.`} />}
      {data.building.length > 0 && (
        <QSection title="Building a record">
          <QGroup>
            {data.building.slice(0, 8).map((b) => <QRow key={b.wallet} href={solscanAddrUrl(b.wallet)} external left={<WalletAvatar addr={b.wallet} size={32} />} title={walletLabel(b.wallet)} sub={`${b.trips} of ${MIN_TRIPS} closed trades · ${b.days}d`} value="Not ranked" />)}
          </QGroup>
        </QSection>
      )}
      <QRisks>
        <p>Mock copy is a paper result from the leader&apos;s real fills. A live copy would fill at different prices and can lose more than shown.</p>
        <p>Perps use leverage. A trade can be liquidated and lose all of its margin.</p>
        <p>Live copying with real USDC needs the on-chain copy vault, which is not open yet. Until then nothing here moves money.</p>
      </QRisks>
      {l && <LeaderSheet l={l} rank={rank(l.wallet)} open={sheet === "leader"} onClose={() => setSheet(null)} run={run} onStop={() => mock.stop(l.wallet)} onMock={() => setSheet("mock")} />}
      {l && <MockSheet l={l} open={sheet === "mock"} onClose={() => setSheet("leader")} current={run?.s} onStart={(s) => { mock.start({ wallet: l.wallet, startedAt: run?.startedAt ?? Math.floor(Date.now() / 1000), s }); setSheet("leader"); }} />}
    </div>
  );
}
