"use client";
import { Buffer } from "buffer";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useConnection, useWallet } from "@/lib/wallet";
import { PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { CouponVault, TOKEN_2022, X_DECIMALS, USDC_DECIMALS, couponClaim, explainError, fromRaw, readScaledMultiplier, type MarketDeployment } from "@/lib/vault/sdk";
import { DEPLOYMENT } from "@/lib/vault/deployment";

export type { ChainMarket } from "@/lib/vault/chain-markets";
import { MK, marketKeys, parseMarkets, type ChainMarket } from "@/lib/vault/chain-markets";
/** owed: income the transfer hook booked when d moved; claimable includes it */
export type ChainPosition = { x: bigint; p: bigint; d: bigint; lp: bigint; snap: number | null; owed: bigint; claimable: bigint; dAccounts: { key: PublicKey; bal: bigint; claimable: bigint }[] };
export type TxAction = "faucet" | "split" | "recombine" | "claim" | "sell" | "buy" | "redeem" | "floor" | "strategy" | "autopilot" | "leverage" | "copy" | "pool" | "farm" | "earn";
export type TxReceipt = { action: TxAction; symbol: string; badge?: "p" | "d"; title: string; lines: [string, string][]; sig: string; at: number };
export type TxState = { state: "idle" | "signing" | "confirming" | "ok" | "err"; label?: string; error?: string; receipt?: TxReceipt };

interface Ctx {
  vault: CouponVault | null;
  deployed: boolean;
  owner: PublicKey | null;
  sol: number | null;
  usdc: bigint;
  markets: Record<string, ChainMarket>;
  positions: Record<string, ChainPosition>;
  drips: Record<string, number | null>;
  loaded: boolean;
  refresh: () => Promise<void>;
  tx: TxState;
  run: (label: string, ixs: TransactionInstruction[], mk: (sig: string) => TxReceipt) => Promise<string | null>;
  closeTx: () => void;
  history: TxReceipt[];
}
const VaultCtx = createContext<Ctx | null>(null);

const EMPTY: ChainPosition = { x: 0n, p: 0n, d: 0n, lp: 0n, snap: null, owed: 0n, claimable: 0n, dAccounts: [] };
const u64At = (b: Uint8Array | undefined, o: number) => (b && b.length >= o + 8 ? Buffer.from(b).readBigUInt64LE(o) : 0n);

export function VaultProvider({ children, initialMarkets }: { children: React.ReactNode; initialMarkets?: Record<string, ChainMarket> | null }) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const vault = useMemo(() => (DEPLOYMENT ? new CouponVault(DEPLOYMENT) : null), []);
  const [markets, setMarkets] = useState<Record<string, ChainMarket>>(initialMarkets ?? {});
  const [positions, setPositions] = useState<Record<string, ChainPosition>>({});
  const [drips, setDrips] = useState<Record<string, number | null>>({});
  const [sol, setSol] = useState<number | null>(null);
  const [usdc, setUsdc] = useState<bigint>(0n);
  const [loaded, setLoaded] = useState(!!initialMarkets); // pools and markets are server rendered
  const [tx, setTx] = useState<TxState>({ state: "idle" });
  const [history, setHistory] = useState<TxReceipt[]>([]);
  const busy = useRef(false);
  const again = useRef(false);
  const histKey = publicKey && vault ? `coupon.tx.v2.${vault.programId.toBase58().slice(0, 8)}.${publicKey.toBase58()}` : null;

  useEffect(() => {
    if (!histKey) return setHistory([]);
    try { setHistory(JSON.parse(localStorage.getItem(histKey) || "[]")); } catch { setHistory([]); }
  }, [histKey]);

  const refresh = useCallback(async () => {
    if (!vault) return;
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    try {
      const deps = vault.dep.markets;
      // market level reads: market PDA, x mint, pool reserves, lp mint
      const mkKeys = marketKeys(vault);
      const owner = publicKey;
      const posKeys = owner
        ? deps.flatMap((m) => {
            const k = vault.keys(m);
            return [vault.ata(k.x, owner), vault.ata(k.p, owner), vault.ata(k.d, owner), k.lp ? vault.ata(k.lp, owner) : vault.ata(k.d, owner), vault.posOf(m, owner), vault.drip(k.x, owner)];
          }).concat([vault.ata(vault.usdc, owner), vault.drip(vault.usdc, owner)])
        : [];
      const all = [...mkKeys, ...posKeys];
      const infos: (Uint8Array | undefined)[] = [];
      for (let i = 0; i < all.length; i += 100) {
        const r = await connection.getMultipleAccountsInfo(all.slice(i, i + 100), "confirmed");
        infos.push(...r.map((a) => (a ? new Uint8Array(a.data) : undefined)));
      }
      const nm = parseMarkets(vault, infos);
      setMarkets(nm);
      if (owner) {
        const base = deps.length * MK;
        const np: Record<string, ChainPosition> = {};
        const nd: Record<string, number | null> = {};
        deps.forEach((m, i) => {
          const [x, p, d, lp, pos, drip] = infos.slice(base + i * 6, base + i * 6 + 6);
          const snap = pos ? Number(Buffer.from(pos).readBigUInt64LE(8)) / 1e12 : null;
          const owed = u64At(pos, 16);
          const mm = nm[m.symbol];
          const dBal = u64At(d, 64);
          np[m.symbol] = {
            x: u64At(x, 64),
            p: u64At(p, 64),
            d: dBal,
            lp: m.lpMint ? u64At(lp, 64) : 0n,
            snap,
            owed,
            claimable: owed + (snap && mm.mBase && mm.multiplier ? couponClaim(dBal, mm.mBase, snap, mm.multiplier) : 0n),
            dAccounts: [],
          };
          nd[m.symbol] = drip ? Number(Buffer.from(drip).readBigInt64LE(8)) : null;
        });
        // every d token account the owner holds (positions are per account; the portfolio sums them)
        const dMints = new Map(deps.map((m) => [m.dMint, m.symbol]));
        const tas = await connection.getTokenAccountsByOwner(owner, { programId: TOKEN_2022 }, "confirmed");
        const byMarket: Record<string, { key: PublicKey; bal: bigint }[]> = {};
        for (const t of tas.value) {
          const data = Buffer.from(t.account.data);
          const sym = dMints.get(new PublicKey(data.subarray(0, 32)).toBase58());
          if (sym) (byMarket[sym] ??= []).push({ key: t.pubkey, bal: data.readBigUInt64LE(64) });
        }
        const flat = deps.flatMap((m) => (byMarket[m.symbol] ?? []).map((a) => ({ m, a })));
        const posInfos = flat.length ? await connection.getMultipleAccountsInfo(flat.map(({ m, a }) => vault.pos(vault.keys(m).market, a.key)), "confirmed") : [];
        flat.forEach(({ m, a }, i) => {
          const mm = nm[m.symbol];
          const pd = posInfos[i]?.data;
          const sn = pd && pd.length >= 24 ? Number(pd.readBigUInt64LE(8)) / 1e12 : null;
          const ow = pd && pd.length >= 24 ? pd.readBigUInt64LE(16) : 0n;
          const c = ow + (sn && mm.mBase && mm.multiplier ? couponClaim(a.bal, mm.mBase, sn, mm.multiplier) : 0n);
          np[m.symbol].dAccounts.push({ key: a.key, bal: a.bal, claimable: c });
        });
        for (const m of deps) {
          const accts = np[m.symbol].dAccounts;
          if (accts.length) {
            np[m.symbol].d = accts.reduce((t, a) => t + a.bal, 0n);
            np[m.symbol].claimable = accts.reduce((t, a) => t + a.claimable, 0n);
          }
        }
        const tail = base + deps.length * 6;
        setUsdc(u64At(infos[tail], 64));
        nd.USDC = infos[tail + 1] ? Number(Buffer.from(infos[tail + 1]!).readBigInt64LE(8)) : null;
        setPositions(np);
        setDrips(nd);
        setSol((await connection.getBalance(owner, "confirmed")) / 1e9);
      } else {
        setPositions({});
        setDrips({});
        setSol(null);
        setUsdc(0n);
      }
      setLoaded(true);
    } catch (e) {
      console.warn("vault refresh failed", e);
    } finally {
      busy.current = false;
      if (again.current) { again.current = false; setTimeout(() => refreshRef.current(), 0); }
    }
  }, [vault, publicKey, connection]);
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 20_000);
    return () => clearInterval(t);
  }, [refresh]);

  const run = useCallback<Ctx["run"]>(
    async (label, ixs, mk) => {
      if (!publicKey) return null;
      setTx({ state: "signing", label });
      try {
        const tr = new Transaction().add(...ixs);
        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
        tr.recentBlockhash = blockhash;
        tr.feePayer = publicKey;
        // simulate first so program errors surface with their message instead of a wallet warning
        const sim = await connection.simulateTransaction(tr);
        if (sim.value.err) {
          const logs = (sim.value.logs ?? []).join("\n");
          throw new Error(`${JSON.stringify(sim.value.err)}\n${logs}`);
        }
        const sig = await sendTransaction(tr, connection, { skipPreflight: true });
        setTx({ state: "confirming", label });
        const res = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
        if (res.value.err) throw new Error(JSON.stringify(res.value.err));
        const receipt = mk(sig);
        setTx({ state: "ok", label, receipt });
        setHistory((h) => {
          const n = [receipt, ...h].slice(0, 50);
          if (histKey) try { localStorage.setItem(histKey, JSON.stringify(n)); } catch {}
          return n;
        });
        await refresh();
        return sig;
      } catch (e) {
        setTx({ state: "err", label, error: explainError(e) });
        return null;
      }
    },
    [publicKey, connection, sendTransaction, refresh, histKey],
  );
  const closeTx = useCallback(() => setTx({ state: "idle" }), []);

  const api: Ctx = { vault, deployed: !!vault, owner: publicKey, sol, usdc, markets, positions, drips, loaded, refresh, tx, run, closeTx, history };
  return <VaultCtx.Provider value={api}>{children}</VaultCtx.Provider>;
}

export const useVault = () => {
  const c = useContext(VaultCtx);
  if (!c) throw new Error("VaultProvider missing");
  return c;
};
export const posOf = (v: Ctx, s: string) => v.positions[s] ?? EMPTY;
