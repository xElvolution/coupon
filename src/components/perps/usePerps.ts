"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PERPS, perpsClient } from "@/lib/perps/config";
import { TOKEN_2022, type OrderState, type PositionState } from "@/lib/perps/sdk";
import { sendPolling } from "@/lib/predict/send";
import { useTrader } from "@/components/predict/TraderProvider";
import type { PerpsState } from "@/lib/perps/server";

export function usePerpsState(ms = 3000) {
  const [data, setData] = useState<PerpsState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/perps", { cache: "no-store" });
      const j = (await r.json()) as PerpsState;
      setData(j);
      setError(j.error ?? null);
    } catch (e) {
      setError(String(e));
    }
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), ms);
    return () => clearInterval(id);
  }, [load, ms]);
  return { data, error, reload: load };
}

/** The browser reaches a local validator through the app's RPC pass-through, devnet directly. */
export function usePerpsConnection() {
  return useMemo(() => {
    const url = PERPS.cluster === "local" ? (typeof window !== "undefined" ? `${window.location.origin}/api/perps/rpc` : "http://127.0.0.1:8899") : PERPS.rpc;
    return new Connection(url, { commitment: "confirmed", disableRetryOnRateLimit: true });
  }, []);
}

export function usePerpsAccount(usdcMint: string | undefined) {
  const trader = useTrader();
  const conn = usePerpsConnection();
  const owner = trader.owner;
  const usdc = useMemo(() => (usdcMint ? new PublicKey(usdcMint) : null), [usdcMint]);
  const [balance, setBalance] = useState<number | null>(null);
  const [sol, setSol] = useState(0);
  const [positions, setPositions] = useState<PositionState[]>([]);
  const [orders, setOrders] = useState<OrderState[]>([]);
  const [lp, setLp] = useState(0);
  const ata = useMemo(() => (owner && usdc ? getAssociatedTokenAddressSync(usdc, owner, true, TOKEN_2022) : null), [owner, usdc]);

  const refresh = useCallback(async () => {
    if (!owner || !ata) return;
    try {
      const lpAta = getAssociatedTokenAddressSync(perpsClient.lpMint, owner, true, TOKEN_2022);
      const [b, s, p, o, l] = await Promise.all([
        conn.getTokenAccountBalance(ata).then((r) => Number(r.value.amount) / 1e6).catch(() => 0),
        conn.getBalance(owner).catch(() => 0),
        perpsClient.fetchPositions(conn, owner).catch(() => [] as PositionState[]),
        perpsClient.fetchOrders(conn, owner).catch(() => [] as OrderState[]),
        conn.getTokenAccountBalance(lpAta).then((r) => Number(r.value.amount) / 1e6).catch(() => 0),
      ]);
      setBalance(b); setSol(s / 1e9); setPositions(p); setOrders(o); setLp(l);
    } catch { /* keep last */ }
  }, [conn, owner, ata]);

  useEffect(() => {
    refresh();
    const id = setInterval(() => document.visibilityState === "visible" && refresh(), 4000);
    return () => clearInterval(id);
  }, [refresh]);

  const send = useCallback(async (ixs: TransactionInstruction[]) => {
    if (!owner || !trader.sign || !usdc || !ata) throw new Error("No wallet");
    const pre = [createAssociatedTokenAccountIdempotentInstruction(owner, ata, owner, usdc, TOKEN_2022)];
    const sig = await sendPolling(conn, [...pre, ...ixs], owner, trader.sign);
    refresh();
    return sig;
  }, [owner, trader.sign, usdc, ata, conn, refresh]);

  const faucet = useCallback(async () => {
    if (!owner) return { ok: false, msg: "No wallet" };
    const r = await fetch("/api/perps/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: owner.toBase58() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, msg: j.error ?? `Faucet ${r.status}` };
    for (let i = 0; i < 20; i++) {
      const st = (await conn.getSignatureStatuses([j.signature])).value[0];
      if (st?.confirmationStatus) break;
      await new Promise((res) => setTimeout(res, 700));
    }
    await refresh();
    return { ok: true, msg: `+${j.amount.toLocaleString()} USDC`, sig: j.signature as string };
  }, [owner, conn, refresh]);

  return { owner, mode: trader.mode, conn, usdc, ata, balance, sol, positions, orders, lp, refresh, send, faucet, canSign: !!trader.sign };
}
