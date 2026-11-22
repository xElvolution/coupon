"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import { perpsClient, PERPS, perpsAddr, perpsTx } from "@/lib/perps/config";
import { ORDER_KIND, TOKEN_2022, accrued, entryPrice, errorText, funding, liqPrice, pnl, type OrderState, type PositionState, type Side } from "@/lib/perps/sdk";
import type { PerpMarketLive, PerpsState, PerpTrade } from "@/lib/perps/server";
import { usePerpsAccount, usePerpsState } from "./usePerps";
import { CandleChart, withMas, type PerpCandle } from "./CandleChart";
import { BottomSheet, GREEN, Logo, RED, TxSheet, fmtCompact, fmtPx, fmtUsd, signed, timeAgo, type TxView } from "./parts";
import { short } from "@/lib/format";

const TFS = ["15m", "1h", "4h", "1D"] as const;
type Tf = (typeof TFS)[number];
const LEV_MARKS = [1, 2, 5, 10, 15, 20];
const SLIPPAGE = 0.005;

type Account = ReturnType<typeof usePerpsAccount>;

function useCandles(symbol: string, tf: Tf) {
  const [rows, setRows] = useState<PerpCandle[] | null>(null);
  const [source, setSource] = useState("");
  useEffect(() => {
    let dead = false;
    setRows(null);
    const load = () =>
      fetch(`/api/perps/candles?symbol=${symbol}&tf=${tf}`).then((r) => r.json()).then((j) => {
        if (dead || !j.candles) return;
        const label = (ts: number) => {
          const d = new Date(ts * 1000);
          return tf === "1D" ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
        };
        setRows(withMas(j.candles, label));
        setSource(`xStock spot · ${j.source}`);
      }).catch(() => {});
    load();
    const id = setInterval(load, 60_000);
    return () => { dead = true; clearInterval(id); };
  }, [symbol, tf]);
  return { rows, source };
}

/** live numbers for one position at the current oracle price */
function positionView(p: PositionState, m: PerpMarketLive | undefined, s: PerpsState) {
  if (!m || !s.params) return null;
  const px = BigInt(Math.round(m.price * 1e6));
  const idx = accrued({ idxLong: BigInt(m.idxLong), idxShort: BigInt(m.idxShort), longSize: BigInt(Math.round(m.longOi * 1e6)), shortSize: BigInt(Math.round(m.shortOi * 1e6)), lastFundingTs: m.lastFundingTs } as never, Math.floor(Date.now() / 1000), s.params.fundBpsHour);
  const f = funding(p, idx);
  const u = pnl(p, px);
  const size = Number(p.size) / 1e6, coll = Number(p.collateral) / 1e6;
  const eq = coll + Number(u) / 1e6 + Number(f) / 1e6;
  return {
    size, coll, units: Number(p.units) / 1e6, entry: entryPrice(p), mark: m.price,
    pnl: Number(u) / 1e6, funding: Number(f) / 1e6, equity: eq, lev: eq > 0 ? size / eq : Infinity,
    liq: liqPrice(p, f, s.params.maintBps), roe: coll > 0 ? (Number(u) / 1e6 + Number(f) / 1e6) / coll : 0,
  };
}

export default function PerpsTerminal() {
  const { data: s, error } = usePerpsState(2500);
  const acct = usePerpsAccount(s?.usdcMint);
  const [symbol, setSymbol] = useState("NVDAx");
  const [tf, setTf] = useState<Tf>("1h");
  const [picker, setPicker] = useState(false);
  const [sheet, setSheet] = useState<null | Side>(null);
  const [tab, setTab] = useState<"positions" | "orders" | "fills" | "pool" | "info">("positions");
  const [tx, setTx] = useState<TxView>({ state: "idle" });
  const m = s?.markets.find((x) => x.symbol === symbol) ?? s?.markets[0];
  const { rows, source } = useCandles(m?.symbol ?? symbol, tf);

  const run = async (label: string, fn: () => Promise<{ sig: string; receipt: Omit<import("./parts").Receipt, "sig"> }>) => {
    setTx({ state: "pending", label });
    try {
      const { sig, receipt } = await fn();
      setTx({ state: "ok", receipt: { ...receipt, sig } });
    } catch (e) {
      setTx({ state: "err", label, error: errorText(e) });
    }
  };

  if (!s) return <Skeleton />;
  if (!s.live || !m) return <NotLive s={s} error={error} />;

  const mine = acct.positions;
  const myOrders = acct.orders;
  const ageS = Math.max(0, Math.floor(Date.now() / 1000 - m.publishTime));

  return (
    <div className="space-y-3 pb-24 lg:pb-0">
      {/* market header */}
      <div className="rounded-2xl border border-line bg-surface/60 p-2.5 sm:p-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
          <button onClick={() => setPicker(true)} className="group flex items-center gap-2.5 rounded-xl border border-line-2 bg-bg/60 px-2.5 py-1.5 hover:border-lime/40">
            <Logo symbol={m.symbol} size={30} />
            <div className="text-left">
              <div className="flex items-center gap-1.5">
                <span className="num text-[15px] font-extrabold tracking-tight text-ink">{m.symbol}-PERP</span>
                <span className="rounded bg-lime/15 px-1.5 py-0.5 text-[10px] font-bold text-lime">{m.maxLeverage}x</span>
                <span className="text-[11px] text-dim group-hover:text-lime">▾</span>
              </div>
              <div className="text-[10px] text-dim">{m.name} · USDC margined</div>
            </div>
          </button>
          <div className="min-w-[120px]">
            <motion.div key={m.price.toFixed(2)} initial={{ opacity: 0.4 }} animate={{ opacity: 1 }} className={`num text-2xl font-bold leading-none ${(m.change24h ?? 0) >= 0 ? "text-[#16C784]" : "text-[#EA3943]"}`}>{fmtPx(m.price)}</motion.div>
            <div className="num mt-1 text-[11px] text-dim">{m.change24h == null ? "24h ·" : `${signed(m.change24h)}% 24h`}</div>
          </div>
          <div className="no-scrollbar flex flex-1 gap-5 overflow-x-auto text-[11px]">
            <Stat k="Oracle" v={<span className="inline-flex items-center gap-1"><span className={`h-1.5 w-1.5 rounded-full ${ageS <= (s.params?.maxAge ?? 60) ? "bg-[#16C784] live-dot" : "bg-[#EA3943]"}`} />{ageS}s · ±{fmtPx(m.conf)}</span>} />
            <Stat k="Open interest" v={<><span className="text-[#16C784]">{fmtCompact(m.longOi)}</span><span className="text-faint"> / </span><span className="text-[#EA3943]">{fmtCompact(m.shortOi)}</span></>} />
            <Stat k="Funding 1h · long" v={<span className={m.fundingLongHour >= 0 ? "text-[#16C784]" : "text-[#EA3943]"}>{signed(m.fundingLongHour * 100, 4)}%</span>} />
            <Stat k="Dividends" v={<span className="text-lime">×{m.multiplier.toFixed(6)} · {m.dividends} booked</span>} />
            <Stat k="24h volume" v={fmtCompact(m.volume24h)} />
            <Stat k="Network" v={<span className="text-share">{PERPS.cluster === "devnet" ? "Solana devnet" : "Local validator"}</span>} />
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-3">
          {/* chart */}
          <div className="overflow-hidden rounded-2xl border border-line bg-surface/60">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <div className="flex gap-1">
                {TFS.map((t) => (
                  <button key={t} onClick={() => setTf(t)} className={`num h-7 rounded-md px-2.5 text-[11px] font-semibold ${tf === t ? "bg-surface-2 text-ink" : "text-dim hover:text-ink"}`}>{t}</button>
                ))}
              </div>
              <span className="text-[10px] text-faint">Mark = Pyth {m.symbol.toUpperCase()}/USD</span>
            </div>
            {rows && rows.length > 1 ? <CandleChart candles={rows} symbol={m.symbol} source={source} /> : <div className="flex h-[300px] items-center justify-center text-xs text-dim">{rows ? "No candles for this window" : "Loading candles…"}</div>}
          </div>

          {/* account tabs */}
          <div className="rounded-2xl border border-line bg-surface/60">
            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-line px-2 pt-2">
              {([["positions", `Positions${mine.length ? ` (${mine.length})` : ""}`], ["orders", `Orders${myOrders.length ? ` (${myOrders.length})` : ""}`], ["fills", "Fills"], ["pool", "Liquidity pool"], ["info", "Contract"]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setTab(k)} className={`relative whitespace-nowrap px-3 pb-2 pt-1 text-xs font-semibold ${tab === k ? "text-ink" : "text-dim hover:text-ink"}`}>
                  {l}
                  {tab === k && <motion.span layoutId="perp-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded bg-lime" />}
                </button>
              ))}
            </div>
            <div className="p-2 sm:p-3">
              {tab === "positions" && <Positions s={s} acct={acct} run={run} />}
              {tab === "orders" && <Orders s={s} acct={acct} run={run} />}
              {tab === "fills" && <Fills trades={s.trades} owner={acct.owner?.toBase58()} />}
              {tab === "pool" && <Pool s={s} acct={acct} run={run} />}
              {tab === "info" && <Contract s={s} m={m} />}
            </div>
          </div>
        </div>

        {/* desktop ticket + tape */}
        <div className="hidden space-y-3 lg:block">
          <div className="rounded-2xl border border-line bg-surface/60 p-3">
            <Ticket s={s} m={m} acct={acct} run={run} />
          </div>
          <Tape trades={s.trades.filter((t) => t.symbol === m.symbol)} />
        </div>
      </div>

      {/* mobile: dock + bottom sheet ticket */}
      <div className="fixed inset-x-3 bottom-[calc(max(12px,env(safe-area-inset-bottom))+70px)] z-30 grid grid-cols-2 gap-2 rounded-2xl border border-line-2 bg-surface/95 p-2 shadow-[0_-12px_40px_-12px_rgba(0,0,0,.8)] backdrop-blur-md lg:hidden">
        <button onClick={() => setSheet(0)} className="h-11 rounded-xl bg-[#16C784] text-sm font-bold text-[#0A0B0D]">Long</button>
        <button onClick={() => setSheet(1)} className="h-11 rounded-xl bg-[#EA3943] text-sm font-bold text-white">Short</button>
      </div>
      <BottomSheet open={sheet !== null} onClose={() => setSheet(null)}>
        <div className="mb-3 flex items-center gap-2"><Logo symbol={m.symbol} size={22} /><span className="num text-sm font-bold text-ink">{m.symbol}-PERP</span><span className="num ml-auto text-sm text-ink">{fmtPx(m.price)}</span></div>
        <Ticket s={s} m={m} acct={acct} run={async (l, f) => { await run(l, f); setSheet(null); }} initialSide={sheet ?? 0} />
      </BottomSheet>

      <MarketPicker open={picker} onClose={() => setPicker(false)} markets={s.markets} onPick={(x) => { setSymbol(x); setPicker(false); }} active={m.symbol} />
      <TxSheet tx={tx} onClose={() => setTx({ state: "idle" })} />
    </div>
  );
}

function Stat({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="shrink-0">
      <div className="text-[10px] text-faint">{k}</div>
      <div className="num mt-0.5 font-semibold text-ink">{v}</div>
    </div>
  );
}

type Run = (label: string, fn: () => Promise<{ sig: string; receipt: Omit<import("./parts").Receipt, "sig"> }>) => Promise<void>;

function Ticket({ s, m, acct, run, initialSide = 0 }: { s: PerpsState; m: PerpMarketLive; acct: Account; run: Run; initialSide?: Side }) {
  const [side, setSide] = useState<Side>(initialSide);
  const [kind, setKind] = useState<"market" | "limit">("market");
  const [margin, setMargin] = useState("100");
  const [lev, setLev] = useState(10);
  const [limit, setLimit] = useState("");
  const [tpsl, setTpsl] = useState(false);
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  useEffect(() => setSide(initialSide), [initialSide]);
  useEffect(() => setLimit(m.price.toFixed(2)), [m.symbol]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = s.params!;
  const long = side === 0;
  const fill = kind === "limit" ? Number(limit) || 0 : long ? m.price + m.conf : Math.max(0, m.price - m.conf);
  const M = Math.max(0, Number(margin) || 0);
  const size = M * lev;
  const fee = (size * p.openFeeBps) / 10_000;
  const unitsN = fill > 0 ? size / fill : 0;
  const maint = (size * p.maintBps) / 10_000;
  const liq = unitsN > 0 ? (long ? (maint + size - M) / unitsN : (size + M - maint) / unitsN) : 0;
  const bal = acct.balance ?? 0;
  const fundH = long ? m.fundingLongHour : m.fundingShortHour;
  const divCarry = long ? "receive" : "pay";
  const tpN = Number(tp) || 0, slN = Number(sl) || 0;
  const oiLeft = m.maxOi - (long ? m.longOi : m.shortOi);
  const problem = !acct.owner ? null : M <= 0 ? "Enter margin" : M + fee > bal ? "Not enough USDC" : size > oiLeft ? "Open interest cap" : kind === "limit" && !(Number(limit) > 0) ? "Enter a limit price"
    : tpsl && tpN > 0 && (long ? tpN <= fill : tpN >= fill) ? "Take profit is on the wrong side" : tpsl && slN > 0 && (long ? slN >= fill || slN <= liq : slN <= fill || slN >= liq) ? "Stop loss must sit between entry and liquidation" : null;

  const submit = () => run(`${long ? "Long" : "Short"} ${m.symbol} ${lev}x`, async () => {
    const usdc = new PublicKey(s.usdcMint);
    const market = new PublicKey(m.market), price = new PublicKey(m.priceAccount);
    const owner = acct.owner!;
    const sizeR = BigInt(Math.round(size * 1e6)), collR = BigInt(Math.round(M * 1e6));
    const nonce = BigInt(Date.now()) * 10n;
    let ixs;
    if (kind === "market") {
      const acceptable = BigInt(Math.round((long ? fill * (1 + SLIPPAGE) : fill * (1 - SLIPPAGE)) * 1e6));
      ixs = [perpsClient.open(owner, market, price, usdc, acct.ata!, side, sizeR, collR, acceptable)];
      if (tpsl && tpN > 0) ixs.push(perpsClient.placeOrder(owner, market, usdc, acct.ata!, nonce + 1n, ORDER_KIND.TAKE_PROFIT, side, BigInt(Math.round(tpN * 1e6)), 0n, 0n));
      if (tpsl && slN > 0) ixs.push(perpsClient.placeOrder(owner, market, usdc, acct.ata!, nonce + 2n, ORDER_KIND.STOP_LOSS, side, BigInt(Math.round(slN * 1e6)), 0n, 0n));
    } else {
      ixs = [perpsClient.placeOrder(owner, market, usdc, acct.ata!, nonce, ORDER_KIND.LIMIT, side, BigInt(Math.round(Number(limit) * 1e6)), sizeR, collR)];
    }
    const sig = await acct.send(ixs);
    return {
      sig,
      receipt: {
        title: kind === "market" ? `${long ? "Long" : "Short"} ${m.symbol} opened` : `Limit ${long ? "buy" : "sell"} placed`, symbol: m.symbol, tone: long ? "long" : "short",
        lines: [["Size", fmtUsd(size)], ["Margin", fmtUsd(M)], ["Leverage", `${lev}x`], [kind === "market" ? "Est. entry" : "Limit price", fmtPx(fill)], ["Fee", fmtUsd(fee)], ["Est. liquidation", fmtPx(liq)]],
      },
    };
  });

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 rounded-full border border-line-2 bg-bg p-0.5">
        <button onClick={() => setSide(0)} className={`h-8 rounded-full text-xs font-bold transition-all ${long ? "bg-[#16C784] text-[#0A0B0D]" : "text-dim hover:text-ink"}`}>Long</button>
        <button onClick={() => setSide(1)} className={`h-8 rounded-full text-xs font-bold transition-all ${!long ? "bg-[#EA3943] text-white" : "text-dim hover:text-ink"}`}>Short</button>
      </div>
      <div className="flex items-center justify-between">
        <div className="flex gap-3 text-xs font-semibold">
          {(["market", "limit"] as const).map((k) => <button key={k} onClick={() => setKind(k)} className={kind === k ? "text-ink" : "text-dim hover:text-ink"}>{k === "market" ? "Market" : "Limit"}</button>)}
        </div>
        <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-dim">Isolated</span>
      </div>
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-dim">Available</span>
        <span className="flex items-center gap-1.5">
          <span className="num font-semibold text-ink">{acct.owner ? `${fmtUsd(bal).replace("$", "")} USDC` : "·"}</span>
          <FaucetButton acct={acct} />
        </span>
      </div>
      {kind === "limit" && (
        <Field label="Limit price (USD)" value={limit} onChange={setLimit} hint={long ? "fills at or below" : "fills at or above"} />
      )}
      <Field label="Margin (USDC)" value={margin} onChange={setMargin} right={<button onClick={() => setMargin(String(Math.max(0, Math.floor((bal / (1 + (lev * p.openFeeBps) / 10_000)) * 100) / 100)))} className="text-[10px] font-bold text-lime">MAX</button>} />
      <div className="pt-1">
        <div className="mb-1.5 flex items-center justify-between text-[11px]"><span className="text-dim">Leverage</span><span className="num font-bold text-lime">{lev}x</span></div>
        <input type="range" min={1} max={m.maxLeverage} value={lev} onChange={(e) => setLev(Number(e.target.value))} style={{ ["--fill" as string]: `${((lev - 1) / (m.maxLeverage - 1)) * 100}%` }} className="w-full" aria-label="Leverage" />
        <div className="mt-1 flex justify-between">
          {LEV_MARKS.filter((x) => x <= m.maxLeverage).map((x) => <button key={x} onClick={() => setLev(x)} className={`num text-[10px] ${lev === x ? "text-lime" : "text-faint hover:text-ink"}`}>{x}x</button>)}
        </div>
      </div>
      {kind === "market" && (
        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-dim">
          <input type="checkbox" checked={tpsl} onChange={(e) => setTpsl(e.target.checked)} className="accent-[#C8F560]" /> Take profit / Stop loss
        </label>
      )}
      <AnimatePresence initial={false}>
        {tpsl && kind === "market" && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="grid grid-cols-2 gap-2 overflow-hidden">
            <Field label="Take profit" value={tp} onChange={setTp} />
            <Field label="Stop loss" value={sl} onChange={setSl} />
          </motion.div>
        )}
      </AnimatePresence>
      <div className="space-y-1.5 rounded-xl border border-line bg-bg/50 p-2.5 text-[11px]">
        <KV k="Position size" v={`${fmtUsd(size)} · ${unitsN.toFixed(4)} ${m.symbol}`} />
        <KV k={kind === "market" ? `Est. entry (${long ? "ask" : "bid"})` : "Entry"} v={fmtPx(fill)} />
        <KV k="Liquidation price" v={<span className="text-[#F5A524]">{fmtPx(liq)}</span>} />
        <KV k={`Fee ${(p.openFeeBps / 100).toFixed(2)}%`} v={fmtUsd(fee)} />
        <KV k="Funding now" v={<span className={fundH >= 0 ? "text-[#16C784]" : "text-[#EA3943]"}>{signed(fundH * 100, 4)}%/h</span>} />
        <KV k="Dividends" v={<span className="text-lime">{long ? "Longs" : "Shorts"} {divCarry} each payout</span>} />
      </div>
      {!acct.owner ? (
        <div className="h-11 rounded-xl bg-surface-2 text-center text-xs leading-[44px] text-dim">Preparing your trading wallet…</div>
      ) : (
        <button disabled={!!problem} onClick={submit} className={`h-11 w-full rounded-xl text-sm font-bold transition-all disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-faint ${long ? "bg-[#16C784] text-[#0A0B0D] hover:brightness-110" : "bg-[#EA3943] text-white hover:brightness-110"}`}>
          {problem ?? (kind === "market" ? `${long ? "Long" : "Short"} ${m.symbol} ${lev}x` : `Place limit ${long ? "buy" : "sell"}`)}
        </button>
      )}
      <p className="text-[10px] leading-relaxed text-faint">Filled at the Pyth price {long ? "plus" : "minus"} its confidence band. Keeper bots liquidate below {(p.maintBps / 100).toFixed(1)}% maintenance and fill limit, take profit and stop loss orders.</p>
    </div>
  );
}

function FaucetButton({ acct }: { acct: Account }) {
  const [state, setState] = useState<"idle" | "busy" | string>("idle");
  if (!acct.owner) return null;
  return (
    <button
      onClick={async () => { setState("busy"); const r = await acct.faucet(); setState(r.msg); setTimeout(() => setState("idle"), 3000); }}
      className="rounded-full border border-lime/30 bg-lime/10 px-2 py-0.5 text-[10px] font-semibold text-lime hover:bg-lime/20"
    >
      {state === "idle" ? "Get test USDC" : state === "busy" ? "Minting…" : state}
    </button>
  );
}

function Field({ label, value, onChange, right, hint }: { label: string; value: string; onChange: (v: string) => void; right?: React.ReactNode; hint?: string }) {
  return (
    <label className="flex h-11 items-center gap-2 rounded-lg border border-line-2 bg-[#161922] px-2.5 focus-within:border-lime/60">
      <span className="min-w-0 flex-1">
        <span className="block text-[9px] leading-none text-dim">{label}{hint && <span className="text-faint"> · {hint}</span>}</span>
        <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} className="num mt-1 w-full min-w-0 bg-transparent text-sm font-semibold text-ink outline-none" />
      </span>
      {right}
    </label>
  );
}
function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3"><span className="text-dim">{k}</span><span className="num text-right text-ink">{v}</span></div>;
}

function Positions({ s, acct, run }: { s: PerpsState; acct: Account; run: Run }) {
  const [manage, setManage] = useState<string | null>(null);
  if (!acct.positions.length) return <Empty text="No open positions. Pick a side in the order ticket." />;
  const bySym = new Map(s.markets.map((m) => [m.market, m]));
  return (
    <div className="space-y-2">
      <div className="hidden grid-cols-[1.3fr_1fr_1fr_1fr_1fr_1fr_1.2fr_auto] gap-2 px-2 text-[10px] text-faint md:grid">
        <span>Market</span><span>Size</span><span>Entry</span><span>Mark</span><span>Liq.</span><span>Margin</span><span>PnL (ROE)</span><span className="w-[150px] text-right">Actions</span>
      </div>
      {acct.positions.map((p) => {
        const m = bySym.get(p.market.toBase58());
        const v = positionView(p, m, s);
        if (!m || !v) return null;
        const long = p.side === 0;
        const net = v.pnl + v.funding;
        const key = p.address.toBase58();
        const close = (frac: number) => run(`Close ${frac === 1 ? "" : "half of "}${m.symbol} ${long ? "long" : "short"}`, async () => {
          const usdc = new PublicKey(s.usdcMint);
          const exit = long ? (m.price - m.conf) * (1 - 0.01) : (m.price + m.conf) * (1 + 0.01);
          const size = frac === 1 ? 0n : (p.size * BigInt(Math.round(frac * 100))) / 100n;
          const sig = await acct.send([perpsClient.close(acct.owner!, p.market, new PublicKey(m.priceAccount), usdc, acct.ata!, p.side, size, BigInt(Math.round(exit * 1e6)))]);
          return { sig, receipt: { title: `${m.symbol} ${long ? "long" : "short"} ${frac === 1 ? "closed" : "reduced"}`, symbol: m.symbol, tone: "neutral" as const, lines: [["Closed size", fmtUsd(v.size * frac)], ["Exit (est.)", fmtPx(long ? m.price - m.conf : m.price + m.conf)], ["PnL incl. funding", fmtUsd(net * frac)]] as [string, string][] } };
        });
        return (
          <div key={key} className="rounded-xl border border-line bg-bg/40 p-2.5">
            <div className="grid grid-cols-2 gap-2 text-xs md:grid-cols-[1.3fr_1fr_1fr_1fr_1fr_1fr_1.2fr_auto] md:items-center">
              <div className="col-span-2 flex items-center gap-2 md:col-span-1">
                <Logo symbol={m.symbol} size={22} />
                <span className="num font-bold text-ink">{m.symbol}</span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${long ? "bg-[#16C784]/15 text-[#16C784]" : "bg-[#EA3943]/15 text-[#EA3943]"}`}>{long ? "Long" : "Short"} {v.lev.toFixed(1)}x</span>
              </div>
              <Cell k="Size" v={fmtUsd(v.size)} />
              <Cell k="Entry" v={fmtPx(v.entry)} />
              <Cell k="Mark" v={fmtPx(v.mark)} />
              <Cell k="Liq." v={<span className="text-[#F5A524]">{fmtPx(v.liq)}</span>} />
              <Cell k="Margin" v={fmtUsd(v.coll)} />
              <Cell k="PnL (ROE)" v={<span className={net >= 0 ? "text-[#16C784]" : "text-[#EA3943]"}>{fmtUsd(net)} <span className="text-[10px]">({signed(v.roe * 100, 1)}%)</span></span>} />
              <div className="col-span-2 flex gap-1.5 md:col-span-1 md:w-[150px] md:justify-end">
                <button onClick={() => setManage(manage === key ? null : key)} className="h-8 flex-1 rounded-lg border border-line-2 px-2 text-[11px] font-semibold text-ink hover:border-lime/50 md:flex-none">TP/SL</button>
                <button onClick={() => close(0.5)} className="h-8 flex-1 rounded-lg border border-line-2 px-2 text-[11px] font-semibold text-ink hover:border-lime/50 md:flex-none">50%</button>
                <button onClick={() => close(1)} className="h-8 flex-1 rounded-lg bg-ink px-2.5 text-[11px] font-bold text-bg hover:bg-lime md:flex-none">Close</button>
              </div>
            </div>
            <div className="num mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 px-0.5 text-[10px] text-faint">
              <span>Funding {fmtUsd(v.funding, 4)}</span><span>Units {v.units.toFixed(4)}</span><span>Opened {timeAgo(p.openedTs)} ago</span>
            </div>
            <AnimatePresence>{manage === key && <ManagePanel s={s} m={m} p={p} acct={acct} run={run} liq={v.liq} />}</AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

function ManagePanel({ s, m, p, acct, run, liq }: { s: PerpsState; m: PerpMarketLive; p: PositionState; acct: Account; run: Run; liq: number }) {
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const [add, setAdd] = useState("");
  const long = p.side === 0;
  const usdc = new PublicKey(s.usdcMint);
  const orders = () => run("Set TP / SL", async () => {
    const ixs = [];
    const nonce = BigInt(Date.now()) * 10n;
    if (Number(tp) > 0) ixs.push(perpsClient.placeOrder(acct.owner!, p.market, usdc, acct.ata!, nonce + 1n, ORDER_KIND.TAKE_PROFIT, p.side, BigInt(Math.round(Number(tp) * 1e6)), 0n, 0n));
    if (Number(sl) > 0) ixs.push(perpsClient.placeOrder(acct.owner!, p.market, usdc, acct.ata!, nonce + 2n, ORDER_KIND.STOP_LOSS, p.side, BigInt(Math.round(Number(sl) * 1e6)), 0n, 0n));
    if (!ixs.length) throw new Error("Enter a take profit or stop loss price");
    const sig = await acct.send(ixs);
    return { sig, receipt: { title: "Orders placed", symbol: m.symbol, tone: "neutral" as const, lines: [["Take profit", tp || "·"], ["Stop loss", sl || "·"]] as [string, string][] } };
  });
  const margin = () => run("Add margin", async () => {
    const a = BigInt(Math.round(Number(add) * 1e6));
    const sig = await acct.send([perpsClient.addCollateral(acct.owner!, p.market, usdc, acct.ata!, p.side, a)]);
    return { sig, receipt: { title: "Margin added", symbol: m.symbol, tone: "neutral" as const, lines: [["Added", fmtUsd(Number(add))]] as [string, string][] } };
  });
  return (
    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
      <div className="mt-2 grid gap-2 border-t border-line pt-2 sm:grid-cols-[1fr_1fr_auto_1fr_auto]">
        <Field label={`Take profit (${long ? "above" : "below"} ${fmtPx(m.price)})`} value={tp} onChange={setTp} />
        <Field label={`Stop loss (liq ${fmtPx(liq)})`} value={sl} onChange={setSl} />
        <button onClick={orders} className="h-11 rounded-lg bg-lime px-3 text-xs font-bold text-bg">Set</button>
        <Field label="Add margin (USDC)" value={add} onChange={setAdd} />
        <button onClick={margin} className="h-11 rounded-lg border border-line-2 px-3 text-xs font-bold text-ink hover:border-lime/50">Add</button>
      </div>
    </motion.div>
  );
}

function Cell({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><div className="text-[10px] text-faint md:hidden">{k}</div><div className="num text-ink">{v}</div></div>;
}
function Empty({ text }: { text: string }) {
  return <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-line text-xs text-dim">{text}</div>;
}

function Orders({ s, acct, run }: { s: PerpsState; acct: Account; run: Run }) {
  if (!acct.orders.length) return <Empty text="No open orders." />;
  const bySym = new Map(s.markets.map((m) => [m.market, m]));
  const name = (o: OrderState) => (o.kind === 0 ? "Limit" : o.kind === 1 ? "Take profit" : "Stop loss");
  return (
    <div className="space-y-1.5">
      {acct.orders.map((o) => {
        const m = bySym.get(o.market.toBase58());
        if (!m) return null;
        const long = o.side === 0;
        const dist = (Number(o.trigger) / 1e6 / m.price - 1) * 100;
        return (
          <div key={o.address.toBase58()} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line bg-bg/40 p-2.5 text-xs">
            <span className="flex items-center gap-2"><Logo symbol={m.symbol} size={20} /><span className="num font-bold text-ink">{m.symbol}</span></span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${long ? "bg-[#16C784]/15 text-[#16C784]" : "bg-[#EA3943]/15 text-[#EA3943]"}`}>{name(o)} · {long ? "long" : "short"}</span>
            <span className="num text-dim">Trigger <span className="text-ink">{fmtPx(Number(o.trigger) / 1e6)}</span> <span className="text-faint">({signed(dist, 2)}%)</span></span>
            <span className="num text-dim">Size <span className="text-ink">{o.size === 0n ? "Entire position" : fmtUsd(Number(o.size) / 1e6)}</span></span>
            {o.kind === 0 && <span className="num text-dim">Escrow <span className="text-ink">{fmtUsd(Number(o.collateral + o.fee) / 1e6)}</span></span>}
            <button
              onClick={() => run(`Cancel ${name(o).toLowerCase()}`, async () => {
                const sig = await acct.send([perpsClient.cancelOrder(acct.owner!, o.address, new PublicKey(s.usdcMint), acct.ata!)]);
                return { sig, receipt: { title: "Order cancelled", symbol: m.symbol, tone: "neutral" as const, lines: [["Refunded", o.kind === 0 ? fmtUsd(Number(o.collateral + o.fee) / 1e6) : "·"]] as [string, string][] } };
              })}
              className="ml-auto h-8 rounded-lg border border-line-2 px-3 text-[11px] font-semibold text-ink hover:border-[#EA3943]/60 hover:text-[#EA3943]"
            >Cancel</button>
          </div>
        );
      })}
    </div>
  );
}

function Fills({ trades, owner }: { trades: PerpTrade[]; owner?: string }) {
  const [onlyMine, setOnlyMine] = useState(false);
  const list = onlyMine && owner ? trades.filter((t) => t.wallet === owner) : trades;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between px-1 text-[11px]">
        <span className="text-dim">Every fill below is a transaction on {PERPS.cluster === "devnet" ? "devnet" : "the local validator"}.</span>
        <label className="flex items-center gap-1.5 text-dim"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="accent-[#C8F560]" /> Mine</label>
      </div>
      {!list.length ? <Empty text="No fills yet." /> : (
        <div className="max-h-[320px] overflow-y-auto">
          <table className="w-full text-[11px]">
            <thead className="text-faint"><tr className="text-left"><th className="py-1 pl-1 font-normal">Time</th><th className="font-normal">Market</th><th className="font-normal">Type</th><th className="text-right font-normal">Price</th><th className="text-right font-normal">Size</th><th className="pr-1 text-right font-normal">Tx</th></tr></thead>
            <tbody className="num">
              {list.slice(0, 60).map((t, i) => (
                <tr key={t.sig + i} className="border-t border-line/60">
                  <td className="py-1.5 pl-1 text-dim">{timeAgo(t.ts)}</td>
                  <td className="text-ink">{t.symbol}</td>
                  <td className={t.side === "long" ? "text-[#16C784]" : "text-[#EA3943]"}>{t.kind} {t.side}</td>
                  <td className="text-right text-ink">{fmtPx(t.price)}</td>
                  <td className="text-right text-ink">{fmtUsd(t.size, 0)}</td>
                  <td className="pr-1 text-right"><a href={perpsTx(t.sig)} target="_blank" rel="noreferrer" className="text-lime hover:underline">{short(t.sig, 4, 4)}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Tape({ trades }: { trades: PerpTrade[] }) {
  return (
    <div className="rounded-2xl border border-line bg-surface/60 p-3">
      <div className="mb-2 flex items-center justify-between text-[11px]"><span className="font-semibold text-ink">Recent fills</span><span className="text-faint">on-chain</span></div>
      {!trades.length ? <div className="py-6 text-center text-[11px] text-dim">No fills on this market yet</div> : (
        <div className="space-y-0.5">
          <AnimatePresence initial={false}>
            {trades.slice(0, 14).map((t) => (
              <motion.div key={t.sig + t.kind} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} className="num grid grid-cols-[1fr_1fr_auto] text-[11px]">
                <span style={{ color: t.side === "long" ? GREEN : RED }}>{fmtPx(t.price)}</span>
                <span className="text-right text-ink">{fmtUsd(t.size, 0)}</span>
                <span className="w-10 text-right text-faint">{timeAgo(t.ts)}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function Pool({ s, acct, run }: { s: PerpsState; acct: Account; run: Run }) {
  const [amt, setAmt] = useState("");
  const pool = s.pool!;
  const mineUsd = acct.lp * pool.sharePrice;
  const pairs = s.markets.map((m) => ({ market: new PublicKey(m.market), price: new PublicKey(m.priceAccount) }));
  const go = (kind: "deposit" | "withdraw") => run(kind === "deposit" ? "Deposit to the LP pool" : "Withdraw from the LP pool", async () => {
    const usdc = new PublicKey(s.usdcMint);
    const lpAta = getAssociatedTokenAddressSync(perpsClient.lpMint, acct.owner!, true, TOKEN_2022);
    const n = Number(amt);
    const raw = kind === "deposit" ? BigInt(Math.round(n * 1e6)) : BigInt(Math.round((n / pool.sharePrice) * 1e6));
    const sig = await acct.send([
      createAssociatedTokenAccountIdempotentInstruction(acct.owner!, lpAta, acct.owner!, perpsClient.lpMint, TOKEN_2022),
      perpsClient.lp(kind, acct.owner!, usdc, acct.ata!, lpAta, raw, 0n, pairs),
    ]);
    return { sig, receipt: { title: kind === "deposit" ? "Liquidity added" : "Liquidity withdrawn", symbol: "USDC", tone: "neutral" as const, lines: [["Amount", fmtUsd(n)], ["Share price", pool.sharePrice.toFixed(6)]] as [string, string][] } };
  });
  return (
    <div className="grid gap-3 md:grid-cols-[1.2fr_1fr]">
      <div className="grid grid-cols-2 gap-2 text-xs">
        <Box k="Pool value (NAV)" v={fmtUsd(pool.nav, 0)} />
        <Box k="LP share price" v={pool.sharePrice.toFixed(6)} />
        <Box k="Trader margin held" v={fmtUsd(pool.collateral, 0)} />
        <Box k="Traders' open PnL" v={<span className={pool.traderPnl <= 0 ? "text-[#16C784]" : "text-[#EA3943]"}>{fmtUsd(pool.traderPnl)}</span>} />
        <Box k="Your LP" v={`${acct.lp.toFixed(2)} · ${fmtUsd(mineUsd)}`} />
        <Box k="Vault USDC" v={fmtUsd(pool.vault, 0)} />
      </div>
      <div className="space-y-2 rounded-xl border border-line bg-bg/40 p-3">
        <div className="text-xs font-semibold text-ink">Be the house</div>
        <p className="text-[11px] leading-relaxed text-dim">The pool takes the other side of every trade and earns all trading and liquidation fees. Its value moves against traders&apos; PnL. Withdrawals keep margin, winners and a 10% open interest buffer covered.</p>
        <Field label="Amount (USD)" value={amt} onChange={setAmt} />
        <div className="grid grid-cols-2 gap-2">
          <button disabled={!acct.owner || !(Number(amt) > 0)} onClick={() => go("deposit")} className="h-10 rounded-lg bg-lime text-xs font-bold text-bg disabled:bg-surface-2 disabled:text-faint">Deposit</button>
          <button disabled={!acct.owner || !(Number(amt) > 0) || acct.lp === 0} onClick={() => go("withdraw")} className="h-10 rounded-lg border border-line-2 text-xs font-bold text-ink disabled:text-faint">Withdraw</button>
        </div>
      </div>
    </div>
  );
}
function Box({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="rounded-xl border border-line bg-bg/40 p-2.5"><div className="text-[10px] text-faint">{k}</div><div className="num mt-1 text-sm font-semibold text-ink">{v}</div></div>;
}

function Contract({ s, m }: { s: PerpsState; m: PerpMarketLive }) {
  const p = s.params!;
  const rows: [string, React.ReactNode][] = [
    ["Program", <a key="p" href={perpsAddr(s.programId)} target="_blank" rel="noreferrer" className="text-lime hover:underline">{short(s.programId, 6, 6)}</a>],
    ["Market account", <a key="m" href={perpsAddr(m.market)} target="_blank" rel="noreferrer" className="text-lime hover:underline">{short(m.market, 6, 6)}</a>],
    ["Pyth feed", <span key="f">Crypto.{m.symbol.toUpperCase()}/USD · {m.feedId.slice(0, 10)}…</span>],
    ["Price account", <a key="pa" href={perpsAddr(m.priceAccount)} target="_blank" rel="noreferrer" className="text-lime hover:underline">{short(m.priceAccount, 6, 6)}</a>],
    ["Dividend source", <span key="d">xStock multiplier on mainnet · {short(m.mint, 4, 4)}</span>],
    ["Max leverage", `${m.maxLeverage}x`], ["Open interest cap", `${fmtCompact(m.maxOi)} per side`],
    ["Trading fee", `${(p.openFeeBps / 100).toFixed(2)}% open and close`], ["Maintenance margin", `${(p.maintBps / 100).toFixed(2)}%`], ["Liquidation fee", `${(p.liqFeeBps / 100).toFixed(2)}% to the liquidator`],
    ["Oracle limits", `${p.maxAge}s max age · ${(p.maxConfBps / 100).toFixed(2)}% max confidence`], ["Skew funding", `up to ${(p.fundBpsHour / 100).toFixed(2)}%/h, crowded side pays`],
  ];
  return (
    <div className="grid gap-x-6 sm:grid-cols-2">
      {rows.map(([k, v]) => <div key={k} className="flex items-center justify-between border-b border-line/60 py-2 text-[11px]"><span className="text-dim">{k}</span><span className="num text-right text-ink">{v}</span></div>)}
    </div>
  );
}

function MarketPicker({ open, onClose, markets, onPick, active }: { open: boolean; onClose: () => void; markets: PerpMarketLive[]; onPick: (s: string) => void; active: string }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => markets.filter((m) => (m.symbol + m.name).toLowerCase().includes(q.toLowerCase())), [markets, q]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[80] bg-bg/60 backdrop-blur-[8px]" onClick={onClose}>
          <motion.div initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -30, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 34 }} onClick={(e) => e.stopPropagation()} className="absolute inset-y-0 left-0 w-full max-w-md overflow-y-auto border-r border-line-2 bg-[#0F1116] p-4">
            <div className="mb-3 flex items-center justify-between"><span className="text-sm font-semibold text-ink">Perpetual markets</span><button onClick={onClose} className="text-dim hover:text-ink">✕</button></div>
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="mb-3 h-10 w-full rounded-lg border border-line-2 bg-surface px-3 text-sm text-ink outline-none focus:border-lime/50" />
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-2 pb-1 text-[10px] text-faint"><span>Market</span><span className="text-right">Price · 24h</span><span className="w-16 text-right">OI</span></div>
            {list.map((m) => (
              <button key={m.symbol} onClick={() => onPick(m.symbol)} className={`grid w-full grid-cols-[1fr_auto_auto] items-center gap-x-3 rounded-lg px-2 py-2.5 text-left hover:bg-surface ${m.symbol === active ? "bg-surface" : ""}`}>
                <span className="flex items-center gap-2"><Logo symbol={m.symbol} size={26} /><span><span className="num block text-sm font-bold text-ink">{m.symbol}-PERP</span><span className="block text-[10px] text-dim">{m.name} · {m.maxLeverage}x</span></span></span>
                <span className="num text-right text-xs"><span className="block text-ink">{fmtPx(m.price)}</span><span className={(m.change24h ?? 0) >= 0 ? "text-[#16C784]" : "text-[#EA3943]"}>{m.change24h == null ? "·" : `${signed(m.change24h)}%`}</span></span>
                <span className="num w-16 text-right text-xs text-dim">{fmtCompact(m.longOi + m.shortOi)}</span>
              </button>
            ))}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Skeleton() {
  return <div className="space-y-3">{[80, 360, 200].map((h, i) => <div key={i} className="animate-pulse rounded-2xl border border-line bg-surface/50" style={{ height: h }} />)}</div>;
}
function NotLive({ s, error }: { s: PerpsState; error: string | null }) {
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-line bg-surface/60 p-6 text-center">
      <div className="micro text-lime">Perpetuals</div>
      <h1 className="mt-2 text-2xl font-semibold text-ink">The perps program is not reachable right now</h1>
      <p className="mt-2 text-sm text-dim">Cluster: {s.cluster}. {error ?? "No markets are listed in the registry yet."}</p>
      <Link href="/app/predictions" className="btn btn-line mt-5 inline-flex h-10 items-center px-4">Trade predictions meanwhile</Link>
    </div>
  );
}
