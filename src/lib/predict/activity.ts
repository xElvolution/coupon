import "server-only";
import { Connection, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { deriveNoMint, deriveYesMint, PmAmmClient } from "@pm-amm/sdk";
import { capitalPhi, i80f48ToNumber, phi } from "@pm-amm/sdk/math";
import { PM_AMM } from "./config";
import type { MarketSpec } from "./spec";
import { resolverMarkets, specFor } from "./keeper";
import { decodeMemo, type ResolveMemo } from "./settle";
import registry from "./registry.devnet.json";
import fs from "node:fs";
import path from "node:path";

export type TradeKind = "buy" | "sell" | "swap" | "add liquidity" | "remove liquidity" | "redeem" | "claim" | "create" | "resolve" | "other";

export interface PredictTrade {
  sig: string;
  ts: number;
  wallet: string;
  kind: TradeKind;
  side: "YES" | "NO" | null;
  /** outcome tokens moved (human units) */
  shares: number;
  /** mUSDC moved by the wallet (human units, positive) */
  usdc: number;
  /** average fill price in USDC per share, when it is a trade */
  price: number | null;
}

export interface MarketLive {
  spec: MarketSpec;
  yesMint: string;
  noMint: string;
  price: number;
  lEff: number;
  reserveYes: number;
  reserveNo: number;
  poolValue: number;
  totalLpShares: number;
  startTs: number;
  endTs: number;
  resolved: boolean;
  winner: "yes" | "no" | null;
  volume: number;
  fees: number;
  traders: number;
  trades: PredictTrade[];
}

const conn = new Connection(process.env.PREDICT_RPC || PM_AMM.rpc, "confirmed");
const client = PmAmmClient.readOnly(conn, PM_AMM.programId, PM_AMM.usdcMint);
/** Registry metadata (rules, dividend baselines, hidden test markets). Read fresh so a running server picks up keeper writes. */
function registryNow(): MarketSpec[] {
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), "src/lib/predict/registry.devnet.json"), "utf8");
    return JSON.parse(raw) as MarketSpec[];
  } catch {
    return registry as MarketSpec[];
  }
}
function specsNow(): MarketSpec[] {
  return registryNow().filter((s) => !s.hidden);
}
/** settlement memos read from each market's resolve transaction */
const memos = new Map<string, { memo: ResolveMemo; sig: string; ts: number }>();

const txCache = new Map<string, PredictTrade>();
const sigLists = new Map<string, { at: number; sigs: { signature: string; blockTime?: number | null; err: unknown }[] }>();

function parseTx(tx: ParsedTransactionWithMeta, yes: string, no: string, market: string): PredictTrade | null {
  const meta = tx.meta;
  if (!meta || meta.err) return null;
  const keys = tx.transaction.message.accountKeys;
  const wallet = keys.find((k) => k.signer)?.pubkey.toBase58() ?? "";
  const delta = (mint: string) => {
    const pre = meta.preTokenBalances?.filter((b) => b.mint === mint && b.owner === wallet).reduce((a, b) => a + (b.uiTokenAmount.uiAmount ?? 0), 0) ?? 0;
    const post = meta.postTokenBalances?.filter((b) => b.mint === mint && b.owner === wallet).reduce((a, b) => a + (b.uiTokenAmount.uiAmount ?? 0), 0) ?? 0;
    return post - pre;
  };
  const dY = delta(yes), dN = delta(no), dU = delta(PM_AMM.usdcMint.toBase58());
  const logs = (meta.logMessages ?? []).join("\n");
  const ixName = (n: string) => logs.includes(`Instruction: ${n}`);
  let kind: TradeKind = "other";
  let side: "YES" | "NO" | null = null;
  let shares = 0;
  if (ixName("InitializeMarket")) kind = "create";
  else if (ixName("ResolveMarket")) {
    kind = "resolve";
    const memo = decodeMemo(meta.logMessages ?? []);
    if (memo) memos.set(market, { memo, sig: tx.transaction.signatures[0], ts: tx.blockTime ?? 0 });
  }
  else if (ixName("ClaimWinnings")) { kind = "claim"; shares = Math.abs(dY || dN); side = dY ? "YES" : dN ? "NO" : null; }
  else if (ixName("RedeemPair")) { kind = "redeem"; shares = Math.abs(dY); }
  else if (ixName("DepositLiquidity")) kind = "add liquidity";
  else if (ixName("WithdrawLiquidity")) kind = "remove liquidity";
  else if (ixName("Swap")) {
    if (dU < 0 && (dY > 0 || dN > 0)) { kind = "buy"; side = dY > 0 ? "YES" : "NO"; shares = Math.max(dY, dN); }
    else if (dU > 0 && (dY < 0 || dN < 0)) { kind = "sell"; side = dY < 0 ? "YES" : "NO"; shares = Math.abs(Math.min(dY, dN)); }
    else { kind = "swap"; side = dY > 0 ? "YES" : "NO"; shares = Math.abs(dY || dN); }
  }
  const usdc = Math.abs(dU);
  return {
    sig: tx.transaction.signatures[0], ts: tx.blockTime ?? 0, wallet, kind, side, shares, usdc,
    price: (kind === "buy" || kind === "sell") && shares > 0 ? usdc / shares : null,
  };
}

async function marketTrades(spec: MarketSpec, yes: string, no: string): Promise<PredictTrade[]> {
  const cached = sigLists.get(spec.market);
  let sigs = cached?.sigs ?? [];
  if (!cached || Date.now() - cached.at > 20_000) {
    try {
      sigs = await conn.getSignaturesForAddress(new PublicKey(spec.market), { limit: 200 });
      sigLists.set(spec.market, { at: Date.now(), sigs });
    } catch {
      /* keep the last list */
    }
  }
  const missing = sigs.filter((s) => !s.err && !txCache.has(s.signature)).map((s) => s.signature);
  for (let i = 0; i < missing.length; i += 25) {
    const batch = missing.slice(i, i + 25);
    try {
      const txs = await conn.getParsedTransactions(batch, { maxSupportedTransactionVersion: 0 });
      txs.forEach((tx, j) => {
        if (!tx) return;
        const t = parseTx(tx, yes, no, spec.market);
        if (t) txCache.set(batch[j], t);
      });
    } catch {
      break;
    }
  }
  return sigs.map((s) => txCache.get(s.signature)).filter((t): t is PredictTrade => !!t).sort((a, b) => b.ts - a.ts);
}

let snap: { at: number; v: MarketLive[] } | null = null;
let inflight: Promise<MarketLive[]> | null = null;

export async function liveMarkets(maxAgeMs = 12_000): Promise<MarketLive[]> {
  if (snap && Date.now() - snap.at < maxAgeMs) return snap.v;
  if (inflight) return inflight;
  inflight = (async () => {
    // the chain is the source of truth: every market the Coupon Resolver created, including rollovers
    const reg = registryNow();
    const hidden = new Set(reg.filter((s) => s.hidden).map((s) => s.market));
    const chain = (await resolverMarkets(client)).filter((c) => !hidden.has(c.pda.toBase58()));
    const rows = chain.map((c) => ({ c, spec: specFor(c, reg) })).filter((r): r is { c: (typeof chain)[number]; spec: MarketSpec } => !!r.spec);
    const specs = rows.map((r) => ({ ...r.spec }));
    const pdas = rows.map((r) => r.c.pda);
    const accts = rows.map((r) => r.c.acct);
    const now = Math.floor(Date.now() / 1000);
    const out: MarketLive[] = [];
    for (let i = 0; i < specs.length; i++) {
      const m = accts[i];
      const spec = specs[i];
      if (!m) continue;
      const yes = deriveYesMint(PM_AMM.programId, pdas[i]).toBase58();
      const no = deriveNoMint(PM_AMM.programId, pdas[i]).toBase58();
      const endTs = m.endTs.toNumber();
      const lZero = i80f48ToNumber(m.lZero);
      const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
      const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
      const sc = lLast > 0 ? lEff / lLast : 0;
      const x = i80f48ToNumber(m.reserveYes) * sc;
      const y = i80f48ToNumber(m.reserveNo) * sc;
      const winner = m.winningSide === 1 ? "yes" : m.winningSide === 2 ? "no" : null;
      const price = winner ? (winner === "yes" ? 1 : 0) : lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5;
      const trades = await marketTrades(spec, yes, no);
      const mm = memos.get(spec.market);
      if (!spec.resolution && m.resolved && mm) spec.resolution = { side: mm.memo.side, sig: mm.sig, at: new Date(mm.ts * 1000).toISOString(), source: mm.memo.source, value: mm.memo.value, observedAt: mm.memo.observedAt, ref: mm.memo.ref };
      const fills = trades.filter((t) => t.kind === "buy" || t.kind === "sell");
      const volume = fills.reduce((a, t) => a + t.usdc, 0);
      out.push({
        spec, yesMint: yes, noMint: no, price, lEff,
        reserveYes: x / 1e6, reserveNo: y / 1e6,
        poolValue: winner ? 0 : (lEff * phi((y - x) / Math.max(lEff, 1e-9))) / 1e6,
        totalLpShares: i80f48ToNumber(m.totalLpShares),
        startTs: m.startTs.toNumber(), endTs, resolved: m.resolved, winner,
        volume, fees: volume * 0.02,
        traders: new Set(fills.map((t) => t.wallet)).size,
        trades: trades.slice(0, 100),
      });
    }
    snap = { at: Date.now(), v: out };
    return out;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Rank wallets on resolved markets only, so the leaderboard does not wait on every live book. */
export async function predictorBoard(): Promise<{ wallet: string; resolved: number; correct: number; pnl: number }[]> {
  const specs = specsNow().filter((s) => s.resolution?.side);
  const by = new Map<string, { wallet: string; resolved: number; correct: number; pnl: number }>();
  for (const s of specs) {
    const market = new PublicKey(s.market);
    const yes = deriveYesMint(PM_AMM.programId, market).toBase58();
    const no = deriveNoMint(PM_AMM.programId, market).toBase58();
    const trades = await marketTrades(s, yes, no);
    const net = new Map<string, number>();
    for (const t of trades) {
      if (t.kind !== "buy" && t.kind !== "sell") continue;
      if (!t.wallet || !t.side) continue;
      const signed = (t.side === "YES" ? 1 : -1) * (t.kind === "buy" ? 1 : -1) * t.shares;
      net.set(t.wallet, (net.get(t.wallet) ?? 0) + signed);
    }
    const yesWon = s.resolution!.side === "yes";
    for (const [w, pos] of net) {
      if (pos === 0) continue;
      const row = by.get(w) ?? { wallet: w, resolved: 0, correct: 0, pnl: 0 };
      row.resolved += 1;
      const wasYes = pos > 0;
      if (yesWon === wasYes) row.correct += 1;
      by.set(w, row);
    }
  }
  return [...by.values()].sort((a, b) => b.correct - a.correct || b.resolved - a.resolved).slice(0, 12);
}
