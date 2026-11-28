"use client";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { PublicKey } from "@solana/web3.js";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { GasNote, TokenDot, TxModal } from "@/components/app/ui";
import Icon3D from "@/components/v3/Icon3D";
import { Fact, Info, Sheet } from "@/components/v3/ui";
import { units, short } from "@/lib/format";
import { FAUCET_COOLDOWN, FAUCET_USDC, FAUCET_X, USDC_DECIMALS, X_DECIMALS, fromRaw } from "@/lib/vault/sdk";
import { explorerAddr } from "@/lib/vault/deployment";

const left = (last: number | null | undefined, now: number) => (last ? Math.max(0, last + FAUCET_COOLDOWN - now) : 0);
const mmss = (s: number) => `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;

export default function FaucetPage() {
  const v = useVault();
  const { get } = useMarkets();
  const { setVisible } = useWalletModal();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => { const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(t); }, []);
  const busy = v.tx.state === "signing" || v.tx.state === "confirming";

  const claim = async (symbol: string) => {
    if (!v.vault || !v.owner) return;
    if (symbol === "USDC") {
      await v.run("Claim 1,000 test USDC", v.vault.faucet(v.owner, v.vault.usdc), (sig) => ({ action: "faucet", symbol, sig, at: Date.now(), title: "Faucet paid", lines: [["Token", "Test USDC · devnet"], ["Received", `${units(FAUCET_USDC, 2)} USDC`]] }));
      return;
    }
    const cm = v.markets[symbol];
    if (!cm) return;
    const k = v.vault.keys(cm.dep);
    await v.run(`Claim ${FAUCET_X} test ${symbol}`, v.vault.faucet(v.owner, k.x), (sig) => ({ action: "faucet", symbol, sig, at: Date.now(), title: "Faucet paid", lines: [["Token", `Test ${symbol} · devnet`], ["Multiplier (mirrors mainnet)", cm.multiplier?.toFixed(9) ?? "not read"], ["Received", `${units(FAUCET_X, 2)} ${symbol}`]] }));
  };

  const tokens = [
    { symbol: "USDC", name: "Test USDC", mint: v.vault?.usdc.toBase58(), bal: fromRaw(v.usdc, USDC_DECIMALS), amount: FAUCET_USDC, mult: null as number | null },
    ...(v.vault?.dep.markets ?? []).map((d) => ({ symbol: d.symbol, name: get(d.symbol)?.name ?? d.symbol, mint: d.xMint, bal: fromRaw(v.positions[d.symbol]?.x ?? 0n, X_DECIMALS), amount: FAUCET_X, mult: v.markets[d.symbol]?.multiplier ?? d.multiplier })),
  ];

  const [detail, setDetail] = useState<string | null>(null);
  const dt = tokens.find((t) => t.symbol === detail);

  return (
    <div className="mx-auto max-w-[560px]">
      <div className="flex flex-col items-center text-center">
        <Icon3D name="drop" size={88} mode="auto" float />
        <h1 className="mt-3 flex items-center gap-1 text-[26px] font-semibold tracking-tight text-ink sm:text-[30px]">
          Test funds
          <Info title="Test funds">
            <p>Claim test xStocks and test USDC to try every flow. One claim per token per hour.</p>
            <p>Each test xStock mirrors the real stock&apos;s dividend multiplier from mainnet.</p>
            <p>Need a wallet? Phantom or Solflare with devnet on (Phantom: Settings, Developer settings, Testnet mode).</p>
          </Info>
        </h1>
        <p className="mt-1 text-[13px] text-dim">Free on devnet</p>
        {v.owner ? (
          <a href={explorerAddr(v.owner.toBase58())} target="_blank" rel="noreferrer" className="glass fig mt-4 inline-flex h-10 items-center gap-2 rounded-full px-4 text-[12.5px] text-ink hover:text-lime">
            <span className="h-1.5 w-1.5 rounded-full bg-up" />{short(v.owner.toBase58(), 4, 4)}
            <span className="text-faint">·</span><span className="text-dim">{v.sol != null ? units(v.sol, 3) : "·"} SOL</span>
          </a>
        ) : (
          <button onClick={() => setVisible(true)} className="btn btn-lime mt-4 h-11 rounded-full px-6 text-[13px]">Connect wallet</button>
        )}
      </div>
      <div className="mt-4"><GasNote sol={v.sol} /></div>

      <div className="glass mt-6 rounded-[26px] p-1.5 sm:p-2">
        {tokens.map((t, i) => {
          const last = v.drips[t.symbol];
          const wait = left(last, now);
          const m = get(t.symbol);
          const noMarket = t.symbol !== "USDC" && !v.markets[t.symbol]?.exists;
          return (
            <motion.div key={t.symbol} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }} className="flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-white/[0.03]">
              <button onClick={() => setDetail(t.symbol)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                {m ? <TokenDot m={m} size={38} /> : <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full bg-[#2775CA] text-[13px] font-bold text-white">$</span>}
                <span className="min-w-0">
                  <span className="block text-[14.5px] font-semibold text-ink">{t.symbol === "USDC" ? "USDC" : m?.under ?? t.symbol}</span>
                  <span className="fig block text-[12px] text-faint">{v.owner ? units(t.bal, 2) : "0.00"} held</span>
                </span>
              </button>
              {!v.owner ? (
                <span className="fig grid h-10 shrink-0 place-items-center rounded-full bg-white/[0.05] px-4 text-[12.5px] font-semibold text-faint">+{units(t.amount, 0)}</span>
              ) : (
                <button disabled={busy || wait > 0 || noMarket || !v.deployed} onClick={() => claim(t.symbol)} className="btn btn-lime fig h-10 shrink-0 rounded-full px-4 text-[12.5px] disabled:opacity-50">
                  {wait > 0 ? mmss(wait) : `+${units(t.amount, 0)}`}
                </button>
              )}
            </motion.div>
          );
        })}
      </div>

      <Sheet open={!!dt} onClose={() => setDetail(null)} title={dt ? `${dt.symbol} details` : ""}>
        {dt && (
          <div className="text-[13px]">
            <Fact k="Name" v={dt.name} />
            <Fact k="Per claim" v={`${units(dt.amount, 0)} ${dt.symbol}`} />
            {dt.mult != null && <Fact k="Test multiplier" v={<span className="text-lime">{dt.mult.toFixed(6)}</span>} />}
            {get(dt.symbol)?.multiplier != null && <Fact k="Mainnet multiplier" v={get(dt.symbol)!.multiplier!.toFixed(6)} />}
            {dt.mint && <Fact k="Mint" v={<a href={explorerAddr(dt.mint)} target="_blank" rel="noreferrer" className="hover:text-lime">{short(dt.mint, 4, 4)} ↗</a>} />}
            <p className="mt-3 text-[12px] leading-relaxed text-faint">Token-2022 mint on devnet. Its ScaledUiAmount multiplier was set to the mainnet value at deploy.</p>
          </div>
        )}
      </Sheet>
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}
