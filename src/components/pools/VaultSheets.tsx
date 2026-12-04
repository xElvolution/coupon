"use client";
import { useEffect, useMemo, useState } from "react";
import { ActionButton } from "@/components/app/ActionButton";
import { TokenDot } from "@/components/app/ui";
import { useVault } from "@/components/useVault";
import { quoteRemove, quoteZap, withSlip, type PoolDef, type Reserves } from "@/lib/pools/core";
import type { FarmClient, VaultState, VaultPos } from "@/lib/farm/sdk";
import { SheetOrPanel, AmountInput, KV, Chip, amt, usd, raw, marketOf, Note, type SheetVariant } from "./kit";

const SLIPS = [50, 100, 200];

export function DepositSheet({ p, fc, r, vs, open, onClose, onDone, variant = "sheet" }: { p: PoolDef; fc: FarmClient | null; r: Reserves | null; vs: VaultState | null; open: boolean; onClose: () => void; onDone: () => void; variant?: SheetVariant }) {
  const v = useVault();
  const [side, setSide] = useState<0 | 1>(0);
  const [val, setVal] = useState("");
  const [slip, setSlip] = useState(100);
  const [review, setReview] = useState(false);
  const reset = () => { setVal(""); setReview(false); };
  useEffect(() => { if (!open) reset(); }, [open]);
  const dec = side === 0 ? 6 : 8;
  const bal = side === 0 ? Number(v.usdc) / 1e6 : Number(v.positions[p.symbol]?.p ?? 0n) / 1e8;
  const a = raw(Number(val) || 0, dec);
  const q = useMemo(() => (r ? quoteZap(side, a, r) : null), [r, side, a]);
  const shares = q && vs ? (vs.totalShares > 0n && vs.totalLp > 0n ? (q.lp * vs.totalShares) / vs.totalLp : q.lp) : q?.lp ?? 0n;
  const lpUsd = r && r.supply > 0n && q ? (Number(q.lp) / Number(r.supply)) * 2 * (Number(r.usdc) / 1e6) : 0;
  const bad = a <= 0n ? "Enter an amount" : Number(val) > bal + 1e-9 ? `Not enough ${side === 0 ? "USDC" : p.label}` : !q || q.lp <= 0n ? "Amount too small" : null;
  const unit = side === 0 ? "USDC" : `${p.under}-P`;
  const go = async () => {
    if (!fc || !v.owner || !q) return;
    const sig = await v.run(`Deposit ${amt(Number(val))} ${unit}`, fc.depositIx(v.owner, p, side, a, withSlip(q.lp, slip, false)), (s) => ({
      action: "earn", symbol: p.symbol, badge: "p", title: "Deposited to vault", sig: s, at: Date.now(),
      lines: [["Vault", `${p.under} share / USDC`], ["Deposit", `${amt(Number(val))} ${unit}`], ["Zap", `swapped ${amt(Number(q.swap) / 10 ** dec)} ${unit}, added liquidity, staked`], ["Shares (est.)", amt(Number(shares) / 1e8, 6)]],
    }));
    if (sig) { reset(); onClose(); onDone(); }
  };
  return (
    <SheetOrPanel variant={variant} open={open} onClose={onClose} title={review ? "Confirm deposit" : `Deposit · ${p.under} share vault`}>
      {!review ? (
        <div className="space-y-2.5">
          <div className="flex gap-1.5"><Chip on={side === 0} onClick={() => { setSide(0); setVal(""); }}>USDC</Chip><Chip on={side === 1} onClick={() => { setSide(1); setVal(""); }}>{p.under} share</Chip></div>
          <AmountInput label="You deposit" value={val} onChange={setVal} unit={unit} balance={bal} onMax={() => setVal(String(bal))} logo={side === 1 ? <TokenDot m={marketOf(p)} size={18} badge="p" /> : undefined} />
          <div className="rounded-[12px] border border-line px-3 py-1">
            <KV k="Zap" v={q ? `swap ${amt(Number(q.swap) / 10 ** dec)} ${unit} → add → stake` : "–"} />
            <KV k="LP staked (est.)" v={q ? `${amt(Number(q.lp) / 1e8, 6)} · ${usd(lpUsd)}` : "–"} />
            <KV k="Vault shares (est.)" v={q ? amt(Number(shares) / 1e8, 6) : "–"} />
            <KV k="Performance fee" v={vs ? `${vs.feeBps / 100}%` : "–"} />
            <div className="flex items-center justify-between gap-2 py-1.5 text-[13px]"><span className="text-dim">Slippage</span><span className="flex gap-1">{SLIPS.map((s) => <Chip key={s} on={slip === s} onClick={() => setSlip(s)}>{s / 100}%</Chip>)}</span></div>
          </div>
          <ActionButton label={bad ?? "Review"} connectLabel="Connect wallet" disabled={!!bad} onClick={() => setReview(true)} />
        </div>
      ) : q && (
        <div className="space-y-3">
          <div className="rounded-[12px] bg-surface-2 px-3 py-1">
            <KV k="Deposit" v={`${amt(Number(val))} ${unit}`} />
            <KV k="Swapped in the pool" v={`${amt(Number(q.swap) / 10 ** dec)} ${unit}`} />
            <KV k="LP staked (min)" v={`${amt(Number(q.lp) / 1e8, 6)} (${amt(Number(withSlip(q.lp, slip, false)) / 1e8, 6)})`} />
            <KV k="Value" v={usd(lpUsd)} accent />
          </div>
          <p className="text-[11.5px] leading-relaxed text-faint">Your deposit becomes LP staked in the farm. Harvests compound its USDC rewards; LP carries impermanent loss.</p>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button onClick={() => setReview(false)} className="h-[56px] rounded-full bg-surface-3 px-5 text-[15px] font-semibold text-ink">Back</button>
            <ActionButton label="Confirm and sign" connectLabel="Connect wallet" onClick={go} />
          </div>
        </div>
      )}
    </SheetOrPanel>
  );
}

export function WithdrawSheet({ p, fc, r, vs, pos, open, onClose, onDone, variant = "sheet" }: { p: PoolDef; fc: FarmClient | null; r: Reserves | null; vs: VaultState | null; pos: VaultPos | null; open: boolean; onClose: () => void; onDone: () => void; variant?: SheetVariant }) {
  const v = useVault();
  const [part, setPart] = useState(100);
  const [slip, setSlip] = useState(100);
  const [review, setReview] = useState(false);
  const reset = () => setReview(false);
  useEffect(() => { if (!open) reset(); }, [open]);
  const have = pos?.shares ?? 0n;
  const shares = (have * BigInt(part)) / 100n;
  const lp = vs && vs.totalShares > 0n ? (shares * vs.totalLp) / vs.totalShares : 0n;
  const q = r ? quoteRemove(lp, r) : null;
  const go = async () => {
    if (!fc || !v.owner || !q) return;
    const sig = await v.run(`Withdraw ${part}% of vault`, fc.withdrawIx(v.owner, p, shares, withSlip(q.tokenOut, slip, false), withSlip(q.usdcOut, slip, false)), (s) => ({
      action: "earn", symbol: p.symbol, badge: "p", title: "Withdrawn from vault", sig: s, at: Date.now(),
      lines: [["Shares burned", amt(Number(shares) / 1e8, 6)], [p.label, amt(Number(q.tokenOut) / 1e8)], ["USDC", usd(Number(q.usdcOut) / 1e6)]],
    }));
    if (sig) { reset(); onClose(); onDone(); }
  };
  return (
    <SheetOrPanel variant={variant} open={open} onClose={onClose} title={review ? "Confirm withdraw" : `Withdraw · ${p.under} share vault`}>
      {!review ? (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-1.5">{[25, 50, 75, 100].map((n) => <Chip key={n} on={part === n} onClick={() => setPart(n)}>{n === 100 ? "Max" : `${n}%`}</Chip>)}</div>
          <div className="rounded-[12px] border border-line px-3 py-1">
            <KV k="Your shares" v={amt(Number(have) / 1e8, 6)} />
            <KV k="Shares to burn" v={amt(Number(shares) / 1e8, 6)} />
            <KV k="LP unstaked and removed" v={amt(Number(lp) / 1e8, 6)} />
            <KV k={`You receive ${p.label}`} v={q ? amt(Number(q.tokenOut) / 1e8) : "–"} />
            <KV k="You receive USDC" v={q ? usd(Number(q.usdcOut) / 1e6) : "–"} />
            <div className="flex items-center justify-between gap-2 py-1.5 text-[13px]"><span className="text-dim">Slippage</span><span className="flex gap-1">{SLIPS.map((s) => <Chip key={s} on={slip === s} onClick={() => setSlip(s)}>{s / 100}%</Chip>)}</span></div>
          </div>
          {have === 0n && <Note>You hold no shares in this vault{v.owner ? "" : " (connect a wallet to see yours)"}.</Note>}
          <ActionButton label={have === 0n ? "No shares" : "Review"} connectLabel="Connect wallet" disabled={have === 0n || shares === 0n} onClick={() => setReview(true)} />
        </div>
      ) : q && (
        <div className="space-y-3">
          <div className="rounded-[12px] bg-surface-2 px-3 py-1">
            <KV k="Shares burned" v={amt(Number(shares) / 1e8, 6)} />
            <KV k={`${p.label} (min)`} v={`${amt(Number(q.tokenOut) / 1e8)} (${amt(Number(withSlip(q.tokenOut, slip, false)) / 1e8)})`} />
            <KV k="USDC (min)" v={`${usd(Number(q.usdcOut) / 1e6)} (${usd(Number(withSlip(q.usdcOut, slip, false)) / 1e6)})`} />
          </div>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button onClick={() => setReview(false)} className="h-[56px] rounded-full bg-surface-3 px-5 text-[15px] font-semibold text-ink">Back</button>
            <ActionButton label="Confirm and sign" connectLabel="Connect wallet" onClick={go} />
          </div>
        </div>
      )}
    </SheetOrPanel>
  );
}
