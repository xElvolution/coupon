// Floor keeper. Keeps each cover series priced and settles covers once they are due.
//  - admin (optional): writes the series terms from public dividend history (set_series) and
//    re-anchors the share price when it drifts more than REANCHOR from the anchor
//  - keeper (optional): posts the share price within the program's bounds
//  - anyone: settles due covers. Settlement is permissionless; the payout goes to the cover owner.
// Used by scripts/floor-keeper.ts and the cron route /api/keeper. Never logs key material.
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import type { MarketSnapshot } from "@/lib/types";
import { readScaledMultiplier, type Deployment } from "@/lib/vault/sdk";
import { FloorClient, type FloorConfig, type FloorSeries } from "./sdk";
import { seriesTerms } from "./pricing";

export const REANCHOR = 0.1;
export const POST_EVERY_SEC = 30 * 60;

export type FloorKeeperRow = { kind: "terms" | "price" | "settle"; symbol: string; action: string; sig?: string; detail?: string };

/** Effective multiplier as 1e12 fixed point, exactly as the program reads it. */
export function multiplierFixed(data: Buffer, nowSec: number): bigint | null {
  const m = readScaledMultiplier(data, nowSec);
  return m && m > 0 ? BigInt(Math.trunc(m * 1e12)) : null;
}

const toMicro = (usd: number) => BigInt(Math.round(usd * 1e6));

export async function runFloorKeeper(
  conn: Connection,
  dep: Deployment,
  snap: { markets: MarketSnapshot[] },
  opts: { admin: Keypair | null; keeper: Keypair | null; settler: Keypair | null; now?: number },
): Promise<FloorKeeperRow[]> {
  const fl = new FloorClient();
  const rows: FloorKeeperRow[] = [];
  const cfg = await fl.readConfig(conn);
  if (!cfg) return [{ kind: "terms", symbol: "-", action: "not initialized" }];
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const series = await fl.readSeries(conn);
  const byMint = new Map(dep.markets.map((m) => [m.xMint, m.symbol]));
  const send = async (ixs: Parameters<Transaction["add"]>, signer: Keypair) =>
    sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [signer], { commitment: "confirmed" });

  for (const s of series) {
    const sym = byMint.get(s.xMint.toBase58());
    const m = sym ? snap.markets.find((x) => x.x === sym) : undefined;
    if (!m || !(m.xPrice && m.xPrice > 0)) {
      rows.push({ kind: "price", symbol: s.symbol, action: "no live price" });
      continue;
    }
    await keepSeries(s, m, cfg, now, opts, fl, send, rows);
  }
  await settleDue(conn, fl, cfg, await fl.readSeries(conn), now, opts.settler ?? opts.keeper ?? opts.admin, rows);
  return rows;
}

async function keepSeries(
  s: FloorSeries, m: MarketSnapshot, cfg: FloorConfig, now: number,
  opts: { admin: Keypair | null; keeper: Keypair | null },
  fl: FloorClient, send: (ixs: Parameters<Transaction["add"]>, k: Keypair) => Promise<string>, rows: FloorKeeperRow[],
) {
  const terms = seriesTerms(m, now * 1000);
  const maxFloor = toMicro(terms.maxFloorUsd);
  const termsDiffer = terms.nextExTs !== s.nextExTs || maxFloor !== s.maxFloorMicro || terms.feeBps !== s.feeBps;
  if (termsDiffer) {
    if (opts.admin) {
      const sig = await send([fl.setSeries(opts.admin.publicKey, s.xMint, terms.nextExTs, maxFloor, terms.feeBps)], opts.admin);
      rows.push({ kind: "terms", symbol: s.symbol, action: "updated", sig, detail: `ex ${terms.nextExTs} max floor ${terms.maxFloorUsd} fee ${terms.feeBps}bps` });
    } else rows.push({ kind: "terms", symbol: s.symbol, action: "would update" });
  }
  const p = toMicro(m.xPrice as number);
  const anchor = Number(s.anchorMicro) / 1e6;
  const drift = anchor > 0 ? Math.abs((m.xPrice as number) / anchor - 1) : Infinity;
  const old = now - s.priceTs >= POST_EVERY_SEC;
  if (opts.admin && (drift > REANCHOR || (old && !opts.keeper))) {
    const sig = await send([fl.postPrice(opts.admin.publicKey, s.xMint, p)], opts.admin);
    rows.push({ kind: "price", symbol: s.symbol, action: "anchored", sig, detail: String(m.xPrice) });
    return;
  }
  if (!old) return;
  const bound = cfg.maxMoveBps / 10_000;
  const last = Number(s.priceMicro) / 1e6;
  const inBounds = anchor > 0 && drift <= bound && (last <= 0 || Math.abs((m.xPrice as number) / last - 1) <= bound);
  if (opts.keeper && inBounds) {
    const sig = await send([fl.postPrice(opts.keeper.publicKey, s.xMint, p)], opts.keeper);
    rows.push({ kind: "price", symbol: s.symbol, action: "posted", sig, detail: String(m.xPrice) });
  } else rows.push({ kind: "price", symbol: s.symbol, action: inBounds ? "would post" : "needs admin anchor" });
}

async function settleDue(conn: Connection, fl: FloorClient, cfg: FloorConfig, series: FloorSeries[], now: number, signer: Keypair | null, rows: FloorKeeperRow[]) {
  const open = (await fl.readCovers(conn)).filter((c) => !c.settled);
  if (!open.length) return;
  const sMap = new Map(series.map((s) => [s.address.toBase58(), s]));
  const mintKeys = [...new Set(open.map((c) => sMap.get(c.series.toBase58())?.xMint.toBase58()).filter((x): x is string => !!x))];
  const infos = await conn.getMultipleAccountsInfo(mintKeys.map((k) => new PublicKey(k)), "confirmed");
  const mult = new Map(mintKeys.map((k, i) => [k, infos[i] ? multiplierFixed(Buffer.from(infos[i]!.data), now) : null]));
  for (const c of open) {
    const s = sMap.get(c.series.toBase58());
    if (!s) continue;
    const mNow = mult.get(s.xMint.toBase58());
    if (mNow == null) continue;
    const rose = mNow > c.m0;
    const due = rose ? now - s.priceTs <= cfg.maxAge || isCorporate(c.m0, mNow, cfg.maxDivBps) : now >= c.maturity && now >= c.exTs + cfg.grace;
    if (!due) continue;
    if (!signer) { rows.push({ kind: "settle", symbol: c.symbol, action: "due", detail: c.address.toBase58() }); continue; }
    const ownerUsdc = getAssociatedTokenAddressSync(cfg.usdc, c.owner, true, TOKEN_2022_PROGRAM_ID);
    try {
      const sig = await sendAndConfirmTransaction(conn, new Transaction().add(
        createAssociatedTokenAccountIdempotentInstruction(signer.publicKey, ownerUsdc, c.owner, cfg.usdc, TOKEN_2022_PROGRAM_ID),
        fl.settle(signer.publicKey, cfg.usdc, ownerUsdc, c.address, s.xMint),
      ), [signer], { commitment: "confirmed" });
      rows.push({ kind: "settle", symbol: c.symbol, action: "settled", sig, detail: c.address.toBase58() });
    } catch (e) {
      rows.push({ kind: "settle", symbol: c.symbol, action: "failed", detail: e instanceof Error ? e.message.slice(0, 160) : String(e) });
    }
  }
}

export function isCorporate(m0: bigint, mNow: bigint, maxDivBps: number) {
  return mNow > m0 && (mNow - m0) * 10_000n > m0 * BigInt(maxDivBps);
}
