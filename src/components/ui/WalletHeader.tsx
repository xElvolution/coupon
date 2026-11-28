"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { openAccount } from "@/components/app/AppShell";
import { openDeposit } from "@/components/app/DepositSheet";
import { short } from "@/lib/format";

const ACTIONS: { label: string; href: string | null; d: string; note?: string }[] = [
  { label: "Deposit", href: "#deposit", d: "M12 4v12M6 10l6 6 6-6M5 20h14" },
  { label: "Withdraw", href: null, d: "M12 20V8M6 14l6-6 6 6M5 4h14", note: "Withdrawals open with the COUPON wallet" },
  { label: "Transfer", href: null, d: "M7 7h13l-3-3M17 17H4l3 3", note: "Coming soon" },
  { label: "Convert", href: "/app/trade", d: "M4 9h12l-3-3M20 15H8l3 3" },
  { label: "Earn", href: null, d: "M12 3v18M5 8h11a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h11", note: "Coming soon" },
];

export function WalletHeader({ total, cash, rows, address, mode }: { total: number; cash: number; rows: [string, number, string][]; address: string | null; mode: "wallet" | "burner" }) {
  const [hide, setHide] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { setHide(localStorage.getItem("coupon.hide") === "1"); }, []);
  const flip = () => { const n = !hide; setHide(n); localStorage.setItem("coupon.hide", n ? "1" : "0"); };
  const money = (n: number) => (hide ? "••••••" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <motion.div initial={{ rotateX: 8, opacity: 0 }} animate={{ rotateX: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 24 }} className="relative overflow-hidden rounded-[22px] border border-line-2 p-5" style={{ background: "radial-gradient(120% 120% at 100% 0%, rgba(169, 150, 255,.18), transparent 50%), radial-gradient(90% 90% at 0% 100%, rgba(122,184,255,.12), transparent 60%), linear-gradient(160deg,#121820,#0a0d11)" }}>
        <svg className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 opacity-[0.12]" viewBox="0 0 200 200" fill="none" stroke="#A996FF">{Array.from({ length: 9 }).map((_, i) => <circle key={i} cx="100" cy="100" r={20 + i * 10} />)}</svg>
        <div className="relative flex items-center justify-between">
          <button onClick={openAccount} className="flex items-center gap-2 text-[12px] text-dim hover:text-ink">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-lime text-[11px] font-black text-bg">{address ? address.slice(0, 1) : "C"}</span>
            <span className="num">{address ? short(address) : "No wallet yet"}</span>
            <span className="rounded-full border border-line-2 px-1.5 text-[9.5px]">{mode === "burner" ? "one tap" : "wallet"}</span>
          </button>
          <span className="text-[11px] font-semibold tracking-[0.2em] text-lime/80">COUPON</span>
        </div>
        <button onClick={flip} className="relative mt-6 flex items-center gap-1.5 text-[12px] text-dim">Total balance <span className="text-faint">{hide ? "show" : "hide"}</span></button>
        <div className="num relative mt-1 text-[34px] font-semibold leading-none tracking-tight text-ink">{money(total)}</div>
        <div className="num relative mt-2 text-[12px] text-dim">Cash {money(cash)}</div>
        <div className="relative mt-5 flex justify-between">
          {ACTIONS.map((a) => {
            const icon = <span className="grid h-11 w-11 place-items-center rounded-full bg-ink/95 text-bg"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={a.d} /></svg></span>;
            return a.href === "#deposit" ? (
              <button key={a.label} onClick={openDeposit} className="flex flex-col items-center gap-1.5 text-[11px] text-ink active:scale-95">{icon}{a.label}</button>
            ) : a.href ? (
              <Link key={a.label} href={a.href} className="flex flex-col items-center gap-1.5 text-[11px] text-ink active:scale-95">{icon}{a.label}</Link>
            ) : (
              <button key={a.label} onClick={() => { setNote(a.note ?? null); setTimeout(() => setNote(null), 2200); }} className="flex flex-col items-center gap-1.5 text-[11px] text-dim">{icon}{a.label}</button>
            );
          })}
        </div>
        {note && <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="relative mt-3 rounded-lg bg-bg/70 px-3 py-2 text-center text-[11.5px] text-dim">{note}</motion.div>}
      </motion.div>
      <div className="panel divide-y divide-line">
        {rows.map(([k, v, sub]) => (
          <div key={k} className="flex items-center justify-between px-4 py-3.5">
            <div><div className="text-[13.5px] text-ink">{k}</div><div className="text-[11px] text-faint">{sub}</div></div>
            <div className="num text-[15px] text-ink">{money(v)}</div>
          </div>
        ))}
        <button onClick={openDeposit} className="flex w-full items-center justify-between px-4 py-3.5 text-[13px] text-lime hover:bg-surface-2/60">Deposit<span>›</span></button>
      </div>
    </div>
  );
}
