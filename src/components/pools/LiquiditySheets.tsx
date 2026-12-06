"use client";
// Add / Remove liquidity: amounts -> review -> sign (receipt with the explorer link comes from TxModal).
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ActionButton } from "@/components/app/ActionButton";
import { TokenDot } from "@/components/app/ui";
import { useVault } from "@/components/useVault";
import { quoteAdd, quoteRemove, tokenForUsdc, withSlip, type PoolDef, type Reserves } from "@/lib/pools/core";
import { SheetOrPanel, AmountInput, KV, Chip, amt, usd, pct, raw, marketOf, Note, type SheetVariant } from "./kit";

const SLIPS = [50, 100, 200];

export function AddSheet({ p, r, open, onClose, onDone, variant = "sheet" }: { p: PoolDef; r: Reserves | null; open: boolean; onClose: () => void; onDone: () => void; variant?: SheetVariant }) {
  const v = useVault();
  const pos = v.positions[p.symbol];
  const tokBal = pos ? Number(p.side === "d" ? pos.d : pos.p) / 1e8 : 0;
  const usdcBal = Number(v.usdc) / 1e6;
  const [tok, setTok] = useState("");
  const [usdc, setUsdc] = useState("");
  const [slip, setSlip] = useState(100);
  const [review, setReview] = useState(false);
  const reset = () => { setReview(false); setTok(""); setUsdc(""); };
  useEffect(() => { if (!open) reset(); }, [open]);
  const price = r && r.token > 0n ? Number(r.usdc) / 1e6 / (Number(r.token) / 1e8) : null;
  const onTok = (s: string) => { setTok(s); const n = Number(s); setUsdc(price && n > 0 ? (n * price).toFixed(6).replace(/\.?0+$/, "") : ""); };
  const onUsdc = (s: string) => { setUsdc(s); const n = Number(s); setTok(r && n > 0 ? (Number(tokenForUsdc(raw(n, 6), r)) / 1e8).toString() : ""); };
  const q = useMemo(() => (r && Number(tok) > 0 ? quoteAdd(raw(Number(tok), 8), r) : null), [r, tok]);
  const short = q && (Number(q.tokenIn) / 1e8 > tokBal + 1e-9 ? `Not enough ${p.label}` : Number(q.usdcIn) / 1e6 > usdcBal + 1e-9 ? "Not enough USDC" : null);
  const m = marketOf(p);
  const go = async () => {
    if (!v.vault || !q) return;
    const ixs = v.vault.addLiquidity(v.owner!, p.dep, q.tokenIn, withSlip(q.usdcIn, slip, true), withSlip(q.lp, slip, false), p.side);
    const sig = await v.run(`Add liquidity ${p.under}/USDC`, ixs, (s) => ({
      action: "pool", symbol: p.symbol, badge: p.side, title: "Liquidity added", sig: s, at: Date.now(),
      lines: [["Pool", p.pair], [p.label, amt(Number(q.tokenIn) / 1e8)], ["USDC", usd(Number(q.usdcIn) / 1e6)], ["Share of pool", pct(q.share, 3)], ["LP received", amt(Number(q.lp) / 1e8, 6)]],
    }));
    if (sig) { reset(); onClose(); onDone(); }
  };
  return (
    <SheetOrPanel variant={variant} open={open} onClose={onClose} title={review ? "Confirm add liquidity" : `Add liquidity · ${p.under}/USDC`}>
      {!review ? (
        <div className="space-y-2">
          <AmountInput label={p.label} value={tok} onChange={onTok} unit={p.side === "d" ? `${p.under}-D` : `${p.under}-P`} balance={tokBal} onMax={() => onTok(String(tokBal))} logo={<TokenDot m={m} size={18} badge={p.side} />} />
          <div className="text-center text-[16px] leading-none text-faint">+</div>
          <AmountInput label="USDC" value={usdc} onChange={onUsdc} unit="USDC" balance={usdcBal} onMax={() => onUsdc(String(usdcBal))} />
          <div className="rounded-[12px] border border-line px-3 py-1">
            <KV k="Pool price" v={price ? `${usd(price)} per ${p.label}` : "–"} />
            <KV k="LP to receive" v={q ? amt(Number(q.lp) / 1e8, 6) : "–"} />
            <KV k="Share of pool" v={q ? pct(q.share, 3) : "–"} />
            <div className="flex items-center justify-between gap-2 py-1.5 text-[13px]"><span className="text-dim">Slippage</span><span className="flex gap-1">{SLIPS.map((s) => <Chip key={s} on={slip === s} onClick={() => setSlip(s)}>{s / 100}%</Chip>)}</span></div>
          </div>
          {tokBal === 0 && <Note>You need {p.label}s to add. {p.side === "p" ? "Split an xStock into its share and coupon" : "Split an xStock to get its coupon"} on <Link className="font-semibold text-lime" href={`/app/split?m=${p.symbol}`}>Split</Link>; test tokens come from the <Link className="font-semibold text-lime" href="/app/faucet">faucet</Link>.</Note>}
          <ActionButton label={short ?? (q ? "Review" : "Enter an amount")} connectLabel="Connect wallet" disabled={!q || !!short} onClick={() => setReview(true)} />
        </div>
      ) : q && (
        <div className="space-y-3">
          <div className="rounded-[12px] bg-surface-2 px-3 py-1">
            <KV k={`You add ${p.label}`} v={amt(Number(q.tokenIn) / 1e8)} />
            <KV k="You add USDC" v={usd(Number(q.usdcIn) / 1e6)} />
            <KV k="Max USDC (slippage)" v={usd(Number(withSlip(q.usdcIn, slip, true)) / 1e6)} />
            <KV k="LP received (min)" v={`${amt(Number(q.lp) / 1e8, 6)} (${amt(Number(withSlip(q.lp, slip, false)) / 1e8, 6)})`} />
            <KV k="Share of pool" v={pct(q.share, 3)} />
            <KV k="Fee tier" v="0.30% to LPs" />
          </div>
          <p className="text-[11.5px] leading-relaxed text-faint">If the price moves, the pool rebalances your two sides (impermanent loss). You earn 0.30% of every swap while you hold LP.</p>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button onClick={() => setReview(false)} className="h-[56px] rounded-full bg-surface-3 px-5 text-[15px] font-semibold text-ink">Back</button>
            <ActionButton label="Confirm and sign" connectLabel="Connect wallet" onClick={go} />
          </div>
        </div>
      )}
    </SheetOrPanel>
  );
}

export function RemoveSheet({ p, r, lp, open, onClose, onDone, variant = "sheet" }: { p: PoolDef; r: Reserves | null; lp: bigint; open: boolean; onClose: () => void; onDone: () => void; variant?: SheetVariant }) {
  const v = useVault();
  const [part, setPart] = useState(50);
  const [slip, setSlip] = useState(100);
  const [review, setReview] = useState(false);
  const reset = () => setReview(false);
  useEffect(() => { if (!open) reset(); }, [open]);
  const take = (lp * BigInt(part)) / 100n;
  const q = r ? quoteRemove(take, r) : null;
  const go = async () => {
    if (!v.vault || !q) return;
    const ixs = v.vault.removeLiquidity(v.owner!, p.dep, take, withSlip(q.tokenOut, slip, false), withSlip(q.usdcOut, slip, false), p.side);
    const sig = await v.run(`Remove liquidity ${p.under}/USDC`, ixs, (s) => ({
      action: "pool", symbol: p.symbol, badge: p.side, title: "Liquidity removed", sig: s, at: Date.now(),
      lines: [["Pool", p.pair], ["LP burned", amt(Number(take) / 1e8, 6)], [p.label, amt(Number(q.tokenOut) / 1e8)], ["USDC", usd(Number(q.usdcOut) / 1e6)]],
    }));
    if (sig) { reset(); onClose(); onDone(); }
  };
  return (
    <SheetOrPanel variant={variant} open={open} onClose={onClose} title={review ? "Confirm remove liquidity" : `Remove liquidity · ${p.under}/USDC`}>
      {!review ? (
        <div className="space-y-3">
          <div className="rounded-[14px] bg-surface-2 px-3 py-3">
            <div className="flex items-baseline justify-between"><span className="text-[11.5px] text-faint">Amount</span><span className="fig text-[26px] font-semibold text-ink">{part}%</span></div>
            <input type="range" min={1} max={100} value={part} onChange={(e) => setPart(Number(e.target.value))} aria-label="Percent of LP to remove" className="mt-2 w-full accent-[var(--color-lime,#9332f4)]" />
            <div className="mt-2 grid grid-cols-4 gap-1.5">{[25, 50, 75, 100].map((n) => <Chip key={n} on={part === n} onClick={() => setPart(n)}>{n === 100 ? "Max" : `${n}%`}</Chip>)}</div>
          </div>
          <div className="rounded-[12px] border border-line px-3 py-1">
            <KV k="Your LP" v={amt(Number(lp) / 1e8, 6)} />
            <KV k="LP to burn" v={amt(Number(take) / 1e8, 6)} />
            <KV k={`You receive ${p.label}`} v={q ? amt(Number(q.tokenOut) / 1e8) : "–"} />
            <KV k="You receive USDC" v={q ? usd(Number(q.usdcOut) / 1e6) : "–"} />
            <div className="flex items-center justify-between gap-2 py-1.5 text-[13px]"><span className="text-dim">Slippage</span><span className="flex gap-1">{SLIPS.map((s) => <Chip key={s} on={slip === s} onClick={() => setSlip(s)}>{s / 100}%</Chip>)}</span></div>
          </div>
          {lp === 0n && <Note>You hold no LP for this pool{v.owner ? "" : " (connect a wallet to see yours)"}. LP staked in a Farm must be unstaked first.</Note>}
          <ActionButton label={lp === 0n ? "No LP to remove" : "Review"} connectLabel="Connect wallet" disabled={lp === 0n || take === 0n} onClick={() => setReview(true)} />
        </div>
      ) : q && (
        <div className="space-y-3">
          <div className="rounded-[12px] bg-surface-2 px-3 py-1">
            <KV k="LP burned" v={amt(Number(take) / 1e8, 6)} />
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
