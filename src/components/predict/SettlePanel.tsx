"use client";
/** Ended market panel: Resolving (time boxed, reason and ETA), Result delayed, Settled with the outcome and source, Claim, Claimed. */
import { claimOf, endLabel, phaseFor } from "@/components/predict/format";
import type { MarketLive } from "@/components/predict/usePredictMarkets";
import { solscanTx } from "@/lib/predict/config";
import { usd, short } from "@/lib/format";

function QRow({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-dim">{k}</span>
      <span className="num text-right text-ink">{v}</span>
    </div>
  );
}

export function SettlePanel({ m, me, yesBal, noBal, busy, onClaim }: { m: MarketLive; me?: string; yesBal: number; noBal: number; busy: string | null; onClaim: () => void }) {
  const win = m.winner === "yes" ? yesBal : m.winner === "no" ? noBal : 0;
  const lose = m.winner === "yes" ? noBal : m.winner === "no" ? yesBal : 0;
  const r = m.spec.resolution;
  const ph = phaseFor(m, me);
  const claim = claimOf(m, me);
  const SRC: Record<string, string> = { "pyth-hermes": "Pyth (Hermes)", "pyth-push-account": "Pyth push account", "xstock-dex-mainnet": "Last xStock trade on Solana mainnet", "xstock-twap-mainnet": "30 min TWAP, deep xStock pools on mainnet", "xstock-multiplier": "xStock multiplier (Token-2022)" };
  return (
    <div className="space-y-3 text-xs" data-phase={ph.phase}>
      <div className="display text-xl text-ink">{ph.phase === "resolving" ? "Resolving" : ph.phase === "delayed" ? "Result delayed" : ph.phase === "claimed" ? `Settled ${m.winner?.toUpperCase()} · Claimed` : `Settled ${m.winner?.toUpperCase()}`}</div>
      {!m.resolved && (
        <div className="space-y-1.5 rounded-xl border border-line bg-surface-2/40 p-3">
          <p className="text-ink">{ph.detail}.</p>
          <p className="text-dim">Trading closed {endLabel(m.endTs)}. The Coupon Resolver settles it from {m.spec.kind === "price" ? "the first Pyth print at or after the end, or if Pyth has no print within 15 min, a 30 min TWAP across deep xStock pools on Solana mainnet (never within 1% of the strike)" : "the xStock multiplier on mainnet"}. Your shares stay safe and claimable.</p>
        </div>
      )}
      {r && (
        <div className="space-y-1.5 rounded-xl border border-line bg-surface-2/40 p-3">
          <QRow k="Outcome" v={<span className={m.winner === "yes" ? "text-up" : "text-down"}>{m.winner?.toUpperCase()}</span>} />
          <QRow k="Source" v={SRC[r.source] ?? r.source} />
          <QRow k={m.spec.kind === "price" ? "Price at end" : "Multiplier"} v={m.spec.kind === "price" ? `${usd(r.value)} vs $${m.spec.strike}` : r.value.toFixed(8)} />
          <QRow k="Settle tx" v={<a className="text-lime underline" href={solscanTx(r.sig)} target="_blank" rel="noreferrer">{short(r.sig, 6, 6)}</a>} />
        </div>
      )}
      {m.resolved && win > 0 && <button type="button" disabled={!!busy} onClick={onClaim} className="h-14 w-full rounded-full bg-lime text-[16px] font-semibold text-[#121a02] disabled:opacity-60">{busy ? "Claiming…" : `Claim ${win.toFixed(2)} USDC`}</button>}
      {m.resolved && win === 0 && claim && (
        <div className="rounded-xl bg-surface-2/40 p-3 text-ink">Claimed {claim.usdc.toFixed(2)} USDC · <a className="text-lime underline" href={solscanTx(claim.sig)} target="_blank" rel="noreferrer">receipt</a></div>
      )}
      {m.resolved && win === 0 && !claim && lose > 0 && <div className="text-dim">Your {lose.toFixed(2)} {m.winner === "yes" ? "NO" : "YES"} shares did not win this one.</div>}
      {m.resolved && win === 0 && !claim && lose === 0 && <div className="text-dim">No winning shares in this wallet.</div>}
    </div>
  );
}
