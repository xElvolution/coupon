import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { CouponVault, toRaw, USDC_DECIMALS, X_DECIMALS, type MarketDeployment } from "@/lib/vault/sdk";
import { FloorClient, onchainMinFeeMicro } from "@/lib/floor/sdk";
import { PerpsClient } from "@/lib/perps/sdk";
import { PERPS, PERPS_REG } from "@/lib/perps/config";
import type { ChainPosition } from "@/components/useVault";

const SLIPPAGE = 0.005;
const TOKEN_2022 = TOKEN_2022_PROGRAM_ID;

export function depOf(v: CouponVault, symbol: string): MarketDeployment | null {
  return v.dep.markets.find((m) => m.symbol === symbol) ?? null;
}

export function livePerp(symbol: string) {
  return PERPS_REG.markets.find((m) => m.symbol === symbol) ?? null;
}

/** Split held shares and sell the coupon in one instruction list. */
export function buildSplitSell(v: CouponVault, owner: PublicKey, m: MarketDeployment, sharesUi: number, couponUsd: number | null): TransactionInstruction[] {
  const raw = toRaw(sharesUi, X_DECIMALS);
  if (raw <= 0n) return [];
  const minUsdc = couponUsd != null && couponUsd > 0
    ? toRaw(sharesUi * couponUsd * (1 - 0.01), USDC_DECIMALS)
    : 1n;
  return [...v.split(owner, m, raw), ...v.swapSell(owner, m, raw, minUsdc, "d")];
}

export function buildAutopilot(v: CouponVault, owner: PublicKey, legs: { x: string; sharesUi: number; couponUsd: number | null }[], positions: Record<string, ChainPosition>): { ixs: TransactionInstruction[]; skipped: string[] } {
  const ixs: TransactionInstruction[] = [];
  const skipped: string[] = [];
  for (const leg of legs) {
    const m = depOf(v, leg.x);
    if (!m || leg.sharesUi <= 0) { skipped.push(leg.x); continue; }
    const held = Number(positions[leg.x]?.x ?? 0n) / 10 ** X_DECIMALS;
    const use = Math.min(leg.sharesUi, held);
    if (use <= 0) { skipped.push(leg.x); continue; }
    const more = buildSplitSell(v, owner, m, use, leg.couponUsd);
    if (!more.length) { skipped.push(leg.x); continue; }
    ixs.push(...more);
    if (ixs.length > 10) break; // keep the transaction compact
  }
  return { ixs, skipped };
}

export function buildCopyBuys(v: CouponVault, owner: PublicKey, legs: { x: string; usdc: number; side: "d" | "p"; minOut: number }[]): TransactionInstruction[] {
  const ixs: TransactionInstruction[] = [];
  for (const leg of legs) {
    const m = depOf(v, leg.x);
    if (!m || !(leg.usdc > 0)) continue;
    try {
      ixs.push(...v.swapBuy(owner, m, toRaw(leg.usdc, USDC_DECIMALS), toRaw(Math.max(leg.minOut, 0), X_DECIMALS), leg.side));
    } catch { /* no pool for that side */ }
  }
  return ixs;
}

/** Buy a Dividend Floor cover on a series, priced by the series' on-chain fee rate. */
export function buildFloorBuy(owner: PublicKey, usdc: PublicKey, xMint: PublicKey, floorUsd: number, sharesUi: number, feeBps: number, maturitySec: number): TransactionInstruction[] {
  const fl = new FloorClient();
  const userUsdc = getAssociatedTokenAddressSync(usdc, owner, true, TOKEN_2022);
  const shares = toRaw(sharesUi, X_DECIMALS);
  const floorMicro = toRaw(floorUsd, USDC_DECIMALS);
  const fee = onchainMinFeeMicro(floorMicro, shares, feeBps);
  const nonce = BigInt(Date.now());
  return [
    createAssociatedTokenAccountIdempotentInstruction(owner, userUsdc, owner, usdc, TOKEN_2022),
    fl.buyCover(owner, usdc, userUsdc, xMint, floorMicro, shares, BigInt(maturitySec), fee, nonce),
  ];
}

/** Settle a due cover. Anyone may sign; the payout goes to the cover owner's USDC account. */
export function buildFloorSettle(signer: PublicKey, usdc: PublicKey, owner: PublicKey, cover: PublicKey, xMint: PublicKey): TransactionInstruction[] {
  const fl = new FloorClient();
  const ownerUsdc = getAssociatedTokenAddressSync(usdc, owner, true, TOKEN_2022);
  return [
    createAssociatedTokenAccountIdempotentInstruction(signer, ownerUsdc, owner, usdc, TOKEN_2022),
    fl.settle(signer, usdc, ownerUsdc, cover, xMint),
  ];
}

export function buildCappedOpen(owner: PublicKey, symbol: string, marginUsd: number, lev: number, mid: number, conf: number | null): TransactionInstruction[] | null {
  const row = livePerp(symbol);
  if (!row || !(marginUsd > 0) || !(mid > 0)) return null;
  const L = Math.min(5, Math.max(1, lev));
  const coll = toRaw(marginUsd, USDC_DECIMALS);
  const size = toRaw(marginUsd * L, USDC_DECIMALS);
  if (size > coll * 5n) return null;
  const fill = mid + (conf ?? 0);
  const acceptable = toRaw(fill * (1 + SLIPPAGE), 6);
  const usdc = PERPS.usdcMint;
  const ata = getAssociatedTokenAddressSync(usdc, owner, true, TOKEN_2022);
  const client = new PerpsClient(PERPS.programId);
  return [
    createAssociatedTokenAccountIdempotentInstruction(owner, ata, owner, usdc, TOKEN_2022),
    client.open(owner, new PublicKey(row.market), new PublicKey(row.priceAccount), usdc, ata, 0, size, coll, acceptable, true),
  ];
}
