"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { useMarkets } from "@/components/useMarkets";
import { useVault, posOf } from "@/components/useVault";
import { ActionButton } from "@/components/app/ActionButton";
import TradeTabs from "@/components/ui/TradeTabs";
import { GasNote, TickerChips, TxModal } from "@/components/app/ui";
import Icon3D from "@/components/v3/Icon3D";
import { Fact, Info, Segment } from "@/components/v3/ui";
import { units, pct } from "@/lib/format";
import { X_DECIMALS, fromRaw, shareValue, toRaw } from "@/lib/vault/sdk";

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

  const cta = n <= 0 ? "Enter an amount" : v.owner && n > max + 1e-9 ? (mode === "split" && xBal === 0 ? `Get test ${x} from the faucet` : "Not enough balance") : mode === "split" ? `Split ${units(n, 2)} ${x}` : `Recombine into ${x}`;
  const btn = (cls = "") => <ActionButton className={cls} label={cta} connectLabel="Connect wallet" disabled={bad} onClick={go} />;
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  return (
    <div>
      <TradeTabs />
      <div className="mx-auto max-w-[480px]">
        <Segment id="sp-mode" value={mode} onChange={(k) => { setMode(k); setAmt(""); }} items={[["split", "Split"], ["redeem", "Recombine"]] as const} className="mb-1" />
        <div className="mb-4 flex items-center justify-center gap-1 text-[12.5px] text-dim">
          {mode === "split" ? "One stock in, two parts out" : "Two parts back into one stock"}
          <Info title="Split">
            <p>Split one stock into a <span className="text-ink">price share</span> that follows the stock and a <span className="text-lime">dividend coupon</span> that collects its dividends for 12 months.</p>
            <p>Keep one, sell the other, or put them back together any time.</p>
            <p>When {m?.under ?? x} pays, the stock gets a little more stock per token. COUPON sends that extra to the coupon holder. Tap Claim to collect.</p>
            <div className="text-[12.5px]">
              <Fact k="Paid last 12 mo." v={<span className="text-lime">{pct(m?.trailingYield, 3)}</span>} />
              <Fact k="Mint multiplier" v={mult?.toFixed(6) ?? "·"} />
              <Fact k="Vault base" v={mBase?.toFixed(6) ?? "·"} />
            </div>
            <p className="text-[12px] text-faint">Test tokens on Solana devnet that mirror mainnet values.</p>
          </Info>
        </div>
        <TickerChips markets={listed} value={x} onChange={setX} page />

        <div className="glass mt-4 rounded-[28px] p-3 sm:p-4">
          <div className="rounded-[22px] bg-black/30 p-4 ring-1 ring-white/[0.06] focus-within:ring-lime/40">
            <div className="flex items-center justify-between text-[12px] text-dim">
              <span>{mode === "split" ? `Deposit ${x}` : "Return both parts"}</span>
              {v.owner && <button onClick={() => setAmt(String(Math.floor(max * 10000) / 10000))} className="font-semibold text-lime">Max {units(max, 2)}</button>}
            </div>
            <input inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} className="fig mt-2 w-full bg-transparent text-[32px] font-semibold text-ink outline-none placeholder:text-faint" />
          </div>
          <div className="relative my-3 flex justify-center">
            <motion.span animate={{ rotate: mode === "split" ? 0 : 180 }} className="grid h-12 w-12 place-items-center rounded-full bg-black/30 ring-1 ring-white/10"><Icon3D name="split" size={34} mode="auto" /></motion.span>
          </div>
          {mode === "split" ? (
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[20px] bg-white/[0.04] p-4 text-center"><div className="text-[11.5px] text-dim">Price share</div><div className="fig mt-1 truncate text-[22px] font-semibold text-ink">{units(minted, 4)}</div></div>
              <div className="rounded-[20px] bg-lime/[0.08] p-4 text-center ring-1 ring-lime/25"><div className="text-[11.5px] text-lime">Dividend coupon</div><div className="fig mt-1 truncate text-[22px] font-semibold text-lime">{units(minted, 4)}</div></div>
            </div>
          ) : (
            <div className="rounded-[20px] bg-white/[0.04] p-4 text-center"><div className="text-[11.5px] text-dim">You receive</div><div className="fig mt-1 text-[22px] font-semibold text-ink">{units(back, 4)} {x}</div></div>
          )}
          {mode === "split" && n > 0 && m && <div className="mt-3 text-center text-[12px] text-dim">Dividends / 12 mo. Est. <span className="fig text-lime">{units(n * m.trailingYield, 4)} {x}</span></div>}
          <div className="mt-3 space-y-2"><GasNote sol={v.sol} />{btn()}</div>
        </div>

        <div className="glass mt-6 rounded-[28px] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-ink">Your {x}</span>
            <Link href="/app/faucet" className="text-[12px] font-semibold text-lime">Get test {x}</Link>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            {[["Stock", pos.x, "text-ink"], ["Share", pos.p, "text-ink"], ["Coupon", pos.d, "text-lime"]].map(([k, val, c]) => (
              <div key={k as string} className="rounded-2xl bg-black/25 py-3">
                <div className="text-[11px] text-faint">{k as string}</div>
                <motion.div key={String(val)} initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className={`fig mt-1 truncate text-[16px] font-semibold ${c}`}>{v.owner ? units(fromRaw(val as bigint, X_DECIMALS), 2) : "0.00"}</motion.div>
              </div>
            ))}
          </div>
          <div className="perf-line my-4" />
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[11.5px] text-lime">Ready to collect</div>
              <div className="fig mt-0.5 text-[18px] font-semibold text-ink">{v.owner ? units(claimable, 6) : "0.00"} <span className="text-[12px] text-dim">{x}</span></div>
            </div>
            <button onClick={claim} disabled={!v.owner || pos.claimable === 0n || busy} className="btn btn-lime h-11 shrink-0 rounded-full px-6 text-[13px]">Claim</button>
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
