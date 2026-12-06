"use client";
import { Info } from "@/components/v3/ui";
import { openDeposit } from "@/components/app/DepositSheet";
import Sk from "@/components/Sk";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { useMarkets } from "@/components/useMarkets";
import { useVault, posOf } from "@/components/useVault";
import { ActionButton } from "@/components/app/ActionButton";
import TradeTabs from "@/components/ui/TradeTabs";
import { AmountField, GasNote, Row, TestNote, TickerChips, TxModal } from "@/components/app/ui";
import { StrataDepth } from "@/components/brand/Strata";
import { units, pct } from "@/lib/format";
import { X_DECIMALS, fromRaw, shareValue, toRaw } from "@/lib/vault/sdk";
import { CouponTerm } from "@/components/term/CouponTerm";

function SplitInner() {
  const sp = useSearchParams();
  const { data, get } = useMarkets();
  const v = useVault();
  const [x, setX] = useState(sp.get("x") ?? "SPYx");
  const [mode, setMode] = useState<"split" | "redeem">("split");
  const [amt, setAmt] = useState(sp.get("amt") ?? "");
  const m = get(x);
  const cm = v.markets[x];
  const pos = posOf(v, x);
  const listed = (data?.markets ?? []).filter((k) => v.markets[k.x]?.exists || !v.loaded);
  const n = Number(amt) || 0;
  const raw = toRaw(n, X_DECIMALS);
  const mult = cm?.multiplier ?? null;
  const mBase = cm?.mBase ?? null;
  const xBal = fromRaw(pos.x, X_DECIMALS);
  const pairBal = fromRaw(pos.p < pos.d ? pos.p : pos.d, X_DECIMALS);
  const max = mode === "split" ? xBal : pairBal;
  const minted = mult && mBase ? fromRaw(shareValue(raw, mult, mBase), X_DECIMALS) : n;
  const back = mult && mBase ? fromRaw(shareValue(raw, mBase, mult), X_DECIMALS) : n;
  const claimable = fromRaw(pos.claimable, X_DECIMALS);
  const bad = n <= 0 || (!!v.owner && n > max + 1e-9);

  const go = async () => {
    if (!v.vault || !v.owner || bad || !cm) return;
    const dep = cm.dep;
    if (mode === "split") {
      const ok = await v.run(`Split ${units(n, 2)} ${x}`, v.vault.split(v.owner, dep, raw), (sig) => ({
        action: "split", symbol: x, sig, at: Date.now(), title: "Split confirmed",
        lines: [["Deposited", `${units(n, 4)} ${x}`], ["Multiplier recorded", mult?.toFixed(9) ?? "not read"], ["Received", `${units(minted, 4)} p${x} + ${units(minted, 4)} d${x}`]],
      }));
      if (ok) setAmt("");
    } else {
      const ok = await v.run(`Recombine ${units(n, 2)} p${x} + d${x}`, v.vault.recombine(v.owner, dep, raw), (sig) => ({
        action: "recombine", symbol: x, sig, at: Date.now(), title: "Recombined",
        lines: [["Burned", `${units(n, 4)} p${x} + ${units(n, 4)} d${x}`], ["Received", `${units(back, 6)} ${x}`]],
      }));
      if (ok) setAmt("");
    }
  };
  const claim = async () => {
    if (!v.vault || !v.owner || !cm) return;
    await v.run(`Claim d${x} income`, (pos.dAccounts.filter((a) => a.claimable > 0n).length ? pos.dAccounts.filter((a) => a.claimable > 0n) : [{ key: v.vault.ata(v.vault.keys(cm.dep).d, v.owner) }]).flatMap((a, i) => { const ix = v.vault!.claim(v.owner!, cm.dep, a.key); return i === 0 ? [v.vault!.ensureAta(v.owner!, v.vault!.keys(cm.dep).x, v.owner!), ...ix] : ix; }), (sig) => ({
      action: "claim", symbol: x, badge: "d", sig, at: Date.now(), title: "Income claimed",
      lines: [["Coupon", `${units(fromRaw(pos.d, X_DECIMALS), 4)} d${x}`], ["Multiplier now", mult?.toFixed(9) ?? "not read"], ["Received", `${units(claimable, 8)} ${x}`]],
    }));
  };

  const cta = n <= 0 ? "Enter an amount" : v.owner && n > max + 1e-9 ? (mode === "split" && xBal === 0 ? `Get ${x} first` : "Not enough balance") : mode === "split" ? `Split ${units(n, 2)} ${x}` : `Recombine into ${x}`;
  const btn = (cls = "") => <ActionButton className={cls} label={cta} connectLabel="Connect wallet" disabled={bad} onClick={go} />;
  return (
    <div className="pb-10 md:pb-0">
      <TradeTabs />
      <div className="-mt-1 mb-4 flex flex-col items-center gap-2">
        <div className="flex items-center justify-center gap-1 text-[13px] text-dim">One stock, two parts<Info title="How split works" size={15}><p>Split one stock into a price share that follows the stock and a dividend coupon that collects its dividends for 12 months.</p><p>Keep one, sell the other, or put them back together any time.</p></Info></div>
        <div className="flex items-center gap-1.5 text-[13px]" role="group" aria-label="Split or recombine">
          <button type="button" aria-pressed={mode === "split"} onClick={() => setMode("split")} className={`rounded-full px-3 py-1 ${mode === "split" ? "bg-surface-3 font-semibold text-ink" : "text-dim"}`}>Split this stock</button>
          <span className="text-faint" aria-hidden>·</span>
          <button type="button" aria-pressed={mode === "redeem"} onClick={() => setMode("redeem")} className={`rounded-full px-3 py-1 ${mode === "redeem" ? "bg-surface-3 font-semibold text-ink" : "text-dim"}`}>Recombine</button>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:mt-6 lg:grid-cols-[1.05fr_1fr] lg:gap-5">
        <div className="card min-w-0 rounded-[28px] p-4 sm:p-7">
          <div className="sm:mt-0"><TickerChips markets={listed} value={x} onChange={setX} /></div>
          <div className="mt-3.5 sm:mt-5">
            <AmountField label={mode === "split" ? `Deposit ${x}` : `Return p${x} + d${x}`} value={amt} onChange={setAmt} max={max} suffix={mode === "split" ? x : `p+d`} />
          </div>
          <div className="my-2.5 flex justify-center sm:my-4">
            <motion.div animate={{ rotate: mode === "split" ? 0 : 180 }} className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-3 text-xs text-ink sm:h-10 sm:w-10 sm:text-base">↓</motion.div>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {mode === "split" ? (
              <>
                <div className="min-w-0 rounded-[20px] bg-surface-2 p-3.5 sm:p-4"><div className="text-[12.5px] text-dim">Share token</div><div className="num mt-1 truncate text-xl sm:mt-2 sm:text-2xl">{units(minted, 4)}</div><div className="num mt-0.5 text-xs text-dim sm:text-sm">p{x}</div></div>
                <div className="min-w-0 rounded-[20px] bg-surface-2 p-3.5 sm:p-4"><div className="text-[12.5px] text-dim">Dividend token</div><div className="num mt-1 truncate text-xl text-ink sm:mt-2 sm:text-2xl">{units(minted, 4)}</div><div className="num mt-0.5 text-xs text-dim sm:text-sm">d{x}</div></div>
              </>
            ) : (
              <div className="col-span-2 rounded-[20px] bg-surface-2 p-3.5 sm:p-4"><div className="text-[12.5px] text-dim">You receive</div><div className="num mt-1 text-xl sm:mt-2 sm:text-2xl">{units(back, 6)} {x}</div></div>
            )}
          </div>
          <div className="mt-3.5 divide-y divide-line border-t border-line sm:mt-5">
            <Row k="Dividends you'd collect in 12 months (projection)" v={m ? `≈ ${units(n * m.trailingYield, 6)} ${x}` : <Sk />} accent />
            <details className="group py-2 text-xs"><summary className="cursor-pointer list-none text-dim">Technical details <span className="float-right transition-transform group-open:rotate-180">⌄</span></summary>
              <div className="num mt-2 space-y-1 text-faint"><div>Token multiplier: {mult?.toFixed(9) ?? "·"}</div><div>Vault base multiplier: {mBase?.toFixed(9) ?? "·"}</div></div>
            </details>
          </div>
          <div className="mt-4 sm:mt-6">{btn()}</div>
          <div className="mt-3 space-y-2.5 sm:mt-4 sm:space-y-3"><GasNote sol={v.sol} /><TestNote /></div>
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <div className="card relative min-w-0 overflow-hidden p-4 sm:p-7">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 opacity-[0.14]"><StrataDepth height={96} spread={false} /></div>
            <div className="flex items-center justify-between gap-3">
              <div className="text-[14px] font-semibold text-ink">Your {x}</div>
              <button onClick={openDeposit} className="-my-2 inline-flex h-9 items-center text-xs text-lime hover:underline">Deposit →</button>
            </div>
            <div className="mt-3.5 grid grid-cols-3 gap-2 sm:mt-5 sm:gap-3">
              {[[x, pos.x, "text-ink"], [`p${x}`, pos.p, "text-share"], [`d${x}`, pos.d, "text-lime"]].map(([k, val, c]) => (
                <div key={k as string} className="min-w-0 rounded-[18px] bg-surface-2 p-3 sm:p-4">
                  <div className="num truncate text-xs text-dim">{k as string}</div>
                  <motion.div key={String(val)} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className={`num mt-1.5 truncate text-lg sm:mt-2 sm:text-xl ${c}`}>{v.owner ? units(fromRaw(val as bigint, X_DECIMALS), 2) : "0.00"}</motion.div>
                </div>
              ))}
            </div>
            <div className="mt-3.5 flex flex-col gap-2.5 rounded-[20px] bg-surface-2 p-3.5 sm:mt-5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
              <div className="min-w-0">
                <div className="text-[12.5px] text-dim">Dividends ready to collect</div>
                <div className="num mt-1 text-lg text-ink sm:text-xl">{v.owner ? `${units(claimable, 8)} ${x}` : `0.0000 ${x}`}</div>
                <div className="mt-0.5 text-xs text-dim">{pos.snap ? "Since your last claim" : "Starts counting at your first split"}</div>
              </div>
              <button onClick={claim} disabled={!v.owner || pos.claimable === 0n || v.tx.state === "signing" || v.tx.state === "confirming"} className="btn btn-line h-10 shrink-0 px-5 text-xs sm:h-11 sm:text-sm">Claim</button>
            </div>
          </div>
          <div className="card min-w-0 p-4 sm:p-7">
            <div className="text-[13px] text-dim">How d{x} gets paid</div>
            <div className="mt-2 flex items-center gap-1 text-lg font-semibold text-ink sm:mt-3 sm:text-xl">When {m?.under ?? x} pays, coupon holders get it.<Info title="How payouts work" size={15}><p>The stock pays its dividend as a little more stock per token. Stoq sees that onchain and sends the extra to whoever holds the dividend coupon. Tap Claim to collect it.</p></Info></div>
            <div className="mt-3.5 flex items-center justify-between rounded-[16px] bg-surface-2 px-3.5 py-2.5 text-xs sm:mt-5 sm:px-4 sm:py-3 sm:text-sm"><span className="text-dim">Paid over the last 12 months</span><span className="num text-lime">{pct(m?.trailingYield, 3)}</span></div>
            <Link href={`/app/coupons/${x}`} className="mt-2 flex items-center justify-between gap-2 rounded-[16px] bg-surface-2 px-3.5 py-2.5 text-xs sm:px-4 sm:py-3 sm:text-sm"><span className="text-dim">Your coupon</span><span className="min-w-0 truncate text-ink"><CouponTerm symbol={x} short /> <span className="text-lime">›</span></span></Link>
          </div>
        </div>
      </div>
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}

export default function SplitPage() {
  return <Suspense><SplitInner /></Suspense>;
}
