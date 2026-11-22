"use client";
/**
 * Who signs prediction trades: the connected wallet (Phantom etc. on devnet) when there is one,
 * otherwise a one-tap devnet burner funded by the pm-AMM faucet. Both confirm by polling.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Connection, Keypair, PublicKey, Transaction, type TransactionInstruction, type Signer } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { AnchorProvider } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { PM_AMM } from "@/lib/predict/config";
import { sendPolling } from "@/lib/predict/send";
import { getBalances, keypairWallet, loadOrCreateBurner, exportBurner, resetBurner } from "@/lib/predict/burner";

const KEY = "coupon-predict-burner";

export interface Holding { yes: number; no: number }

interface TraderCtx {
  mode: "wallet" | "burner";
  owner: PublicKey | null;
  client: PmAmmClient | null;
  readClient: PmAmmClient;
  connection: Connection;
  sol: number;
  usdc: number;
  /** mint -> human balance */
  tokens: Record<string, number>;
  status: "loading" | "funding" | "ready" | "error";
  error: string | null;
  refresh: () => Promise<void>;
  fund: () => Promise<{ ok: boolean; msg: string; sig?: string }>;
  exportKey: () => string | null;
  resetBurner: () => void;
  /** signs any transaction as `owner` (wallet or burner); used by perps on its own cluster */
  sign: ((tx: Transaction) => Promise<Transaction>) | null;
}

const Ctx = createContext<TraderCtx | null>(null);

export function TraderProvider({ children }: { children: React.ReactNode }) {
  const wallet = useWallet();
  const connection = useMemo(() => new Connection(PM_AMM.rpc, "confirmed"), []);
  const readClient = useMemo(() => PmAmmClient.readOnly(connection, PM_AMM.programId, PM_AMM.usdcMint), [connection]);
  const [burner, setBurner] = useState<Keypair | null>(null);
  const [sol, setSol] = useState(0);
  const [usdc, setUsdc] = useState(0);
  const [tokens, setTokens] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<TraderCtx["status"]>("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setBurner(loadOrCreateBurner(KEY)), []);

  const useWalletMode = !!(wallet.publicKey && wallet.signTransaction);
  const mode: "wallet" | "burner" = useWalletMode ? "wallet" : "burner";
  const burnerPk = useMemo(() => burner?.publicKey ?? null, [burner]);
  const owner = useWalletMode ? wallet.publicKey : burnerPk;

  const client = useMemo(() => {
    if (useWalletMode && wallet.publicKey && wallet.signTransaction) {
      const signTx = wallet.signTransaction;
      const pk = wallet.publicKey;
      const aw = {
        publicKey: pk,
        signTransaction: signTx,
        signAllTransactions: wallet.signAllTransactions ?? (async <T,>(t: T[]) => t),
      };
      const c = PmAmmClient.fromProvider(new AnchorProvider(connection, aw as never, { commitment: "confirmed" }), PM_AMM.programId, PM_AMM.usdcMint);
      c.sendIxs = (ixs: TransactionInstruction[], signers: Signer[] = []) => sendPolling(connection, ixs, pk, (tx: Transaction) => signTx(tx), signers);
      return c;
    }
    if (!burner) return null;
    const w = keypairWallet(burner);
    const c = PmAmmClient.fromProvider(new AnchorProvider(connection, w as never, { commitment: "confirmed" }), PM_AMM.programId, PM_AMM.usdcMint);
    c.sendIxs = (ixs: TransactionInstruction[], signers: Signer[] = []) =>
      sendPolling(connection, ixs, burner.publicKey, async (tx) => { tx.partialSign(burner); return tx; }, signers);
    return c;
  }, [useWalletMode, wallet.publicKey, wallet.signTransaction, wallet.signAllTransactions, burner, connection]);

  const refresh = useCallback(async () => {
    if (!owner) return;
    try {
      const b = await getBalances(connection, owner);
      setSol(b.sol);
      setUsdc(b.usdc);
      const accts = await connection.getParsedTokenAccountsByOwner(owner, { programId: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") });
      const t: Record<string, number> = {};
      for (const a of accts.value) {
        const info = a.account.data.parsed.info as { mint: string; tokenAmount: { uiAmount: number | null } };
        t[info.mint] = (t[info.mint] ?? 0) + (info.tokenAmount.uiAmount ?? 0);
      }
      setTokens(t);
    } catch {
      /* rate limited: keep the last read */
    }
  }, [connection, owner]);

  /** devnet SOL for fees and token account rent, from the Coupon gas drip */
  const gas = useCallback(async () => {
    if (!owner) return;
    const bal = await connection.getBalance(owner).catch(() => 0);
    if (bal >= 0.004e9) return;
    await fetch("/api/predict/gas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: owner.toBase58() }) }).catch(() => null);
  }, [owner, connection]);

  const fund = useCallback(async () => {
    if (!owner) return { ok: false, msg: "No wallet yet" };
    setStatus("funding");
    try {
      const res = await fetch(PM_AMM.faucetUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: owner.toBase58(), role: "player" }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus("ready");
        return { ok: false, msg: body.error ?? `Faucet ${res.status}` };
      }
      for (let i = 0; i < 30; i++) {
        const st = (await connection.getSignatureStatuses([body.signature])).value[0];
        if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      await gas();
      await refresh();
      setStatus("ready");
      return { ok: true, msg: `+${body.amount} mUSDC`, sig: body.signature as string };
    } catch (e) {
      setStatus("ready");
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }, [owner, connection, refresh, gas]);

  // first load: read balances, top up an empty burner once
  useEffect(() => {
    if (!owner) return;
    let cancelled = false;
    (async () => {
      setStatus("loading");
      const b = await getBalances(connection, owner).catch(() => ({ sol: 0, usdc: 0 }));
      if (cancelled) return;
      setSol(b.sol);
      setUsdc(b.usdc);
      if (mode === "burner" && b.usdc < 10) {
        const r = await fund();
        if (!r.ok && b.sol === 0) setError(r.msg);
      } else if (b.sol < 0.004) {
        await gas();
      }
      await refresh();
      if (!cancelled) setStatus("ready");
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner?.toBase58(), mode]);

  useEffect(() => {
    if (!owner) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 20_000);
    return () => clearInterval(id);
  }, [owner, refresh]);

  const sign = useMemo(() => {
    if (useWalletMode && wallet.signTransaction) {
      const st = wallet.signTransaction;
      return (tx: Transaction) => st(tx);
    }
    if (!burner) return null;
    return async (tx: Transaction) => { tx.partialSign(burner); return tx; };
  }, [useWalletMode, wallet.signTransaction, burner]);

  const value: TraderCtx = {
    mode, owner, client, readClient, connection, sol, usdc, tokens, status, error, refresh, fund, sign,
    exportKey: () => exportBurner(KEY),
    resetBurner: () => {
      resetBurner(KEY);
      setBurner(loadOrCreateBurner(KEY));
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTrader() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useTrader outside TraderProvider");
  return c;
}
