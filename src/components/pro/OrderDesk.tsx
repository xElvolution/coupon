"use client";
/**
 * coupon_desk: limit, TWAP and recurring orders on the coupon (d) and share (p) pools. Funds sit in
 * the owner's desk escrow (a PDA) until a keeper fills a slice through coupon_market; the owner can
 * cancel any time and gets the unspent part back.
 */
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Info } from "@/components/v3/ui";
import TradeTabs from "@/components/ui/TradeTabs";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { useWalletModal } from "@/lib/wallet";
import { AmountField, GasNote, Row, Seg, TestNote, TickerChips, TxModal } from "@/components/app/ui";
import { units } from "@/lib/format";
import { explorerAddr } from "@/lib/vault/deployment";
import { PRO } from "@/lib/pro/deployment";
import { OrderKind, OrderSide, OrderStatus, toMicroPx, type Order } from "@/lib/pro/sdk";
import { usePro, useProSend } from "./usePro";

type Kind = "limit" | "twap" | "recurring";
const usd = (n: number, d = 2) => `$${n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const FREQ: [string, string, number][] = [["daily", "Daily", 86_400], ["weekly", "Weekly", 7 * 86_400]];
const KIND_NAME = ["Limit", "TWAP", "Recurring"];
const when = (s: number) => new Date(s * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function Inner() {
  const sp = useSearchParams();
  const { data } = useMarkets();
  const v = useVault();
  const pro = usePro();
  const send = useProSend(pro.refresh);
  const { setVisible } = useWalletModal();
  const [x, setX] = useState(sp.get("x") ?? "SPYx");
  const [tok, setTok] = useState<"d" | "p">((sp.get("t") as "d" | "p") ?? "d");
  const [kind, setKind] = useState<Kind>((sp.get("kind") as Kind) ?? "limit");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amt, setAmt] = useState("");
  const [limit, setLimit] = useState("");
  const [slices, setSlices] = useState("4");
  const [mins, setMins] = useState("15");
  const [freq, setFreq] = useState("weekly");
  const listed = (data?.markets ?? []).filter((m) => PRO?.lendMarkets.includes(m.x));
  const row = pro.rows.find((r) => r.symbol === x);
  if (!PRO) return <div className="card p-6 text-sm text-dim">The order desk is not deployed on this network yet.</div>;

  const name = `${tok}${x}`;
  const spot = tok === "d" ? row?.spotD ?? null : row?.spotP ?? null;
  const buy = kind === "recurring" ? true : side === "buy";
  const bal = buy ? pro.usdc : tok === "d" ? row?.wallet.d ?? 0 : row?.wallet.p ?? 0;
  const A = Number(amt) || 0, Lp = Number(limit) || 0, N = Math.round(Number(slices) || 0), Mi = Number(mins) || 0;
  const interval = kind === "twap" ? Math.round(Mi * 60) : kind === "recurring" ? FREQ.find((f) => f[0] === freq)![2] : 0;
  const total = kind === "recurring" ? A * N : A;
  const unit = buy ? "USDC" : name;
  const problem = (() => {
    if (!v.owner) return null;
    if (!row?.lm) return "Market loading";
    if (A <= 0) return "Enter an amount";
    if (total > bal + 1e-9) return `Not enough ${unit}`;
    if (kind === "limit" && !(Lp > 0)) return "Enter a limit price";
    if (kind === "twap" && (N < 2 || N > 100)) return "2 to 100 slices";
    if (kind === "twap" && (interval < 60 || interval > 7 * 86_400)) return "1 minute to 7 days apart";
    if (kind === "recurring" && (N < 1 || N > 520)) return "1 to 520 buys";
    return null;
  })();
  const estOut = (() => {
    if (!spot || A <= 0) return null;
    if (kind === "limit") return buy ? A / Lp : A * Lp;
    const per = kind === "recurring" ? A : A / Math.max(1, N);
    return (buy ? per / spot : per * spot) * (kind === "recurring" ? N : N) * 0.997;
  })();

  const place = async () => {
    if (!v.owner || !pro.desk || !row || problem) return;
    const id = BigInt(Date.now());
    const totalIn = buy ? BigInt(Math.floor(total * 1e6)) : BigInt(Math.floor(total * 1e8));
    const ixs = pro.desk.place(v.owner, row.dep, tok, {
      id, kind: kind === "limit" ? OrderKind.Limit : kind === "twap" ? OrderKind.Twap : OrderKind.Recurring,
      side: buy ? OrderSide.Buy : OrderSide.Sell, totalIn, limitPx: kind === "limit" ? toMicroPx(Lp) : 0n,
      slices: kind === "limit" ? 1 : N, interval, startAt: 0, expires: 0,
    });
    const label = kind === "limit" ? `Limit ${buy ? "buy" : "sell"} ${name}` : kind === "twap" ? `TWAP ${buy ? "buy" : "sell"} ${name}` : `Recurring buy ${name}`;
    const ok = await send.run(label, x, ixs, () => ({
      symbol: x, badge: tok, title: kind === "limit" ? "Limit order placed" : kind === "twap" ? "TWAP order placed" : "Recurring buy set up",
      lines: [
        ["Escrowed", buy ? usd(total) : `${units(total, 4)} ${name}`],
        ...(kind === "limit" ? [["Limit price", usd(Lp, 4)] as [string, string]] : []),
        ...(kind === "twap" ? [["Slices", `${N} × ${buy ? usd(A / N) : units(A / N, 4)}, ${Mi} min apart`] as [string, string]] : []),
        ...(kind === "recurring" ? [["Plan", `${usd(A)} ${freq}, ${N} times`] as [string, string]] : []),
        ["Filled by", "The keeper, through the coupon pools"],
      ],
    }));
    if (ok) setAmt("");
  };

  const cta = !v.owner ? "Connect wallet" : problem ?? (kind === "limit" ? `Place limit ${buy ? "buy" : "sell"}` : kind === "twap" ? `Start TWAP ${buy ? "buy" : "sell"}` : `Start recurring buy`);
  const busy = send.tx.state === "signing" || send.tx.state === "confirming";
  return (
    <div className="pb-10 md:pb-0">
      <TradeTabs />
      <div className="-mt-1 mb-4 flex items-center justify-center gap-1 text-[13px] text-dim">Limit, TWAP and recurring orders<Info title="How the order desk works" size={15}><p>Your funds wait in your own desk escrow on chain. A keeper fills limits when the pool reaches your price, TWAP slices on schedule and recurring buys every period, each with a price guard. Cancel any time to get the unspent part back.</p></Info></div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.05fr_1fr] lg:gap-5">
        <div className="card min-w-0 rounded-[28px] p-4 sm:p-7">
          <div className="flex justify-center">
            <Seg options={[["limit", "Limit"], ["twap", "TWAP"], ["recurring", "Recurring"]]} value={kind} onChange={(k) => { setKind(k); setAmt(""); if (k === "recurring") setSlices("12"); else if (k === "twap") setSlices("4"); }} />
          </div>
          <div className="mt-3.5 sm:mt-5"><TickerChips markets={listed} value={x} onChange={setX} center /></div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <label className="relative inline-flex h-9 min-w-0 items-center rounded-full bg-surface-3 pl-3 pr-7 text-[13px] font-semibold text-ink">
              <span className="sr-only">Coupon or share</span>
              <select aria-label="Coupon or share" value={tok} onChange={(e) => setTok(e.target.value as "d" | "p")} className="num max-w-[11rem] appearance-none bg-transparent text-[13px] font-semibold text-ink outline-none">
                <option value="d">d{x} coupon</option>
                <option value="p">p{x} share</option>
              </select>
              <span className="pointer-events-none absolute right-2.5 text-[10px] text-dim" aria-hidden>▾</span>
            </label>
            {kind !== "recurring" && (
              <div className="inline-flex shrink-0 rounded-full bg-surface-3 p-0.5" role="group" aria-label="Buy or sell">
                {(["buy", "sell"] as const).map((s) => (
                  <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={`h-8 rounded-full px-3.5 text-[13px] font-semibold ${side === s ? (s === "buy" ? "bg-up on-up" : "bg-down text-white") : "text-dim hover:text-ink"}`}>{s === "buy" ? "Buy" : "Sell"}</button>
                ))}
              </div>
            )}
          </div>
          <div className="mt-3.5 space-y-2.5 sm:mt-5">
            <AmountField label={kind === "recurring" ? "Each buy (USDC)" : buy ? `Spend USDC` : `Sell ${name}`} value={amt} onChange={setAmt} max={kind === "recurring" ? bal / Math.max(1, N) : bal} suffix={unit} />
            {kind === "limit" && (
              <label className="flex h-14 items-center gap-3 rounded-[20px] bg-surface-2 px-4">
                <span className="min-w-0 flex-1"><span className="block text-[11px] text-dim">Limit price per {name} (USDC)</span><input inputMode="decimal" aria-label="Limit price" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={spot ? spot.toFixed(4) : "0.00"} className="num w-full bg-transparent text-lg text-ink outline-none placeholder:text-faint" /></span>
                {spot && <button onClick={() => setLimit(spot.toFixed(4))} className="text-[11px] font-semibold text-lime">Pool {usd(spot, 4)}</button>}
              </label>
            )}
            {kind === "twap" && (
              <div className="grid grid-cols-2 gap-2">
                <label className="rounded-[20px] bg-surface-2 px-4 py-2"><span className="block text-[11px] text-dim">Slices (2 to 100)</span><input inputMode="numeric" aria-label="Slices" value={slices} onChange={(e) => setSlices(e.target.value.replace(/\D/g, ""))} className="num w-full bg-transparent text-lg text-ink outline-none" /></label>
                <label className="rounded-[20px] bg-surface-2 px-4 py-2"><span className="block text-[11px] text-dim">Minutes apart</span><input inputMode="decimal" aria-label="Minutes apart" value={mins} onChange={(e) => setMins(e.target.value.replace(/[^0-9.]/g, ""))} className="num w-full bg-transparent text-lg text-ink outline-none" /></label>
              </div>
            )}
            {kind === "recurring" && (
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-center rounded-[20px] bg-surface-2 p-1.5"><Seg options={FREQ.map(([k, l]) => [k, l] as [string, string])} value={freq} onChange={setFreq} /></div>
                <label className="rounded-[20px] bg-surface-2 px-4 py-2"><span className="block text-[11px] text-dim">Number of buys</span><input inputMode="numeric" aria-label="Number of buys" value={slices} onChange={(e) => setSlices(e.target.value.replace(/\D/g, ""))} className="num w-full bg-transparent text-lg text-ink outline-none" /></label>
              </div>
            )}
          </div>
          <div className="mt-3.5 divide-y divide-line border-t border-line sm:mt-5">
            <Row k={`${name} pool price`} v={spot ? usd(spot, 4) : "Unavailable"} />
            {kind === "limit" && spot && Lp > 0 && <Row k="Distance from the pool" v={`${(((Lp / spot) - 1) * 100).toFixed(2)}%`} />}
            {kind !== "limit" && <Row k={kind === "twap" ? "Each slice" : "Total escrowed"} v={kind === "twap" ? (buy ? usd(A / Math.max(1, N)) : `${units(A / Math.max(1, N), 4)} ${name}`) : usd(total)} />}
            <Row k={kind === "limit" ? "You get at your limit" : "Est. at today's pool price"} v={estOut != null ? (buy ? `${units(estOut, 4)} ${name}` : usd(estOut)) : (A <= 0 ? "Enter an amount" : kind === "limit" && !(Lp > 0) ? "Enter a limit" : `0 ${buy ? name : "USDC"}`)} accent />
            <Row k={<span className="inline-flex items-center gap-1">Price guard{kind !== "limit" && <Info title="Slice price guard" size={13}><p>The keeper asks for at most 1% off the pool quote. On top of that the program refuses any slice more than 3% worse than the coupon_lend risk price, which follows the pool by at most 10% an hour inside the stock&apos;s Pyth bounds, so a pumped pool or a careless keeper cannot fill your slice badly. A refused slice waits and runs on the next pass.</p></Info>}</span>} v={kind === "limit" ? "Never worse than your limit" : "1% of quote, 3% of Pyth bounded price"} />
            <Row k="Pool fee" v="0.30% per fill" />
          </div>
          <div className="mt-4 sm:mt-6">
            {!v.owner ? <button onClick={() => setVisible(true)} className="btn btn-lime h-[56px] w-full rounded-full text-[16px]">Connect wallet</button>
              : <button data-tap="desk-submit" disabled={!!problem || busy} onClick={place} className="btn btn-lime h-[56px] w-full rounded-full text-[16px]">{busy ? "Waiting for wallet…" : cta}</button>}
          </div>
          <div className="mt-3 space-y-2.5 sm:mt-4">
            <GasNote sol={v.sol} />
            <TestNote>Recurring buys cover coupons and shares. Buying the whole {x} on a schedule is not supported yet: buy the share and the coupon together and <Link href={`/app/split?x=${x}`} className="text-lime hover:underline">recombine</Link> them.</TestNote>
          </div>
        </div>
        <Orders orders={pro.orders} run={send.run} pro={pro} />
      </div>
      <TxModal tx={send.tx} onClose={send.close} />
    </div>
  );
}

function Orders({ orders, run, pro }: { orders: Order[]; run: ReturnType<typeof useProSend>["run"]; pro: ReturnType<typeof usePro> }) {
  const v = useVault();
  const [tab, setTab] = useState<"open" | "done">("open");
  const sym = (o: Order) => pro.rows.find((r) => v.vault?.keys(r.dep).market.equals(o.vmarket));
  const list = orders.filter((o) => (tab === "open" ? o.status === OrderStatus.Open : o.status !== OrderStatus.Open));
  const now = Date.now() / 1000;
  return (
    <div className="card min-w-0 p-4 sm:p-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-[14px] font-semibold text-ink">Your orders</div>
        <Seg options={[["open", `Open (${orders.filter((o) => o.status === OrderStatus.Open).length})`], ["done", "History"]]} value={tab} onChange={setTab} />
      </div>
      {!list.length ? <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-line text-xs text-dim">{tab === "open" ? "No open orders." : "No finished orders yet."}</div> : (
        <div className="space-y-2">
          {list.map((o) => {
            const r = sym(o);
            if (!r) return null;
            const name = `${o.isD ? "d" : "p"}${r.symbol}`;
            const buy = o.side === OrderSide.Buy;
            const dec = buy ? 1e6 : 1e8;
            const spent = Number(o.totalIn - o.remaining) / dec, total = Number(o.totalIn) / dec;
            const out = Number(o.outTotal) / (buy ? 1e8 : 1e6);
            const avg = spent > 0 && out > 0 ? (buy ? spent / out : out / spent) : null;
            const due = o.status === OrderStatus.Open && o.kind !== OrderKind.Limit && o.nextAt <= now;
            const status = o.status === OrderStatus.Open ? (due ? "Filling" : o.filled > 0 ? "Partly filled" : "Waiting") : o.status === OrderStatus.Done ? "Filled" : "Cancelled";
            const pill = status === "Filled" ? "bg-up/15 text-up" : status === "Cancelled" ? "bg-surface-3 text-faint" : status === "Filling" ? "bg-lime/15 text-lime" : "bg-surface-3 text-dim";
            const pool = o.isD ? r.spotD : r.spotP;
            return (
              <div key={o.address.toBase58()} className="rounded-xl border border-line bg-surface-2/40 p-3 text-[12px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="num font-semibold text-ink">{name}</span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${buy ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>{KIND_NAME[o.kind]} {buy ? "buy" : "sell"}</span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${pill}`}>{status}</span>
                  <a href={explorerAddr(o.address.toBase58())} target="_blank" rel="noreferrer" className="ml-auto text-[11px] text-faint hover:text-lime">Order ↗</a>
                </div>
                <div className="num mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-dim sm:grid-cols-3">
                  <span>Used <span className="text-ink">{buy ? usd(spent) : units(spent, 4)}</span> / {buy ? usd(total) : units(total, 4)}</span>
                  <span>Got <span className="text-ink">{buy ? `${units(out, 4)}` : usd(out)}</span></span>
                  {avg && <span>Avg <span className="text-ink">{usd(avg, 4)}</span></span>}
                  {o.kind === OrderKind.Limit && <span>Limit <span className="text-ink">{usd(Number(o.limitPx) / 1e6, 4)}</span>{pool && <span className="text-faint"> · pool {usd(pool, 4)}</span>}</span>}
                  {o.kind !== OrderKind.Limit && <span>Slices <span className="text-ink">{o.filled}/{o.slices}</span></span>}
                  {o.kind !== OrderKind.Limit && o.status === OrderStatus.Open && <span>Next <span className="text-ink">{due ? "now" : when(o.nextAt)}</span></span>}
                  {o.lastFill > 0 && <span>Last fill <span className="text-ink">{when(o.lastFill)}</span></span>}
                </div>
                <div className="mt-2 flex justify-end gap-1.5">
                  {o.status === OrderStatus.Open && v.owner && pro.desk && (
                    <button onClick={() => run(`Cancel ${KIND_NAME[o.kind].toLowerCase()} order`, r.symbol, pro.desk!.cancel(v.owner!, r.dep, o), () => ({ symbol: r.symbol, badge: o.isD ? "d" : "p", title: "Order cancelled", lines: [["Returned", buy ? usd(Number(o.remaining) / 1e6) : `${units(Number(o.remaining) / 1e8, 4)} ${name}`], ["Filled before cancel", buy ? `${units(out, 4)} ${name}` : usd(out)]] }))} className="h-8 rounded-lg border border-line-2 px-3 text-[11px] font-semibold text-ink hover:border-down/60 hover:text-down">Cancel</button>
                  )}
                  {o.status !== OrderStatus.Open && v.owner && pro.desk && (
                    <button onClick={() => run("Close order", r.symbol, [pro.desk!.close(v.owner!, o.id)], () => ({ symbol: r.symbol, title: "Order closed", lines: [["Rent", "Returned to your wallet"]] }))} className="h-8 rounded-lg border border-line-2 px-3 text-[11px] font-semibold text-dim hover:text-ink">Close and reclaim rent</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function OrderDesk() {
  return <Suspense fallback={null}><Inner /></Suspense>;
}
