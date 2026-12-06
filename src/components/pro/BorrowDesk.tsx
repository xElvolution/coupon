"use client";
/**
 * Dividend backed loans (coupon_lend): lock coupon (d) tokens, borrow USDC, and the coupons' own
 * dividends repay the loan through the keeper (harvest, then sell_income). Lenders supply USDC to
 * one pool. Every number is read from chain or computed with the program's own formulas.
 */
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { Info } from "@/components/v3/ui";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { useWalletModal } from "@/lib/wallet";
import { AmountField, GasNote, PageHead, Row, Seg, TestNote, TickerChips, TokenDot, TxModal } from "@/components/app/ui";
import { dividendInfo, fmtDate } from "@/lib/dividends";
import { units, pct } from "@/lib/format";
import { explorerAddr } from "@/lib/vault/deployment";
import { PRO } from "@/lib/pro/deployment";
import { borrowRateBps } from "@/lib/pro/sdk";
import { usePro, useProSend, type LendRow } from "./usePro";

type Mode = "borrow" | "repay" | "collateral" | "supply";
const usd = (n: number, d = 2) => `$${n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const raw6 = (n: number) => BigInt(Math.floor(n * 1e6));
const raw8 = (n: number) => BigInt(Math.floor(n * 1e8));

export function healthTone(h: number | null) {
  if (h == null) return "text-dim";
  return h < 1.1 ? "text-down" : h < 1.4 ? "text-warn" : "text-up";
}

function Inner() {
  const sp = useSearchParams();
  const { data } = useMarkets();
  const v = useVault();
  const pro = usePro();
  const send = useProSend(pro.refresh);
  const { setVisible } = useWalletModal();
  const [x, setX] = useState(sp.get("x") ?? "SPYx");
  const [mode, setMode] = useState<Mode>((sp.get("mode") as Mode) ?? "borrow");
  const [lock, setLock] = useState("");
  const [amt, setAmt] = useState("");
  const [colMode, setColMode] = useState<"add" | "withdraw">("add");
  const [supMode, setSupMode] = useState<"deposit" | "withdraw">("deposit");
  const listed = (data?.markets ?? []).filter((m) => PRO?.lendMarkets.includes(m.x));
  const snap = listed.find((m) => m.x === x);
  const row = pro.rows.find((r) => r.symbol === x);
  const div = snap ? dividendInfo(snap) : null;

  if (!PRO) {
    return <div className="card p-6 text-sm text-dim">Coupon loans are not deployed on this network yet.</div>;
  }

  const lm = row?.lm;
  const ltv = (lm?.ltvBps ?? PRO.risk.ltvBps) / 10_000, liqT = (lm?.liqBps ?? PRO.risk.liqBps) / 10_000;
  const L = Number(lock) || 0, A = Number(amt) || 0;
  const px = row?.px ?? 0;
  // borrow preview
  const colAfter = (row?.collateral ?? 0) + (mode === "borrow" ? L : mode === "collateral" ? (colMode === "add" ? L : -L) : 0);
  const debtAfter = Math.max(0, (row?.debt ?? 0) + (mode === "borrow" ? A : mode === "repay" ? -A : 0));
  const maxBorrowNow = Math.max(0, Math.min(colAfter * px * ltv - (row?.debt ?? 0), pro.cash));
  const healthAfter = debtAfter > 0 && row ? (colAfter * (row.riskD || px) * liqT) / debtAfter : null;
  const liqAfter = debtAfter > 0 && colAfter > 0 ? debtAfter / (colAfter * liqT) : null;
  const utilAfter = pro.debt + pro.cash > 0 ? (pro.debt + (mode === "borrow" ? A : 0)) / (pro.debt + pro.cash) : 0;
  const aprAfter = pro.config ? borrowRateBps(pro.config, utilAfter) / 10_000 : 0;
  const maxWithdraw = row && row.collateral > 0 ? Math.max(0, row.debt > 0 ? row.collateral - row.debt / (px * ltv || Infinity) : row.collateral) : 0;

  const problem = (() => {
    if (!v.owner) return null;
    if (!row || !lm) return "Market loading";
    if (mode === "borrow") {
      if (L <= 0 && A <= 0) return "Enter an amount";
      if (A > 0 && row.oracle?.blocked) return "Pyth price unavailable";
      if (L > row.wallet.d + 1e-9) return `Not enough d${x}`;
      if (A > maxBorrowNow + 1e-6) return A > pro.cash ? "Pool has not enough USDC" : "Above your borrow limit";
    }
    if (mode === "repay") {
      if (A <= 0) return "Enter an amount";
      if (!row.loan || row.debt <= 0) return "No debt to repay";
      if (A > pro.usdc + 1e-9) return "Not enough USDC";
    }
    if (mode === "collateral") {
      if (L <= 0) return "Enter an amount";
      if (colMode === "add" && L > row.wallet.d + 1e-9) return `Not enough d${x}`;
      if (colMode === "withdraw" && L > maxWithdraw + 1e-9) return row.debt > 0 ? "Keeps the loan above its limit" : "More than you locked";
    }
    if (mode === "supply") {
      if (A <= 0) return "Enter an amount";
      if (supMode === "deposit" && A > pro.usdc + 1e-9) return "Not enough USDC";
      if (supMode === "withdraw" && A > (pro.lender?.value ?? 0) + 1e-6) return "More than you supplied";
      if (supMode === "withdraw" && A > pro.cash) return "Pool cash is lent out right now";
    }
    return null;
  })();

  const go = async () => {
    if (!v.owner || !pro.lend || !row || problem) return;
    const lend = pro.lend, m = row.dep, me = v.owner;
    if (mode === "borrow") {
      const ixs = [...(row.loan ? [] : lend.openLoan(me, m)), ...(L > 0 ? [lend.addCollateral(me, m, raw8(L))] : []), ...(A > 0 ? lend.borrow(me, m, raw6(A)) : [])];
      const ok = await send.run(A > 0 ? `Borrow ${usd(A)}` : `Lock ${units(L, 4)} d${x}`, x, ixs, () => ({
        symbol: x, badge: "d", title: A > 0 ? "USDC borrowed" : "Coupons locked",
        lines: [["Locked now", `${units(colAfter, 4)} d${x}`], ["Borrowed", usd(A)], ["Debt", usd(debtAfter)], ["Health", healthAfter ? healthAfter.toFixed(2) : "No debt"], ["Dividends", "Repay this loan automatically"]],
      }));
      if (ok) { setLock(""); setAmt(""); }
    } else if (mode === "repay") {
      const all = A >= row.debt - 1e-6;
      // repaying slightly above the debt clears interest accrued while the transaction lands; the program only takes what is owed
      const pay = all ? Math.min(pro.usdc, row.debt * 1.0005 + 0.01) : A;
      const ok = await send.run(`Repay ${usd(A)}`, x, [lend.repay(me, row.loan!.address, raw6(pay))], () => ({
        symbol: x, badge: "d", title: all ? "Loan repaid" : "Repayment sent", lines: [["Repaid", usd(Math.min(A, row.debt))], ["Debt left", usd(all ? 0 : row.debt - A)], ["Coupons locked", `${units(row.collateral, 4)} d${x}`]],
      }));
      if (ok) setAmt("");
    } else if (mode === "collateral") {
      const ixs = colMode === "add" ? [...(row.loan ? [] : lend.openLoan(me, m)), lend.addCollateral(me, m, raw8(L))] : lend.withdrawCollateral(me, m, raw8(L));
      const ok = await send.run(`${colMode === "add" ? "Lock" : "Unlock"} ${units(L, 4)} d${x}`, x, ixs, () => ({
        symbol: x, badge: "d", title: colMode === "add" ? "Coupons locked" : "Coupons unlocked", lines: [["Locked now", `${units(colAfter, 4)} d${x}`], ["Health", healthAfter ? healthAfter.toFixed(2) : "No debt"]],
      }));
      if (ok) setLock("");
    } else {
      const nav = pro.cash + pro.debt;
      const shares = supMode === "withdraw" && pro.config && nav > 0 ? (A >= (pro.lender?.value ?? 0) - 1e-6 ? pro.lender!.shares : BigInt(Math.floor((A / nav) * Number(pro.config.shares)))) : 0n;
      const ixs = supMode === "deposit" ? [lend.deposit(me, raw6(A))] : lend.withdraw(me, shares);
      const ok = await send.run(supMode === "deposit" ? `Supply ${usd(A)}` : `Withdraw ${usd(A)}`, x, ixs, () => ({
        symbol: "USDC", title: supMode === "deposit" ? "USDC supplied" : "USDC withdrawn", lines: [["Amount", usd(A)], ["Supply APR now", pct(pro.supplyApr, 2)], ["Pool utilization", pct(pro.util, 1)]],
      }));
      if (ok) setAmt("");
    }
  };

  const cta = !v.owner ? "Connect wallet" : problem ?? (mode === "borrow" ? (A > 0 ? `Borrow ${usd(A)}` : `Lock ${units(L, 4)} d${x}`) : mode === "repay" ? `Repay ${usd(A)}` : mode === "collateral" ? `${colMode === "add" ? "Lock" : "Unlock"} d${x}` : supMode === "deposit" ? `Supply ${usd(A)}` : `Withdraw ${usd(A)}`);
  const busy = send.tx.state === "signing" || send.tx.state === "confirming";

  return (
    <div className="pb-10 md:pb-0">
      <PageHead kicker="Borrow" title="Borrow USDC" accent="against your coupons." sub="Lock dividend coupons, borrow USDC, keep the upside. Every dividend the coupons earn is claimed and sold on chain to pay the loan down." right={<Link href="/app/alerts" className="text-xs text-lime hover:underline">Health alerts →</Link>} />
      <div className="mt-4 grid grid-cols-3 gap-2 sm:mt-6">
        {[["Pool liquidity", usd(pro.cash, 0)], ["Borrowed", usd(pro.debt, 0)], ["Utilization", pct(pro.util, 1)]].map(([k, val]) => (
          <div key={k} className="min-w-0 rounded-2xl bg-surface-2 px-3 py-2.5"><div className="truncate text-[11px] text-dim">{k}</div><div className="num mt-0.5 truncate text-[15px] text-ink">{pro.ready ? val : "Loading"}</div></div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-dim">
        <span>Borrow APR <span className="num text-ink">{pro.ready ? pct(pro.borrowApr, 2) : "Loading"}</span></span>
        <span>Supply APR <span className="num text-ink">{pro.ready ? pct(pro.supplyApr, 2) : "Loading"}</span></span>
        <span>Max LTV <span className="num text-ink">{pct(ltv, 0)}</span></span>
        <span>Liquidation at <span className="num text-ink">{pct(liqT, 0)}</span></span>
      </div>
      {pro.err && <div className="mt-3 rounded-xl bg-warn/10 px-3 py-2 text-xs text-warn">{pro.err}</div>}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.05fr_1fr] lg:gap-5">
        <div className="card min-w-0 rounded-[28px] p-4 sm:p-7">
          <Seg options={[["borrow", "Borrow"], ["repay", "Repay"], ["collateral", "Collateral"], ["supply", "Supply"]]} value={mode} onChange={(m) => { setMode(m); setAmt(""); setLock(""); }} />
          {mode !== "supply" && <div className="mt-3.5 sm:mt-5"><TickerChips markets={listed} value={x} onChange={setX} /></div>}
          <div className="mt-3.5 space-y-2.5 sm:mt-5">
            {mode === "borrow" && <>
              <AmountField label={`Lock d${x} coupons`} value={lock} onChange={setLock} max={row?.wallet.d ?? 0} suffix={`d${x}`} />
              <AmountField label="Borrow USDC" value={amt} onChange={setAmt} max={maxBorrowNow} suffix="USDC" />
              {row && row.wallet.d === 0 && !row.collateral && <p className="px-1 text-xs text-dim">No d{x} in this wallet. <Link href={`/app/split?x=${x}`} className="text-lime hover:underline">Split {x}</Link> or <Link href={`/app/trade?x=${x}`} className="text-lime hover:underline">buy coupons</Link> first.</p>}
            </>}
            {mode === "repay" && <AmountField label="Repay USDC" value={amt} onChange={setAmt} max={Math.min(row?.debt ?? 0, pro.usdc)} suffix="USDC" />}
            {mode === "collateral" && <>
              <div className="flex justify-center"><Seg options={[["add", "Lock more"], ["withdraw", "Unlock"]]} value={colMode} onChange={(m) => { setColMode(m); setLock(""); }} /></div>
              <AmountField label={colMode === "add" ? `Lock d${x}` : `Unlock d${x}`} value={lock} onChange={setLock} max={colMode === "add" ? row?.wallet.d ?? 0 : maxWithdraw} suffix={`d${x}`} />
            </>}
            {mode === "supply" && <>
              <div className="flex justify-center"><Seg options={[["deposit", "Supply"], ["withdraw", "Withdraw"]]} value={supMode} onChange={(m) => { setSupMode(m); setAmt(""); }} /></div>
              <AmountField label={supMode === "deposit" ? "Supply USDC" : "Withdraw USDC"} value={amt} onChange={setAmt} max={supMode === "deposit" ? pro.usdc : Math.min(pro.lender?.value ?? 0, pro.cash)} suffix="USDC" />
            </>}
          </div>
          <div className="mt-3.5 divide-y divide-line border-t border-line sm:mt-5">
            {mode === "supply" ? <>
              <Row k="Supply APR (from borrowers, live)" v={pct(pro.supplyApr, 2)} accent />
              <Row k="Your supply" v={usd(pro.lender?.value ?? 0)} />
              <Row k="Earned so far" v={pro.lender ? usd(Math.max(0, pro.lender.value - pro.lender.basis)) : usd(0)} />
              <Row k="Withdrawable now (pool cash)" v={usd(pro.cash)} />
            </> : <>
              <Row k={<span className="inline-flex items-center gap-1">{`d${x} price`}<Info title="How coupons are priced" size={13}><p>The lowest of the coupon pool price, a risk price that follows it by at most 10% an hour, and a cap of {row?.oracle ? pct(row.oracle.capBps / 10_000, 1) : "a few percent"} of {x}&apos;s Pyth price. The whole market can also borrow against no more than the coupon pool&apos;s USDC depth.</p></Info></span>} v={px ? usd(px, 4) : "Unavailable"} />
              {row?.oracle && row.oracle.x > 0 && <Row k={`${x} Pyth price`} v={<span>{usd(row.oracle.x)} <span className="text-dim">· cap {usd(row.oracle.capD, 4)}</span></span>} />}
              {row?.oracle?.blocked && <div className="rounded-[12px] bg-[color:var(--warn-bg,rgba(255,170,0,0.12))] px-3 py-2 text-[12px] text-ink">{row.oracle.blocked}</div>}
              <Row k="Locked after" v={`${units(Math.max(0, colAfter), 4)} d${x} · ${usd(Math.max(0, colAfter) * px)}`} />
              <Row k="Debt after" v={usd(debtAfter)} />
              <Row k={<span className="inline-flex items-center gap-1">Health after<Info title="Health" size={13}><p>Locked coupons at the risk price times the {pct(liqT, 0)} liquidation threshold, divided by the debt. Below 1.00 a liquidator can repay up to half the debt and take coupons at a bonus.</p></Info></span> as unknown as string} v={<span className={healthTone(healthAfter)}>{healthAfter ? healthAfter.toFixed(2) : "No debt"}</span>} />
              <Row k={`Liquidation d${x} price`} v={liqAfter ? usd(liqAfter, 4) : "No debt"} />
              <Row k="Borrow APR after" v={pct(aprAfter, 2)} accent />
            </>}
          </div>
          <div className="mt-4 sm:mt-6">
            {!v.owner ? <button onClick={() => setVisible(true)} className="btn btn-lime h-[56px] w-full rounded-full text-[16px]">Connect wallet</button>
              : <button data-tap="borrow-submit" disabled={!!problem || busy} onClick={go} className="btn btn-lime h-[56px] w-full rounded-full text-[16px]">{busy ? "Waiting for wallet…" : cta}</button>}
          </div>
          <div className="mt-3 space-y-2.5 sm:mt-4"><GasNote sol={v.sol} /><TestNote>Loans settle on Solana devnet with coupon_lend. Coupons are priced from the pools inside a Pyth cap on the stock price, with a risk price that moves at most 10% an hour so one trade cannot force a liquidation or inflate a borrow limit.</TestNote></div>
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <LoanCard row={row} x={x} div={div} apr={pro.borrowApr} liqT={liqT} />
          <AllLoans rows={pro.rows} current={x} onPick={(s) => { setX(s); setMode("repay"); }} />
          <div className="card p-4 text-[12px] leading-relaxed text-dim sm:p-6">
            <div className="mb-1.5 text-[14px] font-semibold text-ink">How the dividends repay you</div>
            <ol className="list-decimal space-y-1 pl-4">
              <li>When {x} pays, a keeper calls <span className="num text-ink">harvest</span>: coupon_vault claims the income of your locked coupons and splits it into share and coupon.</li>
              <li><span className="num text-ink">sell_income</span> sells both through the 0.30% pools, never below 97% of the pool price, and pays down your debt. Anything above the debt goes to your wallet.</li>
              <li>Anyone can run both steps; they never move your locked coupons.</li>
            </ol>
            <a href={explorerAddr(PRO.lend)} target="_blank" rel="noreferrer" className="mt-2 inline-block text-lime hover:underline">coupon_lend program ↗</a>
          </div>
        </div>
      </div>
      <TxModal tx={send.tx} onClose={send.close} />
    </div>
  );
}

function LoanCard({ row, x, div, apr, liqT }: { row?: LendRow; x: string; div: ReturnType<typeof dividendInfo> | null; apr: number; liqT: number }) {
  const sched = useMemo(() => {
    if (!row || !div?.next || !row.debt || !div.price) return [];
    const out: { at: number; kind: string; income: number; debt: number }[] = [];
    let debt = row.debt;
    let at = div.next.at;
    const step = (div.cadenceDays ?? 90) * 86_400_000;
    const pctStep = div.next.pct ?? (div.events.length ? div.events.slice(-4).reduce((a, e) => a + e.pct, 0) / Math.min(4, div.events.length) : 0);
    let last = Date.now();
    for (let i = 0; i < 6 && debt > 0.005; i++) {
      debt += (debt * apr * (at - last)) / (365 * 86_400_000);
      // income of the locked coupons at today's price, less the 0.30% pool fee on the sale
      const income = row.collateral * pctStep * div.price * 0.997;
      debt = Math.max(0, debt - income);
      out.push({ at, kind: i === 0 ? div.next.kind : "estimated", income, debt });
      last = at; at += step;
    }
    return out;
  }, [row, div, apr]);
  const h = row?.health ?? null;
  return (
    <div className="card relative min-w-0 overflow-hidden p-4 sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-[14px] font-semibold text-ink"><TokenDot m={{ x, under: x, hue: "#333333" }} size={26} badge="d" />Your d{x} loan</div>
        {row?.loan && <a href={explorerAddr(row.loan.address.toBase58())} target="_blank" rel="noreferrer" className="text-[11px] text-dim hover:text-lime">Loan account ↗</a>}
      </div>
      {!row?.loan ? <p className="mt-3 text-[13px] text-dim">No loan on d{x} yet. Lock coupons and borrow from the left.</p> : <>
        <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
          {[["Locked", `${units(row.collateral, 4)}`, `d${x}`], ["Debt", usd(row.debt), "USDC"], ["Health", h ? h.toFixed(2) : "No debt", h ? (h < 1 ? "Liquidatable" : h < 1.1 ? "At risk" : "Safe") : "No debt"]].map(([k, val, sub]) => (
            <div key={k} className="min-w-0 rounded-[18px] bg-surface-2 p-3 sm:p-4"><div className="text-xs text-dim">{k}</div><motion.div key={val} initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className={`num mt-1.5 truncate text-lg ${k === "Health" ? healthTone(h) : "text-ink"}`}>{val}</motion.div><div className="num text-[11px] text-faint">{sub}</div></div>
          ))}
        </div>
        {h != null && <div className="mt-3"><div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3"><div className={`h-full rounded-full ${h < 1.1 ? "bg-down" : h < 1.4 ? "bg-warn" : "bg-up"}`} style={{ width: `${Math.min(100, (h / 2) * 100)}%` }} /></div><div className="num mt-1 flex justify-between text-[10px] text-faint"><span>1.00 liquidation</span><span>Liquidation d{x} {row.liqPx ? usd(row.liqPx, 4) : "No debt"}</span></div></div>}
        <div className="mt-3 divide-y divide-line border-t border-line">
          <Row k="Repaid by dividends" v={usd(Number(row.loan.repaidIncome) / 1e6)} accent />
          <Row k="Income harvested" v={`${units(Number(row.loan.harvestedX) / 1e8, 6)} ${x}`} />
          <Row k="Borrowed in total" v={usd(Number(row.loan.borrowed) / 1e6)} />
          <Row k="Can still borrow" v={usd(row.maxBorrow)} />
          <Row k="Liquidation threshold" v={pct(liqT, 0)} />
          {(row.escrow.p > 0 || row.escrow.x > 0 || row.escrow.d > row.collateral + 1e-9) && <Row k="Income waiting to be sold" v={`${units(row.escrow.p, 4)} p${x} · ${units(Math.max(0, row.escrow.d - row.collateral), 4)} d${x}`} />}
        </div>
        {sched.length > 0 && (
          <div className="mt-4">
            <div className="mb-1.5 flex items-center gap-1 text-[13px] font-semibold text-ink">Estimated repay schedule<Info title="Estimate" size={13}><p>Projected from {x}&apos;s own dividend cadence and its last payouts at today&apos;s price, with interest at today&apos;s {pct(apr, 2)} APR. Real payouts, prices and rates will differ.</p></Info></div>
            <div className="num space-y-1 text-[12px]">
              {sched.map((r) => (
                <div key={r.at} className="grid grid-cols-[1fr_auto_auto] gap-3 rounded-lg bg-surface-2 px-3 py-1.5">
                  <span className="text-dim">{fmtDate(r.at)} <span className="text-faint">{r.kind === "scheduled" ? "scheduled" : "est."}</span></span>
                  <span className="text-up">−{usd(r.income)}</span>
                  <span className="w-24 text-right text-ink">{r.debt <= 0.005 ? "Paid off" : usd(r.debt)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </>}
    </div>
  );
}

function AllLoans({ rows, current, onPick }: { rows: LendRow[]; current: string; onPick: (s: string) => void }) {
  const mine = rows.filter((r) => r.loan && (r.collateral > 0 || r.debt > 0));
  if (!mine.length) return null;
  return (
    <div className="card p-4 sm:p-6">
      <div className="mb-2 text-[14px] font-semibold text-ink">All your loans</div>
      <div className="space-y-1">
        {mine.map((r) => (
          <button key={r.symbol} onClick={() => onPick(r.symbol)} className={`num grid w-full grid-cols-[1fr_auto_auto] items-center gap-3 rounded-xl px-3 py-2 text-left text-[12px] hover:bg-surface-2 ${r.symbol === current ? "bg-surface-2" : ""}`}>
            <span className="text-ink">d{r.symbol} · {units(r.collateral, 3)}</span>
            <span className="text-dim">{usd(r.debt)}</span>
            <span className={`w-12 text-right ${healthTone(r.health)}`}>{r.health ? r.health.toFixed(2) : "No debt"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function BorrowDesk() {
  return <Suspense fallback={null}><Inner /></Suspense>;
}
