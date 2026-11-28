"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { TokenDot, TxModal } from "@/components/app/ui";
import { units, short } from "@/lib/format";
import { FAUCET_COOLDOWN, FAUCET_USDC, FAUCET_X, USDC_DECIMALS, X_DECIMALS, fromRaw } from "@/lib/vault/sdk";
import { FAUCET_ENABLED } from "@/lib/network";

export const openDeposit = () => window.dispatchEvent(new Event("coupon:deposit"));

const left = (last: number | null | undefined, now: number) => (last ? Math.max(0, last + FAUCET_COOLDOWN - now) : 0);
const mmss = (s: number) => `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;

/** Deposit: your address to receive funds, and (off mainnet) one tap asset claims */
export default function DepositSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const v = useVault();
  const path = usePathname();
  // these pages already render the transaction modal
  const ownModal = !["/app/trade", "/app/split", "/app/portfolio"].includes(path);
  const { get } = useMarkets();
  const { setVisible } = useWalletModal();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [copied, setCopied] = useState(false);
  const [assets, setAssets] = useState(false);
  useEffect(() => { if (!open) return; const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(t); }, [open]);
  useEffect(() => { if (!open) setAssets(false); }, [open]);
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";
  const addr = v.owner?.toBase58() ?? null;

  const claim = async (symbol: string) => {
    if (!v.vault || !v.owner) return;
    if (symbol === "USDC") {
      await v.run(`Get ${units(FAUCET_USDC, 0)} USDC`, v.vault.faucet(v.owner, v.vault.usdc), (sig) => ({ action: "faucet", symbol, sig, at: Date.now(), title: "Assets added", lines: [["Received", `${units(FAUCET_USDC, 2)} USDC`]] }));
      return;
    }
    const cm = v.markets[symbol];
    if (!cm) return;
    const k = v.vault.keys(cm.dep);
    await v.run(`Get ${FAUCET_X} ${symbol}`, v.vault.faucet(v.owner, k.x), (sig) => ({ action: "faucet", symbol, sig, at: Date.now(), title: "Assets added", lines: [["Received", `${units(FAUCET_X, 2)} ${symbol}`]] }));
  };

  const tokens = [
    { symbol: "USDC", bal: fromRaw(v.usdc, USDC_DECIMALS), amount: FAUCET_USDC },
    ...(v.vault?.dep.markets ?? []).map((d) => ({ symbol: d.symbol, bal: fromRaw(v.positions[d.symbol]?.x ?? 0n, X_DECIMALS), amount: FAUCET_X })),
  ];

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={onClose}>
            <motion.div role="dialog" aria-label="Deposit" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 34 }} onClick={(e) => e.stopPropagation()} className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-[22px] border border-line-2 bg-surface p-5 pb-[calc(20px+env(safe-area-inset-bottom))] sm:rounded-[22px]">
              <div className="flex items-center justify-between">
                <div className="text-[18px] font-semibold text-ink">{assets ? "Get assets" : "Deposit"}</div>
                <button onClick={assets ? () => setAssets(false) : onClose} aria-label={assets ? "Back" : "Close"} className="grid h-10 w-10 place-items-center rounded-full border border-line-2 text-dim hover:text-ink">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">{assets ? <path d="M15 6l-6 6 6 6" /> : <path d="M6 6l12 12M18 6L6 18" />}</svg>
                </button>
              </div>

              {!assets ? (
                <div className="mt-4 space-y-3">
                  <button onClick={() => { if (!addr) { onClose(); setVisible(true); return; } navigator.clipboard?.writeText(addr).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line-2 bg-bg/60 p-4 text-left hover:border-lime/40">
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-ink">Send USDC or xStocks to your wallet</div>
                      <div className={`mt-1 text-[12px] text-dim ${addr ? "num" : ""}`}>{addr ? short(addr, 6, 6) : "Connect a wallet to see your address"}</div>
                    </div>
                    <span className="shrink-0 rounded-full bg-surface-3 px-3 py-1.5 text-[12px] font-semibold text-ink">{!addr ? "Connect" : copied ? "Copied" : "Copy"}</span>
                  </button>
                  {FAUCET_ENABLED && (
                    <button onClick={() => { if (!addr) { onClose(); setVisible(true); return; } setAssets(true); }} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-lime/30 bg-lime/[0.06] p-4 text-left hover:border-lime/60">
                      <div>
                        <div className="text-[14px] font-semibold text-ink">Get assets</div>
                        <div className="mt-1 text-[12px] text-dim">Free USDC and xStocks to start trading</div>
                      </div>
                      <span className="text-lime">›</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-4 divide-y divide-line rounded-2xl border border-line-2">
                  {tokens.map((t) => {
                    const wait = left(v.drips[t.symbol], now);
                    const m = get(t.symbol);
                    const noMarket = t.symbol !== "USDC" && !v.markets[t.symbol]?.exists;
                    return (
                      <div key={t.symbol} className="flex items-center justify-between gap-3 p-3.5">
                        <div className="flex min-w-0 items-center gap-3">
                          {m ? <TokenDot m={m} size={36} /> : <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-full border border-lime/40 bg-lime/10 text-[9px] text-lime">USDC</span>}
                          <div className="min-w-0"><div className="num text-[14px] text-ink">{t.symbol}</div><div className="num text-[11.5px] text-dim">{units(t.bal, 2)} held</div></div>
                        </div>
                        <button disabled={busy || wait > 0 || noMarket || !v.deployed} onClick={() => claim(t.symbol)} className="btn btn-lime h-11 shrink-0 px-4 text-[13px]">
                          {wait > 0 ? mmss(wait) : `Get ${units(t.amount, 0)}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {ownModal && <TxModal tx={v.tx} onClose={v.closeTx} />}
    </>
  );
}
