"use client";
import { Info } from "@/components/v3/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { createPortal } from "react-dom";
import { PublicKey } from "@solana/web3.js";
import { mapAnchorError, type SwapDirection } from "@pm-amm/sdk";
import { TokenDot } from "@/components/app/ui";
import { HeroCard } from "@/components/ui/HeroCard";
import { NetGrid } from "@/components/ui/NetGrid";
import { ReceiptTick } from "@/components/ui/ReceiptTick";
import { STOCK_THEMES } from "@/components/app/MarketArtwork";
import { usePredictMarkets, type MarketLive } from "@/components/predict/usePredictMarkets";
import { useTrader } from "@/components/predict/TraderProvider";
import { cents, endLabel, endsIn, pctStr, probPath, statusOf } from "@/components/predict/format";
import { quoteSwap, minOutput, marketState } from "@/lib/predict/helpers";
import { solscanTx, solscanAddr } from "@/lib/predict/config";
import { useMarkets } from "@/components/useMarkets";
import { usd, short, srcLabel } from "@/lib/format";

type Side = "YES" | "NO";
type Action = "Buy" | "Sell";
type Tab = "trades" | "depth" | "liquidity" | "rules" | "mine";

interface Receipt { title: string; lines: [string, string][]; sig: string }

function Portal({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.body), []);
  return el ? createPortal(children, el) : null;
}

const errText = (e: unknown) => {
  const m = mapAnchorError(e);
  if (m) return m.name === "SlippageExceeded" ? "Price moved past your slippage limit. Try again." : `${m.name}${m.msg ? `: ${m.msg}` : ""}`;
  const s = e instanceof Error ? e.message : String(e);
  if (/User rejected/i.test(s)) return "Signature rejected in the wallet.";
  return s.length > 220 ? s.slice(0, 220) + "…" : s;
};

export function MarketView({ m, initialSide, reload, embedded, onClose }: { m: MarketLive; initialSide: Side; reload: () => Promise<void>; embedded?: boolean; onClose?: () => void }) {
  const t = useTrader();
  const snap = useMarkets();
  const live = snap.get(m.spec.symbol);
  const theme = STOCK_THEMES[m.spec.symbol] ?? STOCK_THEMES.SPYx;
  const st = statusOf(m);
  const [side, setSide] = useState<Side>(initialSide);
  const [action, setAction] = useState<Action>("Buy");
  const [amount, setAmount] = useState("10");
  const [slip, setSlip] = useState(100);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [sheet, setSheet] = useState(false);
  const [tab, setTab] = useState<Tab>("trades");
  const [acct, setAcct] = useState<Awaited<ReturnType<typeof t.readClient.fetchMarket>>>(null);
  const [lp, setLp] = useState<{ shares: number; raw: unknown; deposited: number } | null>(null);
  const [lpAmt, setLpAmt] = useState("50");
  const pda = useMemo(() => new PublicKey(m.spec.market), [m.spec.market]);

  const loadAcct = async () => {
    try {
      setAcct(await t.readClient.fetchMarket(pda));
      if (t.owner) {
        const p = await t.readClient.fetchLpPosition(pda, t.owner).catch(() => null);
        setLp(p ? { shares: Number(p.shares.toString()) / 2 ** 64, raw: p.shares, deposited: Number(p.collateralDeposited.toString()) / 1e6 } : null);
      }
    } catch {
      /* rate limited, keep last */
    }
  };
  useEffect(() => {
    loadAcct();
    const id = setInterval(() => document.visibilityState === "visible" && loadAcct(), 15_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pda, t.owner?.toBase58()]);

  const yesBal = t.tokens[m.yesMint] ?? 0;
  const noBal = t.tokens[m.noMint] ?? 0;
  const price = acct && !acct.resolved ? marketState(acct).price : m.price;
  const sidePrice = side === "YES" ? price : 1 - price;
  const amt = Math.max(0, Number(amount) || 0);
  const dir: SwapDirection = action === "Buy" ? (side === "YES" ? "usdcToYes" : "usdcToNo") : side === "YES" ? "yesToUsdc" : "noToUsdc";
  const quote = useMemo(() => {
    if (!acct || st !== "live" || amt <= 0) return null;
    try {
      return quoteSwap(acct, dir, Math.floor(amt * 1e6));
    } catch {
      return null;
    }
  }, [acct, dir, amt, st]);
  const out = quote ? quote.out / 1e6 : 0;
  const avg = quote && out > 0 ? (action === "Buy" ? amt / out : out / amt) : 0;
  const after = useMemo(() => {
    if (!acct || !quote || amt <= 0) return null;
    // price after: quote a tiny trade post-move is not exposed; approximate with the marginal price from a 2x quote
    try {
      const q2 = quoteSwap(acct, dir, Math.floor(amt * 2e6));
      const marg = action === "Buy" ? (amt * 1e6) / Math.max(q2.out - quote.out, 1) : (q2.out - quote.out) / (amt * 1e6);
      return side === "YES" ? marg : 1 - marg;
    } catch {
      return null;
    }
  }, [acct, quote, dir, amt, action, side]);
  const maxIn = action === "Buy" ? t.usdc : side === "YES" ? yesBal : noBal;
  const insufficient = amt > maxIn + 1e-9;

  const run = async (label: string, fn: () => Promise<string>, rec: (sig: string) => Receipt) => {
    if (!t.client) return;
    setErr(null);
    setBusy(label);
    try {
      const sig = await fn();
      setReceipt(rec(sig));
      setSheet(false);
      await Promise.all([t.refresh(), loadAcct()]);
      setTimeout(() => reload(), 2500);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const submitTrade = () => {
    if (!quote || !t.client) return;
    const raw = Math.floor(amt * 1e6);
    const minOut = minOutput(quote, slip);
    run(`${action} ${side}`, () => t.client!.send.swap(pda, dir, raw, minOut), (sig) => ({
      title: `${action} ${side}`,
      lines: action === "Buy"
        ? [["Paid", `${amt.toFixed(2)} USDC`], ["Received", `${out.toFixed(2)} ${side}`], ["Avg price", cents(avg)], ["Pays if " + side, `${out.toFixed(2)} USDC`]]
        : [["Sold", `${amt.toFixed(2)} ${side}`], ["Received", `${out.toFixed(2)} USDC`], ["Avg price", cents(avg)]],
      sig,
    }));
  };

  const ticket = (inSheet: boolean) => (
    <div className="space-y-3">
      {st !== "live" ? (
        <SettlePanel m={m} yesBal={yesBal} noBal={noBal} busy={busy} onClaim={() => run("Claim", () => t.client!.send.claimWinnings(pda), (sig) => ({ title: "Claimed winnings", lines: [["Shares", `${(m.winner === "yes" ? yesBal : noBal).toFixed(2)} ${m.winner?.toUpperCase()}`], ["Paid", `${(m.winner === "yes" ? yesBal : noBal).toFixed(2)} USDC`]], sig }))} />
      ) : (
        <>
          <div className="flex items-center justify-between">
            <div className="flex rounded-full bg-surface-3 p-1">
              {(["Buy", "Sell"] as Action[]).map((a) => (
                <button key={a} type="button" onClick={() => { setAction(a); setAmount(a === "Buy" ? "10" : String(Math.floor((side === "YES" ? yesBal : noBal) * 100) / 100 || "")); }} className={`h-9 rounded-full px-5 text-[14px] font-medium transition-colors ${action === a ? "bg-ink text-bg" : "text-dim"}`}>{a}</button>
              ))}
            </div>
            <span className="text-[12px] text-dim">Market · pm-AMM</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(["YES", "NO"] as Side[]).map((s) => {
              const p = s === "YES" ? price : 1 - price;
              const on = side === s;
              return (
                <button key={s} type="button" onClick={() => setSide(s)} className={`flex items-center justify-between rounded-[18px] px-4 py-3 text-left transition-all ${on ? (s === "YES" ? "pm-yes" : "pm-no") : "bg-surface-3 text-ink"}`}>
                  <span><span className="block text-[14px] font-semibold">{action} {s}</span><span className={`text-[10px] ${on ? "opacity-95" : "text-dim"}`}>{(s === "YES" ? yesBal : noBal) > 0 ? `${(s === "YES" ? yesBal : noBal).toFixed(2)} held` : "Pays 1 USDC"}</span></span>
                  <span className="num text-[18px] font-semibold">{cents(p)}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[11px] text-dim">
            <span>{action === "Buy" ? "Available" : `${side} held`}</span>
            <span className="num text-ink">{maxIn.toLocaleString("en-US", { maximumFractionDigits: 2 })} {action === "Buy" ? "USDC" : side}</span>
          </div>
          <div className="flex flex-col items-center py-2">
            <span className="text-[13px] text-dim">Amount</span>
            <div className="mt-1 flex items-baseline justify-center gap-2">
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Amount" style={{ width: `${Math.max(1, amount.length) * 0.6 + 0.2}em` }} className="num bg-transparent text-center text-[52px] font-semibold leading-none tracking-[-0.045em] text-ink outline-none" />
              <span className="text-[17px] font-medium text-dim">{action === "Buy" ? "USDC" : side}</span>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {(action === "Buy" ? [5, 10, 25, 100] : [0.25, 0.5, 0.75, 1]).map((v) => (
              <button key={v} type="button" onClick={() => setAmount(action === "Buy" ? String(v) : String(Math.floor(maxIn * v * 100) / 100))} className="h-10 rounded-full bg-surface-3 text-[14px] font-medium text-ink transition-transform active:scale-95">{action === "Buy" ? `$${v}` : v === 1 ? "Max" : `${v * 100}%`}</button>
            ))}
          </div>
          <div className="space-y-2 rounded-[20px] bg-surface-2 p-4 text-[13px]">
            <QRow k={action === "Buy" ? "Shares out" : "USDC out"} v={quote ? `${out.toFixed(2)} ${action === "Buy" ? side : "USDC"}` : "…"} strong />
            <QRow k="Avg price" v={quote ? cents(avg) : "…"} />
            <QRow k={`${side} price after`} v={after != null ? cents(Math.min(Math.max(after, 0), 1)) : "…"} />
            <QRow k="Fee (2% USDC leg)" v={quote ? `${(quote.fee / 1e6).toFixed(3)} USDC` : "…"} />
            {action === "Buy" && <QRow k={`Pays if ${side}`} v={quote ? `${out.toFixed(2)} USDC (${amt > 0 ? `+${(((out - amt) / amt) * 100).toFixed(1)}%` : ""})` : "…"} accent />}
            <div className="flex items-center justify-between pt-1">
              <span className="text-dim">Slippage</span>
              <div className="flex gap-1">
                {[50, 100, 300].map((b) => (
                  <button key={b} type="button" onClick={() => setSlip(b)} className={`num rounded-full px-2.5 py-1 text-[12px] ${slip === b ? "bg-ink text-bg" : "bg-surface-3 text-dim"}`}>{b / 100}%</button>
                ))}
              </div>
            </div>
          </div>
          {err && <div className="rounded-[16px] bg-down/10 px-3.5 py-2.5 text-[13px] text-down">{err}</div>}
          {t.usdc < 1 && action === "Buy" ? (
            <button type="button" disabled={t.status === "funding"} onClick={async () => { const r = await t.fund(); if (!r.ok) setErr(r.msg); }} className="h-14 w-full rounded-full bg-lime text-[16px] font-semibold text-[#121a02] disabled:opacity-60">{t.status === "funding" ? "Funding your wallet…" : "Get assets"}</button>
          ) : (
            <button type="button" disabled={!quote || insufficient || !!busy || !t.client || amt <= 0} onClick={submitTrade} className="h-14 w-full rounded-full bg-lime text-[16px] font-semibold text-[#121a02] transition-all active:scale-[0.98] disabled:opacity-50">
              {busy ? `Signing ${busy}…` : insufficient ? "Not enough balance" : `${action} ${side} · ${amt.toFixed(2)} ${action === "Buy" ? "USDC" : side}`}
            </button>
          )}
          <div className="text-center text-[12px] text-faint">
            {t.mode === "wallet" ? "Signs with your connected wallet." : "Signs instantly in this browser."}
          </div>
        </>
      )}
    </div>
  );

  const path = probPath(m);
  const closeReceipt = () => { setReceipt(null); if (embedded) onClose?.(); };
  const receiptEl = (
      <Portal>
      <AnimatePresence>
        {receipt && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(22,22,20,0.4)] p-3 backdrop-blur-md" onClick={closeReceipt}>
            <motion.div initial={{ scale: 0.94, y: 18, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="coupon-hero on-dark relative w-full max-w-md overflow-hidden rounded-[36px] p-6 text-white">
              <NetGrid size={360} place="bottom" />
              <div className="relative flex flex-col items-center pt-2 text-center">
                <ReceiptTick />
                <span className="mt-4 text-[13px] text-white/55">Confirmed on Solana</span>
                <div className="mt-1.5 text-[30px] font-semibold leading-tight tracking-[-0.04em] text-white">{receipt.title}</div>
                <div className="mt-1.5 line-clamp-2 text-[13px] text-white/55">{m.spec.question}</div>
              </div>
              <div className="relative mt-5 space-y-2.5 rounded-[22px] bg-white/[0.06] p-4 text-[13.5px]">{receipt.lines.map(([k, v]) => <QRow key={k} k={k} v={v} />)}</div>
              <div className="relative mt-4 text-[12px] text-white/60">Transaction signature</div>
              <a href={solscanTx(receipt.sig)} target="_blank" rel="noreferrer" className="num relative mt-1 block break-all text-[11.5px] text-white/80 underline">{receipt.sig}</a>
              <button type="button" onClick={closeReceipt} className="relative mt-5 h-14 w-full rounded-full bg-lime text-[16px] font-semibold text-[#121a02]">Done</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );

  const [desk, setDesk] = useState(false);
  useEffect(() => { const q = window.matchMedia("(min-width: 1024px)"); const f = () => setDesk(q.matches); f(); q.addEventListener("change", f); return () => q.removeEventListener("change", f); }, []);
  useEffect(() => { if (!embedded) return; const k = (e: KeyboardEvent) => e.key === "Escape" && !receipt && onClose?.(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [embedded, receipt, onClose]);

  if (embedded) {
    const sym = m.spec.symbol.replace(/x$/, "");
    return (
      <>
        <Portal>
          <AnimatePresence>
            {!receipt && (
              <motion.div key="bd" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[75] flex items-end justify-center bg-[rgba(22,22,20,0.34)] backdrop-blur-[6px] lg:items-stretch lg:justify-end" onClick={onClose}>
                <motion.div role="dialog" aria-label={`Trade ${m.spec.question}`} initial={desk ? { x: 48, opacity: 0 } : { y: "100%" }} animate={{ x: 0, y: 0, opacity: 1 }} exit={desk ? { x: 48, opacity: 0 } : { y: "100%" }} transition={{ type: "spring", stiffness: 380, damping: 36 }} onClick={(e) => e.stopPropagation()}
                  className="trade-panel max-h-[92svh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-surface p-4 pb-6 lg:max-h-none lg:h-full lg:w-[440px] lg:max-w-none lg:rounded-none lg:rounded-l-[28px] lg:p-6">
                  <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-2 lg:hidden" />
                  <div className="flex items-start gap-3">
                    <TokenDot m={{ x: m.spec.symbol, under: m.spec.symbol, hue: theme.primary }} size={30} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] text-dim">{sym} · {st === "live" ? `ends ${endLabel(m.endTs)}` : st === "awaiting" ? "settling" : `settled ${m.winner?.toUpperCase()}`}</div>
                      <div className="mt-0.5 text-[15px] font-semibold leading-snug text-ink">{m.spec.question}</div>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-3 text-ink">✕</button>
                  </div>
                  <div className="mt-3 flex items-baseline gap-2"><span className="num text-[30px] font-semibold leading-none tracking-[-0.04em] text-ink">{pctStr(price)}</span><span className="text-[13px] text-dim">chance of Yes · {usd(m.volume, 0)} volume</span></div>
                  <div className="mt-2 rounded-[16px] bg-surface-2 p-3"><ProbChart pts={path} /></div>
                  <div className="mt-4">{ticket(true)}</div>
                  <Link href={`/app/predictions/${m.spec.market}`} className="mt-3 block text-center text-[12.5px] text-dim underline underline-offset-4">Full market, trades and rules</Link>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </Portal>
        {receiptEl}
      </>
    );
  }

  return (
    <div className="space-y-4 pb-32 sm:space-y-5 lg:pb-16">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <Link href="/app/predictions" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-[15px] text-ink transition-transform active:scale-95" aria-label="Back to Predictions">←</Link>
          <TokenDot m={{ x: m.spec.symbol, under: m.spec.symbol, hue: theme.primary }} size={30} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="num text-sm font-bold text-ink sm:text-base">{m.spec.symbol}</span>
              <span className="hidden truncate text-xs text-dim sm:inline">· {m.spec.kind === "price" ? "Price market · Pyth" : "Dividend market · Token-2022 multiplier"}</span>
            </div>
            <div className="truncate text-[11px] text-dim">{st === "live" ? `Ends ${endLabel(m.endTs)} · ${endsIn(m.endTs)} left` : st === "awaiting" ? `Ended ${endLabel(m.endTs)} · settling` : `Settled ${m.winner?.toUpperCase()}`}</div>
          </div>
        </div>
        <a href={solscanAddr(m.spec.market)} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-surface px-3 py-1.5 text-[12px] font-medium text-ink">
          <span className="live-dot h-1.5 w-1.5 rounded-full bg-up" /> pm-AMM pool ↗
        </a>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-[1.44fr_0.86fr] lg:items-start">
        <div className="space-y-4">
          <HeroCard pad="p-5 sm:p-6">
            <h1 className="text-[19px] font-semibold leading-[1.25] tracking-[-0.02em] text-white sm:text-[26px]">{m.spec.question}</h1>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="num text-[52px] font-semibold leading-none tracking-[-0.045em] text-lime">{pctStr(price)}</span>
                <span className="text-[15px] text-white/55">chance</span>
                <span className="num rounded-full bg-white/10 px-2.5 py-1 text-[11.5px] font-medium text-white/70">{m.trades.filter((x) => x.price != null).length} fills</span>
              </div>
              <div className="flex items-center gap-3 text-[12.5px]">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-lime" /><span className="num font-semibold text-ink">Yes {cents(price)}</span></span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-down" /><span className="num font-semibold text-ink">No {cents(1 - price)}</span></span>
              </div>
            </div>
            <div className="mt-3"><ProbChart pts={path} /></div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4 sm:text-xs">
              <Stat k="Volume" v={usd(m.volume, 2)} />
              <Stat k="Pool value" v={usd(m.poolValue, 2)} />
              <Stat k="Traders" v={String(m.traders)} />
              <Stat k={m.spec.kind === "price" ? `${m.spec.symbol} · ${srcLabel(live?.priceSource)}` : "Multiplier now"} v={m.spec.kind === "price" ? (live?.xPrice ? usd(live.xPrice) : "…") : live?.multiplier ? live.multiplier.toFixed(6) : "…"} />
            </div>
          </HeroCard>

          <div className="overflow-hidden rounded-[24px] bg-surface">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-3 pb-1 pt-3 sm:px-4">
              {([["trades", `Trades (${m.trades.filter((x) => x.price != null).length})`], ["depth", "Depth"], ["liquidity", "Liquidity"], ["rules", "Rules & settlement"], ["mine", "My position"]] as [Tab, string][]).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setTab(k)} className={`h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors ${tab === k ? "bg-ink text-bg" : "bg-surface-3 text-dim"}`}>{l}</button>
              ))}
            </div>
            <div className="p-3 sm:p-4">
              {tab === "trades" && <Trades m={m} me={t.owner?.toBase58()} />}
              {tab === "depth" && <Depth acct={acct} live={st === "live"} />}
              {tab === "liquidity" && (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center gap-1 text-dim">Fund both sides, earn fees<Info title="Liquidity" size={14}><p>Liquidity providers fund both sides of the pool. Liquidity decays as √(time left), so the pool pays LPs a steady stream of YES and NO shares as the market runs, while half of the 2% swap fee goes to the market creator and half to the PREDICT DAO.</p></Info></div>
                  <div className="grid grid-cols-3 gap-2">
                    <Stat k="Pool value" v={usd(m.poolValue, 2)} />
                    <Stat k="Your LP shares" v={lp ? lp.shares.toFixed(4) : "0"} />
                    <Stat k="You deposited" v={lp ? `${lp.deposited.toFixed(2)} USDC` : "0"} />
                  </div>
                  {st === "live" && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input value={lpAmt} onChange={(e) => setLpAmt(e.target.value.replace(/[^0-9.]/g, ""))} className="num h-9 w-24 rounded-lg border border-line-2 bg-bg px-2 text-right text-ink outline-none" />
                      <button type="button" disabled={!!busy || !t.client} onClick={() => run("Add liquidity", () => t.client!.send.depositLiquidity(pda, Number(lpAmt)), (sig) => ({ title: "Liquidity added", lines: [["Deposited", `${Number(lpAmt).toFixed(2)} USDC`]], sig }))} className="h-9 rounded-lg bg-lime px-3 font-semibold text-bg disabled:opacity-50">Add USDC</button>
                      {lp && lp.shares > 0 && <button type="button" disabled={!!busy} onClick={() => run("Remove liquidity", () => t.client!.send.withdrawLiquidity(pda, lp.raw as never), (sig) => ({ title: "Liquidity removed", lines: [["LP shares", lp.shares.toFixed(4)]], sig }))} className="h-9 rounded-lg border border-line-2 px-3 font-semibold text-ink disabled:opacity-50">Withdraw all</button>}
                      {lp && lp.shares > 0 && <button type="button" disabled={!!busy} onClick={() => run("Claim LP residuals", () => t.client!.send.claimLpResiduals(pda), (sig) => ({ title: "LP residuals claimed", lines: [], sig }))} className="h-9 rounded-lg border border-line-2 px-3 font-semibold text-ink disabled:opacity-50">Claim LP shares</button>}
                    </div>
                  )}
                  {err && <div className="text-down">{err}</div>}
                </div>
              )}
              {tab === "rules" && <Rules m={m} />}
              {tab === "mine" && (
                <div className="space-y-2 text-xs">
                  <div className="grid grid-cols-3 gap-2">
                    <Stat k="YES held" v={yesBal.toFixed(2)} />
                    <Stat k="NO held" v={noBal.toFixed(2)} />
                    <Stat k="Value now" v={`${(yesBal * price + noBal * (1 - price)).toFixed(2)} USDC`} />
                  </div>
                  {yesBal > 0.01 && noBal > 0.01 && st === "live" && (
                    <button type="button" disabled={!!busy} onClick={() => { const n = Math.floor(Math.min(yesBal, noBal) * 1e6); run("Redeem pair", () => t.client!.send.redeemPair(pda, n), (sig) => ({ title: "Pairs redeemed", lines: [["Redeemed", `${(n / 1e6).toFixed(2)} YES + NO`], ["Received", `${(n / 1e6).toFixed(2)} USDC`]], sig })); }} className="h-9 rounded-lg border border-line-2 px-3 font-semibold text-ink">Redeem {Math.min(yesBal, noBal).toFixed(2)} YES+NO for USDC</button>
                  )}
                  <div className="text-faint">Wallet {t.owner ? <a className="underline" target="_blank" rel="noreferrer" href={solscanAddr(t.owner.toBase58())}>{short(t.owner.toBase58())}</a> : "…"}</div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="hidden lg:sticky lg:top-20 lg:block">
          <div className="overflow-hidden rounded-[28px] bg-surface p-5">{ticket(false)}</div>
        </div>
      </div>

      {st === "live" && (
        <Portal>
          <div className="fixed inset-x-0 above-dock z-30 px-3 lg:hidden">
            <div className="flex items-center gap-2 rounded-full bg-surface p-1.5 shadow-[0_12px_32px_-14px_rgba(22,22,20,0.35)] ring-1 ring-line">
              <button type="button" onClick={() => { setSide("YES"); setAction("Buy"); setSheet(true); }} className="flex h-12 flex-1 items-center justify-between rounded-full bg-lime px-4 font-semibold text-[#121a02]">
                <span className="text-[14px]">Buy Yes</span><span className="num text-[15px] font-semibold">{cents(price)}</span>
              </button>
              <button type="button" onClick={() => { setSide("NO"); setAction("Buy"); setSheet(true); }} className="flex h-12 flex-1 items-center justify-between rounded-full bg-[#161615] px-4 font-semibold text-white">
                <span className="text-[14px]">Buy No</span><span className="num text-[15px] font-semibold">{cents(1 - price)}</span>
              </button>
            </div>
          </div>
        </Portal>
      )}

      <Portal>
        <AnimatePresence>
          {sheet && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[75] flex items-end justify-center bg-[rgba(22,22,20,0.34)] p-2 backdrop-blur-[6px] sm:items-center sm:p-4" onClick={() => setSheet(false)}>
              <motion.div initial={{ y: "100%", opacity: 0.5 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "100%", opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 34 }} onClick={(e) => e.stopPropagation()} className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-[40px] bg-surface p-5 pb-6 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.35)]">
                <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line-2 sm:hidden" />
                <div className="mb-3 line-clamp-2 text-center text-[15px] font-semibold text-ink">{m.spec.question}</div>
                {ticket(true)}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </Portal>

      {receiptEl}
    </div>
  );
}

function QRow({ k, v, strong, accent }: { k: string; v: React.ReactNode; strong?: boolean; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-dim">{k}</span>
      <span className={`num text-right ${accent ? "text-up" : "text-ink"} ${strong ? "font-semibold" : ""}`}>{v}</span>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-[16px] bg-surface-2 px-3 py-2.5">
      <div className="truncate text-[11.5px] text-dim">{k}</div>
      <div className="num mt-0.5 truncate text-[14px] font-semibold text-ink">{v}</div>
    </div>
  );
}

function SettlePanel({ m, yesBal, noBal, busy, onClaim }: { m: MarketLive; yesBal: number; noBal: number; busy: string | null; onClaim: () => void }) {
  const win = m.winner === "yes" ? yesBal : m.winner === "no" ? noBal : 0;
  const r = m.spec.resolution;
  return (
    <div className="space-y-3 text-xs">
      <div className="display text-xl text-ink">{m.resolved ? `Settled ${m.winner?.toUpperCase()}` : "Trading closed"}</div>
      {!m.resolved && <p className="text-dim">The market ended {endLabel(m.endTs)}. The Coupon Resolver settles it from {m.spec.kind === "price" ? "the first Pyth print at or after the end" : "the xStock multiplier on mainnet"}.</p>}
      {r && (
        <div className="space-y-1.5 rounded-xl border border-line bg-surface-2/40 p-3">
          <QRow k="Source" v={r.source} />
          <QRow k="Value" v={m.spec.kind === "price" ? usd(r.value) : r.value.toFixed(8)} />
          <QRow k="Settle tx" v={<a className="text-lime underline" href={solscanTx(r.sig)} target="_blank" rel="noreferrer">{short(r.sig, 6, 6)}</a>} />
        </div>
      )}
      {m.resolved && win > 0 && <button type="button" disabled={!!busy} onClick={onClaim} className="h-14 w-full rounded-full bg-lime text-[16px] font-semibold text-[#121a02] disabled:opacity-60">{busy ? "Claiming…" : `Claim ${win.toFixed(2)} USDC`}</button>}
      {m.resolved && win === 0 && <div className="text-dim">No winning shares in this wallet.</div>}
    </div>
  );
}

function Trades({ m, me }: { m: MarketLive; me?: string }) {
  const rows = m.trades.filter((x) => x.kind !== "other");
  if (!rows.length) return <div className="py-6 text-center text-xs text-dim">No activity yet. Be the first trade.</div>;
  return (
    <div className="no-scrollbar max-h-[360px] overflow-y-auto">
      <table className="w-full text-[11px] sm:text-xs">
        <thead className="text-left text-dim">
          <tr><th className="py-1.5 font-medium">Action</th><th className="font-medium">Shares</th><th className="font-medium">USDC</th><th className="font-medium">Price</th><th className="hidden font-medium sm:table-cell">Wallet</th><th className="text-right font-medium">Tx</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.sig} className="border-t border-line/60">
              <td className={`py-1.5 font-semibold ${r.side === "YES" ? "text-up" : r.side === "NO" ? "text-down" : "text-ink"}`}>{r.kind === "buy" || r.kind === "sell" ? `${r.kind === "buy" ? "Buy" : "Sell"} ${r.side}` : r.kind[0].toUpperCase() + r.kind.slice(1)}</td>
              <td className="num">{r.shares ? r.shares.toFixed(2) : "·"}</td>
              <td className="num">{r.usdc ? r.usdc.toFixed(2) : "·"}</td>
              <td className="num">{r.price != null ? cents(r.price) : "·"}</td>
              <td className="num hidden text-dim sm:table-cell">{r.wallet === me ? "you" : short(r.wallet)}</td>
              <td className="num text-right"><a className="text-lime underline" href={solscanTx(r.sig)} target="_blank" rel="noreferrer">{new Date(r.ts * 1000).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}</a></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Depth({ acct, live }: { acct: Parameters<typeof quoteSwap>[0] | null; live: boolean }) {
  if (!acct || !live) return <div className="py-6 text-center text-xs text-dim">{live ? "Reading the pool…" : "Trading is closed."}</div>;
  const sizes = [1, 10, 50, 100, 250, 500];
  const p0 = marketState(acct).price;
  const row = (dir: SwapDirection, s: number) => {
    try {
      const q = quoteSwap(acct, dir, s * 1e6);
      return q.out > 0 ? s / (q.out / 1e6) : null;
    } catch {
      return null;
    }
  };
  return (
    <div className="space-y-2 text-[11px] sm:text-xs">
      <div className="flex items-center gap-1 text-dim">Exact fills by size<Info title="Quotes" size={14}><p>There is no order book: this is the exact fill you get from the pool for each order size, fee included, computed from the live reserves.</p></Info></div>
      <table className="w-full">
        <thead className="text-left text-dim"><tr><th className="py-1.5 font-medium">Size</th><th className="font-medium text-up">Buy YES avg</th><th className="font-medium text-up">Impact</th><th className="font-medium text-down">Buy NO avg</th><th className="font-medium text-down">Impact</th></tr></thead>
        <tbody>
          {sizes.map((s) => {
            const y = row("usdcToYes", s), n = row("usdcToNo", s);
            return (
              <tr key={s} className="num border-t border-line/60">
                <td className="py-1.5">${s}</td>
                <td>{y ? cents(y) : "…"}</td><td className="text-dim">{y ? `${(((y - p0) / p0) * 100).toFixed(1)}%` : ""}</td>
                <td>{n ? cents(n) : "…"}</td><td className="text-dim">{n ? `${(((n - (1 - p0)) / (1 - p0)) * 100).toFixed(1)}%` : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Rules({ m }: { m: MarketLive }) {
  return (
    <div className="space-y-3 text-xs">
      <p className="leading-relaxed text-ink">{m.spec.rules}</p>
      <div className="space-y-1.5 rounded-xl border border-line bg-surface-2/40 p-3">
        <QRow k="Market (pm-AMM)" v={<a className="text-lime underline" href={solscanAddr(m.spec.market)} target="_blank" rel="noreferrer">{short(m.spec.market, 6, 6)}</a>} />
        <QRow k="YES mint" v={<a className="underline" href={solscanAddr(m.yesMint)} target="_blank" rel="noreferrer">{short(m.yesMint, 6, 6)}</a>} />
        <QRow k="NO mint" v={<a className="underline" href={solscanAddr(m.noMint)} target="_blank" rel="noreferrer">{short(m.noMint, 6, 6)}</a>} />
        <QRow k="Created" v={<a className="underline" href={solscanTx(m.spec.createSig)} target="_blank" rel="noreferrer">{short(m.spec.createSig, 6, 6)}</a>} />
        <QRow k="Seed" v={`${m.spec.seedUsdc} USDC at ${m.spec.seedBps / 100}% YES`} />
        {m.spec.kind === "price" ? <QRow k="Pyth feed" v={short(m.spec.feedId ?? "", 8, 6)} /> : <QRow k="Multiplier at open" v={m.spec.baseMultiplier?.toFixed(10) ?? ""} />}
        <QRow k="Ends" v={endLabel(m.endTs)} />
        {m.spec.resolution && <QRow k="Settled" v={`${m.spec.resolution.side.toUpperCase()} from ${m.spec.resolution.source}`} />}
      </div>
      <div className="flex justify-end"><Info title="Settlement" size={14}><p>Settlement runs through the Coupon Resolver, the authority of every Coupon market. It publishes the oracle value, its timestamp and the settle transaction with each result.</p></Info></div>
    </div>
  );
}

function ProbChart({ pts }: { pts: { t: number; p: number }[] }) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = 200, P = 8;
  const t0 = pts[0]?.t ?? 0, t1 = Math.max(pts[pts.length - 1]?.t ?? 1, t0 + 1);
  const X = (t: number) => P + ((t - t0) / (t1 - t0)) * (W - 2 * P);
  const Y = (p: number) => P + (1 - p) * (H - 2 * P);
  let d = "";
  pts.forEach((q, i) => {
    d += i === 0 ? `M${X(q.t)},${Y(q.p)}` : `H${X(q.t)}V${Y(q.p)}`;
  });
  const area = `${d}V${H - P}H${X(pts[0]?.t ?? 0)}Z`;
  const h = hover != null ? pts[hover] : pts[pts.length - 1];
  return (
    <div className="relative">
      <div className="mb-1 flex items-center justify-between text-[11px] text-dim">
        <span className="num">{h ? new Date(h.t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : ""}</span>
        <span className="num text-lime">Yes {h ? cents(h.p) : ""}</span>
      </div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="h-[180px] w-full sm:h-[220px]" preserveAspectRatio="none"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = ref.current?.getBoundingClientRect();
          if (!r) return;
          const t = t0 + ((e.clientX - r.left) / r.width) * (t1 - t0);
          let idx = 0;
          pts.forEach((q, i) => { if (q.t <= t) idx = i; });
          setHover(idx);
        }}>
        <defs>
          <linearGradient id="pg" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#C8F560" stopOpacity="0.28" /><stop offset="100%" stopColor="#C8F560" stopOpacity="0" /></linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={P} x2={W - P} y1={Y(g)} y2={Y(g)} stroke="rgba(255,255,255,0.06)" strokeDasharray="4 4" />)}
        <path d={area} fill="url(#pg)" />
        <path d={d} fill="none" stroke="#C8F560" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
        {h && <circle cx={X(h.t)} cy={Y(h.p)} r="4" fill="#C8F560" />}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-faint"><span>Seed</span><span>Each step is a real fill</span><span>Now</span></div>
    </div>
  );
}

