"use client";
/**
 * Order management for the perps terminal: TP/SL entry by price, ROI or PnL, partial and trailing
 * protection, close by limit, reverse, close all, edits, max slippage, order states, history and
 * fill toasts. Every action is a coupon_perps instruction; nothing here is simulated.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { perpsClient, perpsTx } from "@/lib/perps/config";
import { ORDER_KIND, ORDER_KIND_NAME, isProtection, type OrderState, type PositionState, type Side } from "@/lib/perps/sdk";
import type { PerpMarketLive, PerpOrderEvent, PerpsState, PerpTrade } from "@/lib/perps/server";
import { acceptablePrice, pnlAt, priceForPnl, priceForRoi, protectionOf, roiAt, slValid, tpValid, trailStop, wouldTrigger } from "@/lib/perps/orders";
import { BottomSheet, GREEN, Logo, Portal, RED, fmtPx, fmtUsd, signed, timeAgo, type Receipt } from "./parts";
import type { usePerpsAccount } from "./usePerps";
import { positionView } from "./view";

type Account = ReturnType<typeof usePerpsAccount>;
export type Run = (label: string, fn: () => Promise<{ sig: string; receipt: Omit<Receipt, "sig"> }>) => Promise<void>;
const px6 = (n: number) => BigInt(Math.round(n * 1e6));
const nonceBase = () => BigInt(Date.now()) * 100n;

// ---------- max slippage ----------
const SLIP_KEY = "coupon.perps.slippageBps";
export const SLIP_CHOICES = [10, 50, 100, 200];
export function useSlippage() {
  const [bps, setBps] = useState(50);
  useEffect(() => {
    const load = () => { const v = Number(localStorage.getItem(SLIP_KEY)); if (v > 0 && v <= 500) setBps(v); };
    load();
    window.addEventListener("coupon-slippage", load);
    return () => window.removeEventListener("coupon-slippage", load);
  }, []);
  const set = (v: number) => { const c = Math.min(500, Math.max(1, Math.round(v))); setBps(c); localStorage.setItem(SLIP_KEY, String(c)); window.dispatchEvent(new Event("coupon-slippage")); };
  return [bps, set] as const;
}
export function SlippageControl({ bps, onChange }: { bps: number; onChange: (v: number) => void }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  return (
    <>
      <button data-tap="perp-slippage" onClick={() => setOpen(true)} className="num flex items-center gap-1 text-[11px] text-dim hover:text-ink" aria-label="Max slippage">
        Slippage <span className="font-semibold text-ink">{(bps / 100).toFixed(bps % 10 ? 2 : 1)}%</span> <span className="text-[10px]">▾</span>
      </button>
      <BottomSheet always open={open} onClose={() => setOpen(false)} title="Max slippage">
        <div className="space-y-3 pb-2">
          <p className="text-[12px] leading-snug text-dim">Market orders and market closes are refused on chain if the fill is worse than the Pyth price plus this tolerance. Your setting is saved on this device.</p>
          <div className="grid grid-cols-4 gap-1.5">
            {SLIP_CHOICES.map((c) => (
              <button key={c} onClick={() => { onChange(c); setCustom(""); }} className={`num h-10 rounded-lg border text-[13px] font-semibold ${bps === c ? "border-lime bg-lime/10 text-lime" : "border-line-2 text-ink hover:border-lime/40"}`}>{(c / 100).toFixed(c % 10 ? 2 : 1)}%</button>
            ))}
          </div>
          <PxField label="Custom (%)" value={custom} onChange={(v) => { setCustom(v); const n = Number(v); if (n > 0) onChange(n * 100); }} hint="0.01 to 5" />
          {bps > 200 && <div className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[11px] text-warn">A wide tolerance can fill far from the price you see.</div>}
          <button onClick={() => setOpen(false)} className="h-11 w-full rounded-xl bg-lime text-sm font-bold text-bg">Done</button>
        </div>
      </BottomSheet>
    </>
  );
}

// ---------- inputs ----------
export function PxField({ label, value, onChange, right, hint, foot, invalid }: { label: string; value: string; onChange: (v: string) => void; right?: React.ReactNode; hint?: string; foot?: React.ReactNode; invalid?: boolean }) {
  return (
    <div>
      <label className={`flex h-11 items-center gap-2 rounded-lg border bg-surface-2 px-2.5 focus-within:border-lime/60 ${invalid ? "border-down/60" : "border-line-2"}`}>
        <span className="min-w-0 flex-1">
          <span className="block text-[9px] leading-none text-dim">{label}{hint && <span className="text-faint"> · {hint}</span>}</span>
          <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.-]/g, ""))} className="num mt-1 w-full min-w-0 bg-transparent text-sm font-semibold text-ink outline-none" />
        </span>
        {right}
      </label>
      {foot && <div className="num mt-0.5 px-0.5 text-[10px] leading-tight">{foot}</div>}
    </div>
  );
}

export type TpSlMode = "price" | "roi" | "pnl";
const MODES: [TpSlMode, string][] = [["price", "Price"], ["roi", "ROI %"], ["pnl", "PnL $"]];
/**
 * Take profit / stop loss by price, ROI % on margin or PnL in USD (one toggle per field). Reports the
 * trigger price to the parent and shows the estimated PnL and ROI under the field.
 */
export function TpSlField({ kind, side, entry, size, margin, liq, onPrice, reset }: { kind: "tp" | "sl"; side: Side; entry: number; size: number; margin: number; liq: number; onPrice: (px: number) => void; reset?: unknown }) {
  const [mode, setMode] = useState<TpSlMode>("price");
  const [raw, setRaw] = useState("");
  useEffect(() => { setRaw(""); onPrice(0); }, [reset]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Number(raw);
  const signedN = kind === "sl" && mode !== "price" ? -Math.abs(n) : Math.abs(n);
  const price = !raw || !(n !== 0) ? 0 : mode === "price" ? n : mode === "roi" ? priceForRoi(side, entry, size, margin, signedN) : priceForPnl(side, entry, size, signedN);
  useEffect(() => { onPrice(price > 0 ? price : 0); }, [price]); // eslint-disable-line react-hooks/exhaustive-deps
  const pnl = price > 0 ? pnlAt(side, entry, size, price) : 0;
  const roi = price > 0 ? roiAt(side, entry, size, margin, price) : 0;
  const bad = price > 0 && (kind === "tp" ? !tpValid(side, entry, price) : !slValid(side, entry, price, liq));
  const label = kind === "tp" ? "Take profit" : "Stop loss";
  return (
    <PxField
      label={`${label} ${mode === "price" ? "(USD)" : mode === "roi" ? "(ROI %)" : "(PnL USD)"}`}
      value={raw}
      onChange={setRaw}
      invalid={bad}
      right={
        <select aria-label={`${label} by`} value={mode} onChange={(e) => { setMode(e.target.value as TpSlMode); setRaw(""); }} className="rounded-md border border-line-2 bg-surface-3 px-1 py-0.5 text-[10px] font-semibold text-ink outline-none">
          {MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      }
      foot={price > 0 ? (
        bad ? <span className="text-down">{kind === "tp" ? `Must be ${side === 0 ? "above" : "below"} ${fmtPx(entry)}` : `Must sit between ${fmtPx(entry)} and liq. ${fmtPx(liq)}`}</span>
          : <span className="text-dim">{mode === "price" ? "" : <>Trigger <span className="text-ink">{fmtPx(price)}</span> · </>}Est. PnL <span style={{ color: pnl >= 0 ? GREEN : RED }}>{signed(pnl, 2).replace(/^([+-])/, "$1$")}</span> ({signed(roi, 1)}%)</span>
      ) : <span className="text-faint">{kind === "tp" ? "Optional" : "Optional"}</span>}
    />
  );
}

// ---------- order status ----------
export type OrderLive = { status: "waiting" | "triggered" | "stale"; stop?: number; label: string };
export function orderLive(o: OrderState, m: PerpMarketLive | undefined, pos: PositionState | undefined): OrderLive {
  if (isProtection(o.kind) && (!pos || pos.size === 0n || ((o.flags & 1) !== 0 && o.epoch !== pos.epoch))) return { status: "stale", label: "Position closed, removing" };
  if (!m) return { status: "waiting", label: "Waiting" };
  const hit = wouldTrigger(o, px6(m.price), px6(m.conf));
  const stop = o.kind === ORDER_KIND.TRAILING_STOP ? trailStop(o) : null;
  if (o.kind === ORDER_KIND.TRAILING_STOP && stop === null) return { status: "waiting", label: `Activates at ${fmtPx(Number(o.trigger) / 1e6)}` };
  return { status: hit ? "triggered" : "waiting", stop: stop !== null ? Number(stop) / 1e6 : undefined, label: hit ? "Triggered, filling" : "Waiting" };
}
export function StatusPill({ s }: { s: OrderLive["status"] | "filled" | "cancelled" }) {
  const map: Record<string, string> = { waiting: "bg-surface-3 text-dim", triggered: "bg-lime/15 text-lime", stale: "bg-warn/15 text-warn", filled: "bg-up/15 text-up", cancelled: "bg-surface-3 text-faint" };
  const text: Record<string, string> = { waiting: "Waiting", triggered: "Triggered", stale: "Closing", filled: "Filled", cancelled: "Cancelled" };
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${map[s]}`}>{text[s]}</span>;
}
const sizeText = (o: OrderState, pos?: PositionState) => (o.size === 0n ? "Entire position" : `${fmtUsd(Number(o.size) / 1e6)}${pos && pos.size > 0n ? ` · ${Math.round((Number(o.size) / Number(pos.size)) * 100)}%` : ""}`);
const triggerText = (o: OrderState) =>
  o.kind === ORDER_KIND.TRAILING_STOP ? (o.trailBps ? `${(o.trailBps / 100).toFixed(2)}% trail` : `${fmtUsd(Number(o.trailDist) / 1e6)} trail`) : fmtPx(Number(o.trigger) / 1e6);

// ---------- builders ----------
function closeOrdersFor(p: PositionState, orders: OrderState[]) {
  return protectionOf(p, orders).slice(0, 8).map((o) => o.address);
}
export function closeIx(acct: Account, s: PerpsState, m: PerpMarketLive, p: PositionState, size: bigint, slipBps: number) {
  const long = p.side === 0;
  const exit = acceptablePrice(!long, long ? m.price - m.conf : m.price + m.conf, slipBps);
  const full = size === 0n || size >= p.size;
  return perpsClient.close(acct.owner!, p.market, new PublicKey(m.priceAccount), new PublicKey(s.usdcMint), acct.ata!, p.side, full ? 0n : size, px6(exit), full ? closeOrdersFor(p, acct.orders) : []);
}
function openIx(acct: Account, s: PerpsState, m: PerpMarketLive, side: Side, size: bigint, coll: bigint, slipBps: number) {
  const long = side === 0;
  return perpsClient.open(acct.owner!, new PublicKey(m.market), new PublicKey(m.priceAccount), new PublicKey(s.usdcMint), acct.ata!, side, size, coll, px6(acceptablePrice(long, long ? m.price + m.conf : m.price - m.conf, slipBps)));
}

// ---------- position actions: close (market / limit), reverse, close all ----------
export function CloseSheet({ open, onClose, s, m, p, acct, run, slipBps }: { open: boolean; onClose: () => void; s: PerpsState; m: PerpMarketLive; p: PositionState; acct: Account; run: Run; slipBps: number }) {
  const [mode, setMode] = useState<"market" | "limit">("market");
  const [pct, setPct] = useState(100);
  const [limit, setLimit] = useState("");
  const v = positionView(p, m, s);
  const long = p.side === 0;
  useEffect(() => { if (open) { setLimit((long ? m.price + m.conf : m.price - m.conf).toFixed(m.price < 10 ? 4 : 2)); setPct(100); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null;
  const size = pct >= 100 ? p.size : (p.size * BigInt(pct)) / 100n;
  const L = Number(limit) || 0;
  const exitPx = mode === "market" ? (long ? m.price - m.conf : m.price + m.conf) : L;
  const pnl = pnlAt(p.side, v.entry, (v.size * pct) / 100, exitPx);
  const fee = ((v.size * pct) / 100) * ((s.params?.openFeeBps ?? 0) / 10_000);
  const limitBad = mode === "limit" && (!(L > 0) || (long ? L <= (m.price - m.conf) * 0.5 : L >= (m.price + m.conf) * 2));
  const submit = () => run(mode === "market" ? `Close ${m.symbol} ${long ? "long" : "short"}` : "Place limit close", async () => {
    if (mode === "market") {
      const sig = await acct.send([closeIx(acct, s, m, p, size, slipBps)]);
      return { sig, receipt: { title: `${m.symbol} ${long ? "long" : "short"} ${pct >= 100 ? "closed" : "reduced"}`, symbol: m.symbol, tone: "neutral", lines: [["Closed size", fmtUsd((v.size * pct) / 100)], ["Exit (est.)", fmtPx(exitPx)], ["Est. PnL", fmtUsd(pnl - fee)], ["Max slippage", `${(slipBps / 100).toFixed(2)}%`], ...(pct >= 100 && protectionOf(p, acct.orders).length ? [["TP/SL cancelled", String(protectionOf(p, acct.orders).length)] as [string, string]] : [])] } };
    }
    const n = nonceBase();
    const sig = await acct.send([perpsClient.placeOrder(acct.owner!, p.market, new PublicKey(s.usdcMint), acct.ata!, n, ORDER_KIND.LIMIT_CLOSE, p.side, px6(L), pct >= 100 ? 0n : size, 0n)]);
    return { sig, receipt: { title: "Limit close placed", symbol: m.symbol, tone: "neutral", lines: [["Close", pct >= 100 ? "Entire position" : `${pct}% · ${fmtUsd((v.size * pct) / 100)}`], ["Limit price", fmtPx(L)], ["Fills", long ? "at the bid or higher" : "at the ask or lower"], ["Est. PnL at limit", fmtUsd(pnl - fee)]] } };
  });
  return (
    <BottomSheet always open={open} onClose={onClose} title={`Close ${m.underlying}-PERP ${long ? "long" : "short"}`}>
      <div className="space-y-3 pb-1">
        <div className="grid grid-cols-2 rounded-full bg-surface-3 p-1 text-[13px] font-semibold">
          {(["market", "limit"] as const).map((k) => <button key={k} onClick={() => setMode(k)} className={`h-9 rounded-full ${mode === k ? "bg-surface text-ink" : "text-dim"}`}>{k === "market" ? "Market" : "Limit"}</button>)}
        </div>
        {mode === "limit" && <PxField label="Limit price (USD)" value={limit} onChange={setLimit} hint={long ? "sells at or above" : "buys at or below"} invalid={limitBad} />}
        <div>
          <div className="mb-1 flex justify-between text-[11px]"><span className="text-dim">Size</span><span className="num text-ink">{pct}% · {fmtUsd((v.size * pct) / 100)}</span></div>
          <input type="range" min={1} max={100} value={pct} onChange={(e) => setPct(Number(e.target.value))} style={{ ["--fill" as string]: `${pct}%` }} className="w-full" aria-label="Close size" />
          <div className="mt-1 grid grid-cols-4 gap-1">{[25, 50, 75, 100].map((x) => <button key={x} onClick={() => setPct(x)} className={`num h-7 rounded-md border text-[10.5px] ${pct === x ? "border-lime text-lime" : "border-line-2 text-dim hover:text-ink"}`}>{x}%</button>)}</div>
        </div>
        <div className="space-y-1.5 rounded-xl border border-line bg-bg/50 p-3 text-[12px]">
          <Row k="Entry" v={fmtPx(v.entry)} />
          <Row k={mode === "market" ? `Exit (est. ${long ? "bid" : "ask"})` : "Exit at"} v={fmtPx(exitPx)} />
          <Row k="Est. PnL after fee" v={<span style={{ color: pnl - fee >= 0 ? GREEN : RED }}>{fmtUsd(pnl - fee)}</span>} />
          {mode === "market" && <Row k="Max slippage" v={`${(slipBps / 100).toFixed(2)}%`} />}
          {pct >= 100 && protectionOf(p, acct.orders).length > 0 && mode === "market" && <Row k="TP/SL orders" v="Cancelled with the close, rent refunded" />}
          {mode === "limit" && <Row k="Type" v="Reduce only: never opens or flips a position" />}
        </div>
        <button disabled={limitBad} onClick={() => { onClose(); submit(); }} className="h-12 w-full rounded-full bg-ink text-[14px] font-semibold text-bg disabled:bg-surface-2 disabled:text-faint">
          {mode === "market" ? `Close ${pct}% at market` : "Place limit close"}
        </button>
      </div>
    </BottomSheet>
  );
}

export function reverse(acct: Account, s: PerpsState, m: PerpMarketLive, p: PositionState, run: Run, slipBps: number) {
  const long = p.side === 0;
  const v = positionView(p, m, s);
  return run(`Reverse ${m.symbol} ${long ? "long" : "short"}`, async () => {
    if (!v) throw new Error("Position not loaded");
    const size = p.size;
    const fee = (size * BigInt(s.params?.openFeeBps ?? 0)) / 10_000n;
    // the close pays out first in the same transaction; the new side reuses that equity less both fees
    const coll = BigInt(Math.floor(Math.max(0, v.equity) * 1e6)) - 2n * fee - (size / 2000n);
    const bal = BigInt(Math.floor((acct.balance ?? 0) * 1e6));
    if (coll <= 0n || coll * BigInt(m.maxLeverage) < size) throw new Error("Not enough margin left to reverse at this size; close and open instead");
    if (bal < 0n) throw new Error("Wallet not loaded");
    const sig = await acct.send([closeIx(acct, s, m, p, 0n, slipBps), openIx(acct, s, m, long ? 1 : 0, size, coll, slipBps)]);
    return { sig, receipt: { title: `${m.symbol} reversed to ${long ? "short" : "long"}`, symbol: m.symbol, tone: long ? "short" : "long", lines: [["Closed", `${fmtUsd(v.size)} ${long ? "long" : "short"}`], ["Opened", `${fmtUsd(v.size)} ${long ? "short" : "long"}`], ["Margin", fmtUsd(Number(coll) / 1e6)], ["Max slippage", `${(slipBps / 100).toFixed(2)}%`]] } };
  });
}

export function closeAll(acct: Account, s: PerpsState, run: Run, slipBps: number) {
  return run("Close all positions", async () => {
    const bySym = new Map(s.markets.map((m) => [m.market, m]));
    const list = acct.positions.filter((p) => bySym.has(p.market.toBase58()));
    if (!list.length) throw new Error("No open positions");
    let sig = "";
    for (let i = 0; i < list.length; i += 2) {
      const ixs: TransactionInstruction[] = list.slice(i, i + 2).map((p) => closeIx(acct, s, bySym.get(p.market.toBase58())!, p, 0n, slipBps));
      sig = await acct.send(ixs);
    }
    const pnl = list.reduce((a, p) => a + (positionView(p, bySym.get(p.market.toBase58()), s)?.pnl ?? 0), 0);
    return { sig, receipt: { title: "All positions closed", symbol: list[0] ? bySym.get(list[0].market.toBase58())!.symbol : "", tone: "neutral", lines: [["Positions", String(list.length)], ["Est. PnL", fmtUsd(pnl)], ["TP/SL orders", "Cancelled with their positions"]] } };
  });
}

// ---------- protection editor for one position ----------
export function ProtectionPanel({ s, m, p, acct, run, liq }: { s: PerpsState; m: PerpMarketLive; p: PositionState; acct: Account; run: Run; liq: number }) {
  const v = positionView(p, m, s);
  const [tab, setTab] = useState<"tpsl" | "trail">("tpsl");
  const [scope, setScope] = useState<"all" | "part">("all");
  const [pct, setPct] = useState(50);
  const [tp, setTp] = useState(0);
  const [sl, setSl] = useState(0);
  const [reset, setReset] = useState(0);
  const [tmode, setTmode] = useState<"pct" | "usd">("pct");
  const [dist, setDist] = useState("1");
  const [act, setAct] = useState("");
  const [add, setAdd] = useState("");
  const [rem, setRem] = useState("");
  if (!v) return null;
  const long = p.side === 0;
  const usdc = new PublicKey(s.usdcMint);
  const partSize = scope === "all" ? 0n : (p.size * BigInt(pct)) / 100n;
  const partUsd = scope === "all" ? v.size : (v.size * pct) / 100;
  const partMargin = scope === "all" ? v.coll : (v.coll * pct) / 100;
  const tpOk = tp <= 0 || tpValid(p.side, v.entry, tp);
  const slOk = sl <= 0 || slValid(p.side, v.entry, sl, liq);
  const existing = protectionOf(p, acct.orders);
  const place = () => run(scope === "all" ? "Set TP / SL" : `Set TP / SL on ${pct}%`, async () => {
    if (!(tp > 0) && !(sl > 0)) throw new Error("Enter a take profit or a stop loss");
    if (!tpOk || !slOk) throw new Error("Check the trigger prices");
    const n = nonceBase();
    const ixs: TransactionInstruction[] = [];
    if (tp > 0) ixs.push(perpsClient.placeOrder(acct.owner!, p.market, usdc, acct.ata!, n + 1n, ORDER_KIND.TAKE_PROFIT, p.side, px6(tp), partSize, 0n));
    if (sl > 0) ixs.push(perpsClient.placeOrder(acct.owner!, p.market, usdc, acct.ata!, n + 2n, ORDER_KIND.STOP_LOSS, p.side, px6(sl), partSize, 0n));
    const sig = await acct.send(ixs);
    setReset((r) => r + 1);
    return { sig, receipt: { title: "TP / SL placed", symbol: m.symbol, tone: "neutral", lines: [["Size", scope === "all" ? "Entire position" : `${pct}% · ${fmtUsd(partUsd)}`], ["Take profit", tp > 0 ? `${fmtPx(tp)} · est. ${fmtUsd(pnlAt(p.side, v.entry, partUsd, tp))}` : "Not set"], ["Stop loss", sl > 0 ? `${fmtPx(sl)} · est. ${fmtUsd(pnlAt(p.side, v.entry, partUsd, sl))}` : "Not set"], ["One cancels the other", "Yes, when the position closes"]] } };
  });
  const D = Number(dist) || 0, A = Number(act) || 0;
  const trailBad = !(D > 0) || (tmode === "pct" && D > 50) || (A > 0 && (long ? A <= m.price * 0.5 : A >= m.price * 2));
  const stopNow = tmode === "pct" ? (long ? m.price * (1 - D / 100) : m.price * (1 + D / 100)) : long ? m.price - D : m.price + D;
  const placeTrail = () => run("Set trailing stop", async () => {
    if (trailBad) throw new Error("Check the trailing distance");
    const n = nonceBase();
    const trail = tmode === "pct" ? { dist: 0n, bps: Math.round(D * 100), price: new PublicKey(m.priceAccount) } : { dist: px6(D), bps: 0, price: new PublicKey(m.priceAccount) };
    const sig = await acct.send([perpsClient.placeOrder(acct.owner!, p.market, usdc, acct.ata!, n + 3n, ORDER_KIND.TRAILING_STOP, p.side, A > 0 ? px6(A) : 0n, partSize, 0n, trail)]);
    return { sig, receipt: { title: "Trailing stop placed", symbol: m.symbol, tone: "neutral", lines: [["Distance", tmode === "pct" ? `${D}% behind the best price` : `${fmtUsd(D)} behind the best price`], ["Activation", A > 0 ? fmtPx(A) : "Now"], ["Stop now", A > 0 ? "Starts at activation" : fmtPx(stopNow)], ["Size", scope === "all" ? "Entire position" : `${pct}%`]] } };
  });
  const margin = (kind: "add" | "remove") => run(kind === "add" ? "Add margin" : "Remove margin", async () => {
    const a = px6(Number(kind === "add" ? add : rem));
    if (a <= 0n) throw new Error("Enter an amount");
    const sig = await acct.send([kind === "add" ? perpsClient.addCollateral(acct.owner!, p.market, usdc, acct.ata!, p.side, a) : perpsClient.removeCollateral(acct.owner!, p.market, new PublicKey(m.priceAccount), usdc, acct.ata!, p.side, a)]);
    return { sig, receipt: { title: kind === "add" ? "Margin added" : "Margin removed", symbol: m.symbol, tone: "neutral", lines: [[kind === "add" ? "Added" : "Removed", fmtUsd(Number(a) / 1e6)]] } };
  });
  return (
    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
      <div className="mt-2 space-y-2 border-t border-line pt-2">
        {existing.length > 0 && <ProtectionList orders={existing} s={s} m={m} p={p} acct={acct} run={run} />}
        <div className="flex items-center gap-4 border-b border-line text-[12px] font-semibold">
          {([["tpsl", "TP / SL"], ["trail", "Trailing stop"]] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`relative pb-1.5 ${tab === k ? "text-ink" : "text-dim hover:text-ink"}`}>{l}{tab === k && <motion.span layoutId={`pp-${p.address.toBase58()}`} className="absolute inset-x-0 -bottom-px h-[2px] rounded bg-lime" />}</button>)}
          <span className="ml-auto flex rounded-md border border-line-2 p-0.5 text-[10.5px]">
            <button onClick={() => setScope("all")} className={`rounded px-2 py-0.5 ${scope === "all" ? "bg-surface-3 text-ink" : "text-dim"}`}>Entire</button>
            <button onClick={() => setScope("part")} className={`rounded px-2 py-0.5 ${scope === "part" ? "bg-surface-3 text-ink" : "text-dim"}`}>Partial</button>
          </span>
        </div>
        {scope === "part" && (
          <div>
            <div className="mb-1 flex justify-between text-[11px]"><span className="text-dim">Order size</span><span className="num text-ink">{pct}% · {fmtUsd(partUsd)}</span></div>
            <input type="range" min={1} max={100} value={pct} onChange={(e) => setPct(Number(e.target.value))} style={{ ["--fill" as string]: `${pct}%` }} className="w-full" aria-label="Order size" />
            <div className="mt-1 grid grid-cols-4 gap-1">{[25, 50, 75, 100].map((x) => <button key={x} onClick={() => setPct(x)} className={`num h-7 rounded-md border text-[10.5px] ${pct === x ? "border-lime text-lime" : "border-line-2 text-dim hover:text-ink"}`}>{x}%</button>)}</div>
          </div>
        )}
        {tab === "tpsl" ? (
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <TpSlField kind="tp" side={p.side} entry={v.entry} size={partUsd} margin={partMargin} liq={liq} onPrice={setTp} reset={reset} />
            <TpSlField kind="sl" side={p.side} entry={v.entry} size={partUsd} margin={partMargin} liq={liq} onPrice={setSl} reset={reset} />
            <button disabled={!tpOk || !slOk || (!(tp > 0) && !(sl > 0))} onClick={place} className="h-11 rounded-lg bg-lime px-4 text-xs font-bold text-bg disabled:bg-surface-2 disabled:text-faint">Set</button>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <PxField label={tmode === "pct" ? "Trail distance (%)" : "Trail distance (USD)"} value={dist} onChange={setDist} invalid={!(D > 0)}
              right={<select aria-label="Trail by" value={tmode} onChange={(e) => setTmode(e.target.value as "pct" | "usd")} className="rounded-md border border-line-2 bg-surface-3 px-1 py-0.5 text-[10px] font-semibold text-ink outline-none"><option value="pct">%</option><option value="usd">USD</option></select>}
              foot={D > 0 ? <span className="text-dim">Stop now <span className="text-ink">{fmtPx(stopNow)}</span> · est. PnL <span style={{ color: pnlAt(p.side, v.entry, partUsd, stopNow) >= 0 ? GREEN : RED }}>{fmtUsd(pnlAt(p.side, v.entry, partUsd, stopNow))}</span></span> : undefined} />
            <PxField label="Activation price (optional)" value={act} onChange={setAct} hint={long ? "starts above" : "starts below"} foot={<span className="text-faint">{A > 0 ? `Trails once ${long ? "at or above" : "at or below"} ${fmtPx(A)}` : "Trails from the current price"}</span>} />
            <button disabled={trailBad} onClick={placeTrail} className="h-11 rounded-lg bg-lime px-4 text-xs font-bold text-bg disabled:bg-surface-2 disabled:text-faint">Set</button>
            <p className="text-[10px] leading-snug text-faint sm:col-span-3">The best price since you set it is stored in the order on chain. The keeper raises it from verified Pyth prints (never lowers it) and the program checks the stop against it when it fills. A spike between keeper passes may not be captured.</p>
          </div>
        )}
        <div className="grid grid-cols-[1fr_auto_1fr_auto] gap-2">
          <PxField label="Add margin (USDC)" value={add} onChange={setAdd} />
          <button onClick={() => margin("add")} className="h-11 rounded-lg border border-line-2 px-3 text-xs font-bold text-ink hover:border-lime/50">Add</button>
          <PxField label="Remove margin (USDC)" value={rem} onChange={setRem} />
          <button onClick={() => margin("remove")} className="h-11 rounded-lg border border-line-2 px-3 text-xs font-bold text-ink hover:border-lime/50">Remove</button>
        </div>
      </div>
    </motion.div>
  );
}

/** the position's TP / SL / trailing / limit close orders as chips with edit and cancel */
export function ProtectionList({ orders, s, m, p, acct, run }: { orders: OrderState[]; s: PerpsState; m: PerpMarketLive; p: PositionState; acct: Account; run: Run }) {
  const [edit, setEdit] = useState<OrderState | null>(null);
  return (
    <div className="flex flex-wrap gap-1.5">
      {orders.map((o) => {
        const live = orderLive(o, m, p);
        const tone = o.kind === ORDER_KIND.TAKE_PROFIT || o.kind === ORDER_KIND.LIMIT_CLOSE ? "text-up" : "text-down";
        return (
          <span key={o.address.toBase58()} className="num flex items-center gap-1.5 rounded-lg border border-line bg-bg/50 py-1 pl-2 pr-1 text-[10.5px]">
            <span className={`font-bold ${tone}`}>{ORDER_KIND_NAME[o.kind]}</span>
            <span className="text-ink">{live.stop ? fmtPx(live.stop) : triggerText(o)}</span>
            <span className="text-faint">{sizeText(o, p)}</span>
            {live.status !== "waiting" && <StatusPill s={live.status} />}
            <button onClick={() => setEdit(o)} className="rounded px-1.5 py-0.5 text-dim hover:bg-surface-3 hover:text-ink" aria-label="Edit order">Edit</button>
            <button onClick={() => cancelOrder(acct, s, m, o, run)} className="rounded px-1.5 py-0.5 text-dim hover:bg-down/15 hover:text-down" aria-label="Cancel order">✕</button>
          </span>
        );
      })}
      {edit && <EditOrderSheet o={edit} s={s} m={m} p={p} acct={acct} run={run} onClose={() => setEdit(null)} />}
    </div>
  );
}

export function cancelOrder(acct: Account, s: PerpsState, m: PerpMarketLive, o: OrderState, run: Run) {
  return run(`Cancel ${ORDER_KIND_NAME[o.kind].toLowerCase()}`, async () => {
    const sig = await acct.send([perpsClient.cancelOrder(acct.owner!, o.address, new PublicKey(s.usdcMint), acct.ata!)]);
    return { sig, receipt: { title: `${ORDER_KIND_NAME[o.kind]} cancelled`, symbol: m.symbol, tone: "neutral", lines: [["Refunded", o.kind === ORDER_KIND.LIMIT ? fmtUsd(Number(o.collateral + o.fee) / 1e6) : "Order rent"]] } };
  });
}

/** edit a trigger and size (limit opens: trigger only; trailing stops: distance and activation) */
export function EditOrderSheet({ o, s, m, p, acct, run, onClose }: { o: OrderState; s: PerpsState; m: PerpMarketLive; p?: PositionState; acct: Account; run: Run; onClose: () => void }) {
  const trailing = o.kind === ORDER_KIND.TRAILING_STOP;
  const limitOpen = o.kind === ORDER_KIND.LIMIT;
  const [trigger, setTrigger] = useState(o.trigger > 0n ? (Number(o.trigger) / 1e6).toString() : "");
  const [pct, setPct] = useState(o.size === 0n || !p || p.size === 0n ? 100 : Math.max(1, Math.min(100, Math.round((Number(o.size) / Number(p.size)) * 100))));
  const [tmode, setTmode] = useState<"pct" | "usd">(o.trailBps ? "pct" : "usd");
  const [dist, setDist] = useState(o.trailBps ? (o.trailBps / 100).toString() : (Number(o.trailDist) / 1e6).toString());
  const v = p ? positionView(p, m, s) : null;
  const T = Number(trigger) || 0;
  const size = limitOpen ? o.size : pct >= 100 || !p ? 0n : (p.size * BigInt(pct)) / 100n;
  const sizeUsd = limitOpen ? Number(o.size) / 1e6 : (v ? (v.size * pct) / 100 : 0);
  const bad = trailing ? !(Number(dist) > 0) : !(T > 0) || (v && o.kind === ORDER_KIND.TAKE_PROFIT && !tpValid(o.side, v.entry, T)) || (v && o.kind === ORDER_KIND.STOP_LOSS && !slValid(o.side, v.entry, T, v.liq));
  const save = () => run(`Edit ${ORDER_KIND_NAME[o.kind].toLowerCase()}`, async () => {
    const trail = trailing ? (tmode === "pct" ? { dist: 0n, bps: Math.round(Number(dist) * 100), market: o.market, price: new PublicKey(m.priceAccount) } : { dist: px6(Number(dist)), bps: 0, market: o.market, price: new PublicKey(m.priceAccount) }) : undefined;
    const sig = await acct.send([perpsClient.editOrder(acct.owner!, o.address, trailing ? (T > 0 ? px6(T) : 0n) : px6(T), size, trail)]);
    return { sig, receipt: { title: `${ORDER_KIND_NAME[o.kind]} updated`, symbol: m.symbol, tone: "neutral", lines: [[trailing ? "Distance" : "Trigger", trailing ? (tmode === "pct" ? `${dist}%` : fmtUsd(Number(dist))) : fmtPx(T)], ["Size", limitOpen ? fmtUsd(sizeUsd) : pct >= 100 ? "Entire position" : `${pct}% · ${fmtUsd(sizeUsd)}`], ...(v && !trailing && !limitOpen ? [["Est. PnL", fmtUsd(pnlAt(o.side, v.entry, sizeUsd, T))] as [string, string]] : [])] } };
  });
  return (
    <BottomSheet always open onClose={onClose} title={`Edit ${ORDER_KIND_NAME[o.kind].toLowerCase()}`}>
      <div className="space-y-3 pb-1">
        <div className="flex items-center gap-2"><Logo symbol={m.symbol} size={22} /><span className="num text-sm font-bold text-ink">{m.underlying}-PERP</span><span className={`text-[12px] font-semibold ${o.side === 0 ? "text-up" : "text-down"}`}>{o.side === 0 ? "Long" : "Short"}</span><span className="num ml-auto text-sm text-ink">{fmtPx(m.price)}</span></div>
        {trailing ? (
          <>
            <PxField label={tmode === "pct" ? "Trail distance (%)" : "Trail distance (USD)"} value={dist} onChange={setDist}
              right={<select aria-label="Trail by" value={tmode} onChange={(e) => setTmode(e.target.value as "pct" | "usd")} className="rounded-md border border-line-2 bg-surface-3 px-1 py-0.5 text-[10px] font-semibold text-ink outline-none"><option value="pct">%</option><option value="usd">USD</option></select>} />
            <PxField label="Activation price (optional)" value={trigger} onChange={setTrigger} foot={<span className="text-faint">Changing distance or activation restarts the best price from now</span>} />
          </>
        ) : (
          <PxField label={limitOpen ? "Limit price (USD)" : "Trigger price (USD)"} value={trigger} onChange={setTrigger} invalid={!!bad}
            foot={v && !limitOpen && T > 0 ? <span className="text-dim">Est. PnL <span style={{ color: pnlAt(o.side, v.entry, sizeUsd, T) >= 0 ? GREEN : RED }}>{fmtUsd(pnlAt(o.side, v.entry, sizeUsd, T))}</span> ({signed(roiAt(o.side, v.entry, sizeUsd, (v.coll * pct) / 100, T), 1)}%)</span> : undefined} />
        )}
        {!limitOpen && p && (
          <div>
            <div className="mb-1 flex justify-between text-[11px]"><span className="text-dim">Size</span><span className="num text-ink">{pct >= 100 ? "Entire position" : `${pct}% · ${fmtUsd(sizeUsd)}`}</span></div>
            <input type="range" min={1} max={100} value={pct} onChange={(e) => setPct(Number(e.target.value))} style={{ ["--fill" as string]: `${pct}%` }} className="w-full" aria-label="Order size" />
          </div>
        )}
        {limitOpen && <p className="text-[11px] text-dim">A limit open keeps its size and escrow; only the price can change.</p>}
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => { onClose(); cancelOrder(acct, s, m, o, run); }} className="h-12 rounded-full bg-surface-2 text-[14px] font-semibold text-down">Cancel order</button>
          <button disabled={!!bad} onClick={() => { onClose(); save(); }} className="h-12 rounded-full bg-lime text-[14px] font-semibold text-bg disabled:bg-surface-2 disabled:text-faint">Save</button>
        </div>
      </div>
    </BottomSheet>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3"><span className="text-dim">{k}</span><span className="num text-right text-ink">{v}</span></div>;
}

// ---------- open orders tab ----------
export function OpenOrders({ s, acct, run }: { s: PerpsState; acct: Account; run: Run }) {
  const [edit, setEdit] = useState<OrderState | null>(null);
  const bySym = new Map(s.markets.map((m) => [m.market, m]));
  if (!acct.orders.length) return <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-line text-xs text-dim">No open orders.</div>;
  const posOf = (o: OrderState) => acct.positions.find((p) => p.side === o.side && p.market.equals(o.market));
  const editM = edit ? bySym.get(edit.market.toBase58()) : undefined;
  return (
    <div className="space-y-1.5">
      {acct.orders.length > 1 && (
        <div className="flex justify-end">
          <button onClick={() => run("Cancel all orders", async () => {
            let sig = "";
            const list = acct.orders.slice();
            for (let i = 0; i < list.length; i += 6) sig = await acct.send(list.slice(i, i + 6).map((o) => perpsClient.cancelOrder(acct.owner!, o.address, new PublicKey(s.usdcMint), acct.ata!)));
            return { sig, receipt: { title: "All orders cancelled", symbol: bySym.get(list[0].market.toBase58())?.symbol ?? "", tone: "neutral", lines: [["Orders", String(list.length)], ["Refunded", "Escrow and order rent"]] } };
          })} className="h-7 rounded-lg border border-line-2 px-2.5 text-[11px] font-semibold text-dim hover:border-down/60 hover:text-down">Cancel all</button>
        </div>
      )}
      {acct.orders.map((o) => {
        const m = bySym.get(o.market.toBase58());
        if (!m) return null;
        const pos = posOf(o);
        const long = o.side === 0;
        const live = orderLive(o, m, pos);
        const ref = live.stop ?? Number(o.trigger) / 1e6;
        const dist = ref > 0 ? (ref / m.price - 1) * 100 : 0;
        return (
          <div key={o.address.toBase58()} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line bg-bg/40 p-2.5 text-xs">
            <span className="flex items-center gap-2"><Logo symbol={m.symbol} size={20} /><span className="num font-bold text-ink">{m.symbol}</span></span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${long ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>{ORDER_KIND_NAME[o.kind]} · {long ? "long" : "short"}</span>
            <StatusPill s={live.status} />
            <span className="num text-dim">{o.kind === ORDER_KIND.TRAILING_STOP ? "Stop" : "Trigger"} <span className="text-ink">{live.stop ? fmtPx(live.stop) : o.kind === ORDER_KIND.TRAILING_STOP ? live.label : fmtPx(Number(o.trigger) / 1e6)}</span>{ref > 0 && <span className="text-faint"> ({signed(dist, 2)}%)</span>}</span>
            {o.kind === ORDER_KIND.TRAILING_STOP && <span className="num text-dim">Trail <span className="text-ink">{triggerText(o)}</span>{o.hwm > 0n && <span className="text-faint"> · best {fmtPx(Number(o.hwm) / 1e6)}</span>}</span>}
            <span className="num text-dim">Size <span className="text-ink">{o.kind === ORDER_KIND.LIMIT ? fmtUsd(Number(o.size) / 1e6) : sizeText(o, pos)}</span></span>
            {o.kind === ORDER_KIND.LIMIT && <span className="num text-dim">Escrow <span className="text-ink">{fmtUsd(Number(o.collateral + o.fee) / 1e6)}</span></span>}
            {o.kind === ORDER_KIND.LIMIT_CLOSE && <span className="text-[10px] text-faint">Reduce only</span>}
            <span className="ml-auto flex gap-1.5">
              <button onClick={() => setEdit(o)} className="h-8 rounded-lg border border-line-2 px-3 text-[11px] font-semibold text-ink hover:border-lime/50">Edit</button>
              <button onClick={() => cancelOrder(acct, s, m, o, run)} className="h-8 rounded-lg border border-line-2 px-3 text-[11px] font-semibold text-ink hover:border-down/60 hover:text-down">Cancel</button>
            </span>
          </div>
        );
      })}
      {edit && editM && <EditOrderSheet o={edit} s={s} m={editM} p={posOf(edit)} acct={acct} run={run} onClose={() => setEdit(null)} />}
    </div>
  );
}

// ---------- order history: fills, cancels and stale removals with their state ----------
type HistRow = { key: string; ts: number; sig: string; symbol: string; title: string; side?: "long" | "short"; state: "filled" | "cancelled"; detail: string };
export function OrderHistory({ trades, events, owner }: { trades: PerpTrade[]; events: PerpOrderEvent[]; owner?: string }) {
  if (!owner) return <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-line text-xs text-dim">Your trading wallet is loading.</div>;
  const rows: HistRow[] = [
    ...trades.filter((t) => t.wallet === owner && t.kind !== "open" && t.kind !== "close").map((t) => ({
      key: `${t.sig}:${t.kind}:${t.nonce ?? ""}`, ts: t.ts, sig: t.sig, symbol: t.symbol, side: t.side, state: "filled" as const,
      title: t.kind === "liquidation" ? "Liquidation" : `${t.kind[0].toUpperCase()}${t.kind.slice(1)}`, detail: `${fmtUsd(t.size)} @ ${fmtPx(t.price)}${t.signer && t.signer !== owner ? " · by keeper" : ""}`,
    })),
    ...events.filter((e) => e.owner === owner && e.kind !== "placed" && e.kind !== "edited").map((e) => ({
      key: `${e.sig}:${e.kind}:${e.nonce ?? ""}`, ts: e.ts, sig: e.sig, symbol: e.symbol, state: "cancelled" as const,
      title: e.kind === "cancelled" ? "Order cancelled" : e.kind === "cancelled with position" ? `TP/SL cancelled${e.count && e.count > 1 ? ` (${e.count})` : ""}` : "Stale order removed",
      detail: e.kind === "cancelled" ? "By you, escrow and rent refunded" : e.kind === "cancelled with position" ? "Position closed, rent refunded" : "Position had closed, rent refunded",
    })),
  ].sort((a, b) => b.ts - a.ts);
  if (!rows.length) return <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-line text-xs text-dim">No filled or cancelled orders yet.</div>;
  return (
    <div className="space-y-1">
      {rows.slice(0, 80).map((r) => (
        <a key={r.key} href={perpsTx(r.sig)} target="_blank" rel="noreferrer" className="num grid grid-cols-[1fr_auto] items-center gap-x-2 rounded-lg px-2 py-1.5 text-[11px] hover:bg-surface-2 sm:grid-cols-[1.2fr_auto_1.4fr_auto]">
          <span className="text-ink">{r.symbol} · {r.title}{r.side && <span style={{ color: r.side === "long" ? GREEN : RED }}> · {r.side}</span>}</span>
          <StatusPill s={r.state} />
          <span className="text-dim sm:text-right">{r.detail}</span>
          <span className="w-10 text-right text-faint">{timeAgo(r.ts)}</span>
        </a>
      ))}
    </div>
  );
}

// ---------- toasts for fills and cancellations the keeper sends ----------
type Toast = { id: string; title: string; line: string; tone: "good" | "warn" | "neutral"; sig?: string };
export function useOrderToasts(s: PerpsState | null | undefined, owner?: string) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const list = useMemo(() => {
    if (!s || !owner) return [] as Toast[];
    const fills = s.trades.filter((t) => t.wallet === owner && t.signer && t.signer !== owner).map((t) => ({
      id: `${t.sig}:${t.kind}:${t.nonce ?? ""}`, sig: t.sig, tone: t.kind === "liquidation" || t.kind === "stop loss" ? ("warn" as const) : ("good" as const),
      title: `${t.symbol} ${t.kind === "liquidation" ? "position liquidated" : `${t.kind} filled`}`, line: `${fmtUsd(t.size)} at ${fmtPx(t.price)}`,
    }));
    const ev = (s.orderEvents ?? []).filter((e) => e.owner === owner && (e.kind === "cancelled with position" || e.kind === "stale removed")).map((e) => ({
      id: `${e.sig}:${e.kind}`, sig: e.sig, tone: "neutral" as const, title: e.kind === "cancelled with position" ? `${e.symbol} TP/SL cancelled` : `${e.symbol} stale order removed`, line: "The position closed, so its other orders were cancelled and the rent refunded.",
    }));
    return [...fills, ...ev];
  }, [s, owner]);
  useEffect(() => {
    if (!owner || !s) return;
    if (seen.current === null) { seen.current = new Set(list.map((t) => t.id)); return; }
    const fresh = list.filter((t) => !seen.current!.has(t.id));
    if (!fresh.length) return;
    fresh.forEach((t) => seen.current!.add(t.id));
    setToasts((x) => [...fresh, ...x].slice(0, 4));
    const ids = fresh.map((t) => t.id);
    setTimeout(() => setToasts((x) => x.filter((t) => !ids.includes(t.id))), 8000);
  }, [list, owner, s]);
  return { toasts, dismiss: (id: string) => setToasts((x) => x.filter((t) => t.id !== id)) };
}
export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: string) => void }) {
  return (
    <Portal>
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[95] mx-auto flex max-w-[420px] flex-col gap-2 px-3" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div key={t.id} initial={{ y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -16, opacity: 0 }} className="pointer-events-auto flex items-start gap-2.5 rounded-2xl border border-line-2 bg-surface p-3 shadow-lg">
              <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${t.tone === "good" ? "bg-up" : t.tone === "warn" ? "bg-warn" : "bg-lime"}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-ink">{t.title}</span>
                <span className="block text-[11.5px] leading-snug text-dim">{t.line}</span>
                {t.sig && <a href={perpsTx(t.sig)} target="_blank" rel="noreferrer" className="mt-0.5 inline-block text-[11px] font-semibold text-lime">View transaction</a>}
              </span>
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-faint hover:text-ink">✕</button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Portal>
  );
}
