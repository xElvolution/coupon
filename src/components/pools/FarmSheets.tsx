"use client";
import { useEffect, useState } from "react";
import { ActionButton } from "@/components/app/ActionButton";
import { useVault } from "@/components/useVault";
import type { PoolDef } from "@/lib/pools/core";
import type { FarmClient } from "@/lib/farm/sdk";
import { SheetOrPanel, AmountInput, KV, Chip, amt, usd, raw, Note, type SheetVariant } from "./kit";

/** stake or unstake LP: amount -> review -> sign */
export function StakeSheet({ p, fc, mode, max, lpValue, open, onClose, onDone, variant = "sheet" }: { p: PoolDef; fc: FarmClient | null; mode: "stake" | "unstake"; max: bigint; lpValue: number; open: boolean; onClose: () => void; onDone: () => void; variant?: SheetVariant }) {
  const v = useVault();
  const [val, setVal] = useState("");
  const [review, setReview] = useState(false);
  const reset = () => { setVal(""); setReview(false); };
  useEffect(() => { if (!open) reset(); }, [open]);
  const n = raw(Number(val) || 0, 8);
  const bad = n <= 0n ? "Enter an amount" : n > max ? "More than you have" : null;
  const verb = mode === "stake" ? "Stake" : "Unstake";
  const go = async () => {
    if (!fc || !v.owner) return;
    const sig = await v.run(`${verb} ${p.under}/USDC LP`, fc.stakeIx(v.owner, p, n, mode === "unstake"), (s) => ({
      action: "farm", symbol: p.symbol, badge: p.side, title: mode === "stake" ? "LP staked" : "LP unstaked", sig: s, at: Date.now(),
      lines: [["Farm", p.pair], ["LP", amt(Number(n) / 1e8, 6)], ["Value", usd((Number(n) / 1e8) * lpValue)], ...(mode === "unstake" ? [["Rewards", "kept as pending, claim any time"] as [string, string]] : [])],
    }));
    if (sig) { reset(); onClose(); onDone(); }
  };
  return (
    <SheetOrPanel variant={variant} open={open} onClose={onClose} title={review ? `Confirm ${mode}` : `${verb} LP · ${p.under}/USDC`}>
      {!review ? (
        <div className="space-y-3">
          <AmountInput label={mode === "stake" ? "LP in wallet" : "LP staked"} value={val} onChange={setVal} unit="LP" balance={Number(max) / 1e8} onMax={() => setVal(String(Number(max) / 1e8))} />
          <div className="grid grid-cols-4 gap-1.5">{[25, 50, 75, 100].map((k) => <Chip key={k} on={false} onClick={() => setVal(String(Number((max * BigInt(k)) / 100n) / 1e8))}>{k === 100 ? "Max" : `${k}%`}</Chip>)}</div>
          <div className="rounded-[12px] border border-line px-3 py-1"><KV k="Value" v={usd((Number(n) / 1e8) * lpValue)} /><KV k="Rewards" v="USDC from protocol revenue" /></div>
          {max === 0n && <Note>{mode === "stake" ? "You have no LP for this pool in your wallet. Add liquidity first." : "Nothing staked in this farm."}</Note>}
          <ActionButton label={bad ?? "Review"} connectLabel="Connect wallet" disabled={!!bad} onClick={() => setReview(true)} />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-[12px] bg-surface-2 px-3 py-1"><KV k={`${verb} LP`} v={amt(Number(n) / 1e8, 6)} /><KV k="Value" v={usd((Number(n) / 1e8) * lpValue)} /><KV k="Farm" v={p.pair} /></div>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button onClick={() => setReview(false)} className="h-[56px] rounded-full bg-surface-3 px-5 text-[15px] font-semibold text-ink">Back</button>
            <ActionButton label="Confirm and sign" connectLabel="Connect wallet" onClick={go} />
          </div>
        </div>
      )}
    </SheetOrPanel>
  );
}

export function ClaimSheet({ p, fc, pending, open, onClose, onDone, variant = "sheet" }: { p: PoolDef; fc: FarmClient | null; pending: bigint; open: boolean; onClose: () => void; onDone: () => void; variant?: SheetVariant }) {
  const v = useVault();
  const go = async () => {
    if (!fc || !v.owner) return;
    const ixs = fc.claimIx(v.owner, p);
    const sig = await v.run(`Claim ${usd(Number(pending) / 1e6, 4)}`, ixs, (s) => ({
      action: "farm", symbol: p.symbol, badge: p.side, title: "Rewards claimed", sig: s, at: Date.now(), lines: [["Farm", p.pair], ["USDC", usd(Number(pending) / 1e6, 4)]],
    }));
    if (sig) { onClose(); onDone(); }
  };
  return (
    <SheetOrPanel variant={variant} open={open} onClose={onClose} title={`Claim rewards · ${p.under}/USDC`}>
      <div className="space-y-3">
        <div className="rounded-[14px] bg-surface-2 px-3 py-3 text-center"><div className="text-[11.5px] text-faint">Pending</div><div className="fig text-[28px] font-semibold text-ink">{usd(Number(pending) / 1e6, 4)}</div><div className="text-[11.5px] text-dim">USDC, paid from swept protocol revenue</div></div>
        {pending === 0n && <Note>Nothing to claim yet. Rewards arrive when protocol revenue is swept into this farm.</Note>}
        <ActionButton label={pending === 0n ? "Nothing to claim" : "Confirm and sign"} connectLabel="Connect wallet" disabled={pending === 0n} onClick={go} />
      </div>
    </SheetOrPanel>
  );
}
