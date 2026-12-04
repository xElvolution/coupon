"use client";
// Fixed yield coupon trades on the time aware pool: Buy (lock the implied yield until the payout
// date), Sell (cash out future dividends early at a discount), Add / Remove liquidity.
// amounts -> review -> sign; the receipt with the explorer link comes from TxModal.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ActionButton } from "@/components/app/ActionButton";
import { TokenDot } from "@/components/app/ui";
import { curve, YEAR_S, type TermPoolState } from "@/lib/term/core";
import { SheetOrPanel, AmountInput, KV, Chip, amt, usd, raw, marketOf, Note, type SheetVariant } from "@/components/pools/kit";
import { useTermWallet } from "./useTerm";
import { fmtApy, fmtDays } from "./CouponTerm";

const SLIPS = [50, 100, 200];
const days = (s: TermPoolState) => Math.max(0, Math.ceil((s.payoutTs - Date.now() / 1000) / 86400));
const label = (under: string) => `${under} coupon`;

export function TradeSheet({ symbol, under, s, mode, open, onClose, onDone, variant = "sheet" }: { symbol: string; under: string; s: TermPoolState; mode: "buy" | "sell"; open: boolean; onClose: () => void; onDone: () => void; variant?: SheetVariant }) {
  const w = useTermWallet(symbol);
  const { v, tc, m } = w;
  const [val, setVal] = useState("");
  const [slip, setSlip] = useState(100);
  const [review, setReview] = useState(false);
  const reset = () => { setReview(false); setVal(""); };
  useEffect(() => { if (!open) reset(); }, [open]);
  const c = useMemo(() => curve(s), [s]);
  const couponBal = Number(w.coupons) / 1e8, usdcBal = Number(w.usdc) / 1e6;
  const n = Number(val);
  const q = useMemo(() => {
    if (!c || !(n > 0)) return null;
    if (mode === "sell") {
      const r = c.sell(n);
      if (!r) return null;
      return { coupons: n, usdc: r.usdc, avg: r.avg, apy: Math.pow(s.face / r.avg, YEAR_S / c.t) - 1, after: c.apyAfter(n, r.usdc) };
    }
    const k = Math.floor(c.buyFor(n) * 1e8) / 1e8;
    const r = k > 0 ? c.buy(k) : null;
    if (!r) return null;
    return { coupons: k, usdc: r.usdc, avg: r.avg, apy: Math.pow(s.face / r.avg, YEAR_S / c.t) - 1, after: c.apyAfter(-k, -r.usdc) };
  }, [c, n, mode, s.face]);
  const short = mode === "sell" ? (n > couponBal + 1e-9 ? "Not enough coupons" : n > 0 && !q ? "Too large for the pool" : null) : (n > usdcBal + 1e-9 ? "Not enough USDC" : n > 0 && !q ? "Too large for the pool" : null);
  const payouts = q ? q.coupons * s.face : 0;
  const go = async () => {
    if (!tc || !m || !q || !v.owner) return;
    const ixs = mode === "sell"
      ? tc.sell(v.owner, m, raw(q.coupons, 8), BigInt(Math.floor(q.usdc * (1 - slip / 10_000) * 1e6)))
      : tc.buy(v.owner, m, raw(q.coupons, 8), BigInt(Math.ceil(q.usdc * (1 + slip / 10_000) * 1e6)));
    const sig = await v.run(mode === "sell" ? `Sell ${under} coupons early` : `Buy ${under} coupons at a fixed yield`, ixs, (sg) => ({
      action: "pool", symbol, badge: "d", title: mode === "sell" ? "Coupons sold" : "Fixed yield locked", sig: sg, at: Date.now(),
      lines: mode === "sell"
        ? [["Coupons sold", amt(q.coupons)], ["USDC received", usd(q.usdc)], ["Price per coupon", usd(q.avg, 4)], ["Payouts given up", usd(payouts)], ["Pays in", fmtDays(days(s))]]
        : [["Coupons bought", amt(q.coupons)], ["USDC paid", usd(q.usdc)], ["Price per coupon", usd(q.avg, 4)], ["Fixed yield locked", fmtApy(q.apy)], ["Expected payouts", usd(payouts)], ["Pays in", fmtDays(days(s))]],
    }));
    if (sig) { reset(); onClose(); onDone(); }
  };
  const mk = marketOf({ symbol, under });
  const title = mode === "buy" ? (review ? "Confirm fixed yield" : `Lock a fixed yield · ${under}`) : (review ? "Confirm early cash out" : `Cash out early · ${under}`);
  const rows = q && (
    <>
      {mode === "buy" ? <KV k="Coupons you get" v={amt(q.coupons)} /> : <KV k="USDC you get" v={usd(q.usdc)} />}
      <KV k="Price per coupon" v={`${usd(q.avg, 4)} of ${usd(s.face, 4)}`} />
      <KV k={mode === "buy" ? "Fixed yield you lock" : "Yield you sell at"} v={fmtApy(q.apy)} accent />
      <KV k={mode === "buy" ? "Expected payouts" : "Payouts you give up"} v={usd(payouts)} />
      <KV k="Pays in" v={fmtDays(days(s))} />
      <KV k="Pool yield after" v={fmtApy(q.after)} />
    </>
  );
  return (
    <SheetOrPanel variant={variant} open={open} onClose={onClose} title={title}>
      {!review ? (
        <div className="space-y-2">
          {mode === "sell"
            ? <AmountInput label="Coupons to sell" value={val} onChange={setVal} unit={`${under}-D`} balance={couponBal} onMax={() => setVal(String(couponBal))} logo={<TokenDot m={mk} size={18} badge="d" />} />
            : <AmountInput label="USDC to spend" value={val} onChange={setVal} unit="USDC" balance={usdcBal} onMax={() => setVal(String(usdcBal))} />}
          <div className="rounded-[12px] border border-line px-3 py-1">
            {rows || (
              <>
                <KV k="Price now" v={c ? `${usd(c.price, 4)} per coupon` : "–"} />
                <KV k="Implied yield" v={fmtApy(c?.impliedApy)} />
                <KV k="Pays in" v={fmtDays(days(s))} />
              </>
            )}
            <div className="flex items-center justify-between gap-2 py-1.5 text-[13px]"><span className="text-dim">Slippage</span><span className="flex gap-1">{SLIPS.map((x) => <Chip key={x} on={slip === x} onClick={() => setSlip(x)}>{x / 100}%</Chip>)}</span></div>
          </div>
          {mode === "sell" && couponBal === 0 && <Note>You hold no {label(under)}s. Get some by splitting {symbol} on <Link className="font-semibold text-lime" href={`/app/split?x=${symbol}`}>Split</Link>; test tokens come from the <Link className="font-semibold text-lime" href="/app/faucet">faucet</Link>.</Note>}
          {!c && <Note>This pool is waiting for its next payout terms. Trading resumes when the keeper posts them.</Note>}
          <ActionButton label={short ?? (q ? "Review" : "Enter an amount")} connectLabel="Connect wallet" disabled={!q || !!short} onClick={() => setReview(true)} />
        </div>
      ) : q && (
        <div className="space-y-3">
          <div className="rounded-[12px] bg-surface-2 px-3 py-1">
            {mode === "buy" ? <KV k="You pay (max)" v={`${usd(q.usdc)} (${usd(q.usdc * (1 + slip / 10_000))})`} /> : <KV k="You sell" v={`${amt(q.coupons)} coupons`} />}
            {mode === "sell" && <KV k="USDC (min)" v={`${usd(q.usdc)} (${usd(q.usdc * (1 - slip / 10_000))})`} />}
            {rows}
            <KV k="Fee" v="0.30% to LPs" />
          </div>
          <p className="text-[11.5px] leading-relaxed text-faint">
            {mode === "buy"
              ? "The yield is fixed by the price you pay. If the stock pays the projected dividends, holding to the payout date returns this yield. Dividends are set by the company and can change."
              : "You receive USDC now instead of waiting for the payouts. The discount is the pool's current yield over the time left."}
          </p>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button onClick={() => setReview(false)} className="h-[56px] rounded-full bg-surface-3 px-5 text-[15px] font-semibold text-ink">Back</button>
            <ActionButton label="Confirm and sign" connectLabel="Connect wallet" onClick={go} />
          </div>
        </div>
      )}
    </SheetOrPanel>
  );
}

export function TermAddSheet({ symbol, under, s, open, onClose, onDone, variant = "sheet" }: { symbol: string; under: string; s: TermPoolState; open: boolean; onClose: () => void; onDone: () => void; variant?: SheetVariant }) {
  const w = useTermWallet(symbol);
  const { v, tc, m } = w;
  const [val, setVal] = useState("");
  const [review, setReview] = useState(false);
  const reset = () => { setReview(false); setVal(""); };
  useEffect(() => { if (!open) reset(); }, [open]);
  const couponBal = Number(w.coupons) / 1e8, usdcBal = Number(w.usdc) / 1e6;
  const n = Number(val);
  const q = n > 0 && s.rd > 0 ? { coupons: n, usdc: Math.ceil(((n * s.ru) / s.rd) * 1e6) / 1e6, lp: (n * s.supply) / s.rd, share: n / (s.rd + n) } : null;
  const short = q && (n > couponBal + 1e-9 ? "Not enough coupons" : q.usdc > usdcBal + 1e-9 ? "Not enough USDC" : null);
  const go = async () => {
    if (!tc || !m || !q || !v.owner) return;
    const ixs = tc.add(v.owner, m, raw(q.coupons, 8), BigInt(Math.ceil(q.usdc * 1.01 * 1e6)), BigInt(Math.floor(q.lp * 0.99 * 1e8)));
    const sig = await v.run(`Add liquidity ${under} fixed yield pool`, ixs, (sg) => ({
      action: "pool", symbol, badge: "d", title: "Liquidity added", sig: sg, at: Date.now(),
      lines: [["Pool", `${under} coupon fixed yield`], ["Coupons", amt(q.coupons)], ["USDC", usd(q.usdc)], ["LP received", amt(q.lp, 6)], ["Share of pool", `${(q.share * 100).toFixed(3)}%`]],
    }));
    if (sig) { reset(); onClose(); onDone(); }
  };
  return (
    <SheetOrPanel variant={variant} open={open} onClose={onClose} title={review ? "Confirm add liquidity" : `Add liquidity · ${under} fixed yield`}>
      {!review ? (
        <div className="space-y-2">
          <AmountInput label="Coupons" value={val} onChange={setVal} unit={`${under}-D`} balance={couponBal} onMax={() => setVal(String(couponBal))} logo={<TokenDot m={marketOf({ symbol, under })} size={18} badge="d" />} />
          <div className="rounded-[12px] border border-line px-3 py-1">
            <KV k="USDC needed" v={q ? usd(q.usdc) : "–"} />
            <KV k="LP to receive" v={q ? amt(q.lp, 6) : "–"} />
            <KV k="Share of pool" v={q ? `${(q.share * 100).toFixed(3)}%` : "–"} />
            <KV k="Fee tier" v="0.30% to LPs" />
          </div>
          <Note>LPs earn the 0.30% trading fee and the dividends paid on the coupons the pool holds (claimed into the pool and paid out in {symbol} when you remove).</Note>
          <ActionButton label={short ?? (q ? "Review" : "Enter an amount")} connectLabel="Connect wallet" disabled={!q || !!short} onClick={() => setReview(true)} />
        </div>
      ) : q && (
        <div className="space-y-3">
          <div className="rounded-[12px] bg-surface-2 px-3 py-1">
            <KV k="Coupons" v={amt(q.coupons)} />
            <KV k="USDC (max)" v={`${usd(q.usdc)} (${usd(q.usdc * 1.01)})`} />
            <KV k="LP (min)" v={`${amt(q.lp, 6)} (${amt(q.lp * 0.99, 6)})`} />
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

export function TermRemoveSheet({ symbol, under, s, open, onClose, onDone, variant = "sheet" }: { symbol: string; under: string; s: TermPoolState; open: boolean; onClose: () => void; onDone: () => void; variant?: SheetVariant }) {
  const w = useTermWallet(symbol);
  const { v, tc, m } = w;
  const [part, setPart] = useState(50);
  const [review, setReview] = useState(false);
  const reset = () => setReview(false);
  useEffect(() => { if (!open) reset(); }, [open]);
  const lp = w.lp;
  const take = (lp * BigInt(part)) / 100n;
  const f = s.supply > 0 ? Number(take) / 1e8 / s.supply : 0;
  const q = { coupons: s.rd * f, usdc: s.ru * f, x: s.incomeX * f };
  const go = async () => {
    if (!tc || !m || !v.owner || take === 0n) return;
    const ixs = tc.remove(v.owner, m, take, raw(q.coupons * 0.99, 8), raw(q.usdc * 0.99, 6));
    const sig = await v.run(`Remove liquidity ${under} fixed yield pool`, ixs, (sg) => ({
      action: "pool", symbol, badge: "d", title: "Liquidity removed", sig: sg, at: Date.now(),
      lines: [["Pool", `${under} coupon fixed yield`], ["LP burned", amt(Number(take) / 1e8, 6)], ["Coupons", amt(q.coupons)], ["USDC", usd(q.usdc)], ...(q.x > 0 ? [[symbol, amt(q.x, 8)] as [string, string]] : [])],
    }));
    if (sig) { reset(); onClose(); onDone(); }
  };
  return (
    <SheetOrPanel variant={variant} open={open} onClose={onClose} title={review ? "Confirm remove liquidity" : `Remove liquidity · ${under} fixed yield`}>
      {!review ? (
        <div className="space-y-3">
          <div className="rounded-[14px] bg-surface-2 px-3 py-3">
            <div className="flex items-baseline justify-between"><span className="text-[11.5px] text-faint">Amount</span><span className="fig text-[26px] font-semibold text-ink">{part}%</span></div>
            <input type="range" min={1} max={100} value={part} onChange={(e) => setPart(Number(e.target.value))} aria-label="Percent of LP to remove" className="mt-2 w-full accent-[var(--color-lime,#c6f432)]" />
            <div className="mt-2 grid grid-cols-4 gap-1.5">{[25, 50, 75, 100].map((x) => <Chip key={x} on={part === x} onClick={() => setPart(x)}>{x === 100 ? "Max" : `${x}%`}</Chip>)}</div>
          </div>
          <div className="rounded-[12px] border border-line px-3 py-1">
            <KV k="Your LP" v={amt(Number(lp) / 1e8, 6)} />
            <KV k="Coupons back" v={amt(q.coupons)} />
            <KV k="USDC back" v={usd(q.usdc)} />
            <KV k={`Dividend income (${symbol})`} v={amt(q.x, 8)} />
          </div>
          {lp === 0n && <Note>You hold no LP in this fixed yield pool{v.owner ? "" : " (connect a wallet to see yours)"}.</Note>}
          <ActionButton label={lp === 0n ? "No LP to remove" : "Review"} connectLabel="Connect wallet" disabled={lp === 0n || take === 0n} onClick={() => setReview(true)} />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-[12px] bg-surface-2 px-3 py-1">
            <KV k="LP burned" v={amt(Number(take) / 1e8, 6)} />
            <KV k="Coupons (min)" v={`${amt(q.coupons)} (${amt(q.coupons * 0.99)})`} />
            <KV k="USDC (min)" v={`${usd(q.usdc)} (${usd(q.usdc * 0.99)})`} />
            {q.x > 0 && <KV k={symbol} v={amt(q.x, 8)} />}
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
