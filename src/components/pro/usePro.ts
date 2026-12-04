"use client";
// Live state for coupon_lend and coupon_desk from chain, plus a wallet send path for their v0
// transactions (they carry 40 to 60 accounts, so each market has a lookup table).
import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { useConnection, useWallet } from "@/lib/wallet";
import { useVault } from "@/components/useVault";
import { PRO } from "@/lib/pro/deployment";
import { DeskClient, LendClient, borrowRateBps, loanDebt, parseLendConfig, parseLendMarket, parseLendOracle, parseLoan, poolPrice, projectIndex, PRO_ERRORS, type LendConfig, type LendMarket, type Loan, type Order } from "@/lib/pro/sdk";
import { buildV0, loadAlts } from "@/lib/pro/tx";
import type { MarketDeployment } from "@/lib/vault/sdk";
import type { TxReceipt, TxState } from "@/components/useVault";

const bal = (d: Buffer | undefined | null) => (d && d.length >= 72 ? d.readBigUInt64LE(64) : 0n);

export type LendRow = {
  symbol: string; dep: MarketDeployment; lm: LendMarket | null; loan: Loan | null;
  spotD: number | null; spotP: number | null; riskD: number; px: number; // px: the lowest of spot, risk, Pyth cap and depth cap, what borrowing uses
  /** Pyth anchor: the xStock's price, the coupon cap it gives, how old it is, and why pricing is off when it is */
  oracle: { x: number; capD: number; capBps: number; age: number; depthPx: number | null; blocked: string | null } | null;
  debt: number; collateral: number; value: number; maxBorrow: number; health: number | null; liqPx: number | null;
  wallet: { d: number; p: number; x: number };
  escrow: { d: number; p: number; x: number; usdc: number };
};
export type ProState = {
  ready: boolean; config: LendConfig | null; cash: number; debt: number; util: number; borrowApr: number; supplyApr: number;
  lender: { shares: bigint; value: number; basis: number } | null; rows: LendRow[]; orders: Order[]; usdc: number; at: number;
};

export function usePro(pollMs = 15_000) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const v = useVault();
  const lend = useMemo(() => (PRO && v.vault ? new LendClient(v.vault, PRO.lend) : null), [v.vault]);
  const desk = useMemo(() => (PRO && v.vault ? new DeskClient(v.vault, PRO.desk) : null), [v.vault]);
  const deps = useMemo(() => (PRO ? PRO.lendMarkets.map((s) => v.markets[s]?.dep).filter((d): d is MarketDeployment => !!d) : []), [v.markets]);
  const [s, setS] = useState<ProState>({ ready: false, config: null, cash: 0, debt: 0, util: 0, borrowApr: 0, supplyApr: 0, lender: null, rows: [], orders: [], usdc: 0, at: 0 });
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!lend || !desk || !v.vault || !deps.length) return;
    try {
      const vault = v.vault;
      const owner = publicKey;
      const per = deps.map((m) => {
        const k = lend.loanKeys(m, owner ?? PublicKey.default);
        return [k.lmarket, k.dRes, k.dUsdc, k.pRes, k.pUsdc, k.loan, k.escD, k.escP, k.escX, k.escU,
          owner ? vault.ata(k.d, owner) : PublicKey.default, owner ? vault.ata(k.p, owner) : PublicKey.default, owner ? vault.ata(k.x, owner) : PublicKey.default,
          lend.oracle(k.lmarket), lend.pyth(m)];
      });
      const head = [lend.config, lend.poolUsdc, owner ? lend.lender(owner) : PublicKey.default, owner ? vault.ata(vault.usdc, owner) : PublicKey.default];
      const keys = [...head, ...per.flat()];
      const infos: (Awaited<ReturnType<typeof connection.getMultipleAccountsInfo>>[number])[] = [];
      for (let i = 0; i < keys.length; i += 100) infos.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + 100), "confirmed")));
      const cfgI = infos[0];
      if (!cfgI) { setErr("Lending pool not found on this network"); return; }
      const config = parseLendConfig(cfgI.data);
      const cashR = bal(infos[1]?.data);
      const now = Math.floor(Date.now() / 1000);
      const index = projectIndex(config, cashR, now);
      const debtR = (config.debtScaled * index) / 10n ** 18n;
      const cash = Number(cashR) / 1e6, debt = Number(debtR) / 1e6;
      const util = debt + cash > 0 ? debt / (debt + cash) : 0;
      const borrowApr = borrowRateBps(config, util) / 10_000;
      const lenderI = infos[2];
      const nav = cash + debt;
      const lender = lenderI && owner ? (() => { const shares = lenderI.data.readBigUInt64LE(40); return { shares, value: config.shares > 0n ? (Number(shares) / Number(config.shares)) * nav : 0, basis: Number(lenderI.data.readBigUInt64LE(48)) / 1e6 }; })() : null;
      const usdc = Number(bal(infos[3]?.data)) / 1e6;
      const rows: LendRow[] = deps.map((m, i) => {
        const o = head.length + i * 15;
        const g = (j: number) => infos[o + j];
        const lm = g(0) ? parseLendMarket(per[i][0], g(0)!.data) : null;
        const loan = owner && g(5) ? parseLoan(per[i][5], g(5)!.data) : null;
        const spotD = poolPrice(bal(g(1)?.data), bal(g(2)?.data));
        const spotP = poolPrice(bal(g(3)?.data), bal(g(4)?.data));
        const riskD = lm ? Number(lm.riskD) / 1e6 : 0;
        const orc = g(13) ? parseLendOracle(per[i][13], g(13)!.data) : null;
        const py = g(14)?.data && g(14)!.data.length >= 101 ? g(14)!.data : null;
        const oracle = (() => {
          if (!orc) return { x: 0, capD: 0, capBps: 0, age: 0, depthPx: null, blocked: "This market has no Pyth price yet, so borrowing is off." };
          if (!py) return { x: 0, capD: 0, capBps: orc.capBps, age: 0, depthPx: null, blocked: "The Pyth feed for this stock is not on this network, so borrowing is off." };
          const x = Number(py.readBigInt64LE(73)) * 10 ** py.readInt32LE(89);
          const age = now - Number(py.readBigInt64LE(93));
          const capD = (x * orc.capBps) / 10_000;
          const coll = lm ? Number(lm.collateral) / 1e8 : 0;
          const depthPx = coll > 0 ? (Number(bal(g(2)?.data)) / 1e6) * (orc.depthBps / 10_000) / coll : null;
          return { x, capD, capBps: orc.capBps, age, depthPx, blocked: age > orc.maxAge ? "The Pyth price is too old right now, so borrowing waits." : null };
        })();
        const bounded = Math.min(spotD ? Math.min(spotD, riskD || spotD) : riskD, oracle.capD || 0, oracle.depthPx ?? Infinity);
        const px = oracle.blocked ? 0 : bounded;
        const collateral = loan ? Number(loan.collateral) / 1e8 : 0;
        const ld = loan ? Number(loanDebt(loan, index)) / 1e6 : 0;
        const value = collateral * px;
        const ltv = (lm?.ltvBps ?? 0) / 10_000, liq = (lm?.liqBps ?? 0) / 10_000;
        const health = ld > 0 && lm ? (collateral * riskD * liq) / ld : null;
        return {
          symbol: m.symbol, dep: m, lm, loan, spotD, spotP, riskD, px, oracle, debt: ld, collateral, value,
          maxBorrow: Math.max(0, value * ltv - ld), health, liqPx: ld > 0 && collateral > 0 && liq > 0 ? ld / (collateral * liq) : null,
          wallet: { d: Number(bal(g(10)?.data)) / 1e8, p: Number(bal(g(11)?.data)) / 1e8, x: Number(bal(g(12)?.data)) / 1e8 },
          escrow: { d: Number(bal(g(6)?.data)) / 1e8, p: Number(bal(g(7)?.data)) / 1e8, x: Number(bal(g(8)?.data)) / 1e8, usdc: Number(bal(g(9)?.data)) / 1e6 },
        };
      });
      const orders = owner ? await desk.readOrders(connection, owner) : [];
      setS({ ready: true, config, cash, debt, util, borrowApr, supplyApr: borrowApr * util, lender, rows, orders: orders.sort((a, b) => b.created - a.created), usdc, at: Date.now() });
      setErr(null);
    } catch (e) { setErr(String(e).slice(0, 200)); }
  }, [lend, desk, v.vault, deps, publicKey, connection]);

  useEffect(() => { refresh(); const t = setInterval(refresh, pollMs); return () => clearInterval(t); }, [refresh, pollMs]);
  return { ...s, err, lend, desk, refresh, deployed: !!PRO, owner: publicKey };
}

/** readable message for a failed pro transaction */
export function proError(e: unknown) {
  const s = e instanceof Error ? e.message : String(e);
  const c = s.match(/"Custom":(\d+)/);
  if (c && PRO_ERRORS[Number(c[1])]) return PRO_ERRORS[Number(c[1])];
  if (/User rejected|rejected the request/i.test(s)) return "You cancelled the request in your wallet.";
  if (/insufficient lamports|insufficient funds for fee/i.test(s)) return "This wallet needs a little SOL for network fees.";
  return s.split("\n")[0].slice(0, 220);
}

/** signs and sends a v0 transaction through the connected wallet, with the market's lookup table */
export function useProSend(refresh?: () => Promise<void> | void) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [tx, setTx] = useState<TxState>({ state: "idle" });
  const run = useCallback(async (label: string, symbol: string, ixs: TransactionInstruction[], mk: (sig: string) => Omit<TxReceipt, "sig" | "at" | "action"> & { action?: TxReceipt["action"] }) => {
    if (!publicKey) return null;
    setTx({ state: "signing", label });
    try {
      const alts = await loadAlts(connection, [PRO?.alts[symbol]]);
      const { tx: vtx, lastValidBlockHeight } = await buildV0(connection, publicKey, ixs, alts, 800_000);
      const sim = await connection.simulateTransaction(vtx, { sigVerify: false, replaceRecentBlockhash: false });
      if (sim.value.err) throw new Error(`${JSON.stringify(sim.value.err)}\n${(sim.value.logs ?? []).slice(-8).join("\n")}`);
      const sig = await sendTransaction(vtx, connection, { skipPreflight: true });
      setTx({ state: "confirming", label });
      const res = await connection.confirmTransaction({ signature: sig, blockhash: vtx.message.recentBlockhash, lastValidBlockHeight }, "confirmed");
      if (res.value.err) throw new Error(JSON.stringify(res.value.err));
      const r = mk(sig);
      setTx({ state: "ok", label, receipt: { action: r.action ?? "buy", symbol: r.symbol, badge: r.badge, title: r.title, lines: r.lines, sig, at: Date.now() } });
      await refresh?.();
      return sig;
    } catch (e) {
      setTx({ state: "err", label, error: proError(e) });
      return null;
    }
  }, [connection, publicKey, sendTransaction, refresh]);
  return { tx, run, close: () => setTx({ state: "idle" }) };
}
