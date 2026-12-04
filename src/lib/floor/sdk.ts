import { PublicKey, SystemProgram, TransactionInstruction, type Connection } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";

/**
 * coupon_floor v2. Dividend floor cover backed by an onchain USDC reserve.
 * Settlement is permissionless: the dividend is read from the xStock multiplier, the share price
 * is keeper attested under bounds, and the payout always goes to the cover owner.
 */
export const FLOOR_PROGRAM = new PublicKey("2phh7ZLPS5GRdyXZmE9RpsrWdgoAD61nQUg7NYMr1Tcp");
export const FloorIx = { Init: 0, SetParams: 1, AddSeries: 2, PostPrice: 3, BuyCover: 4, Settle: 5, WithdrawExcess: 6, SetSeries: 7 } as const;
export const FLOOR_ERRORS: Record<number, string> = {
  1: "An account did not match",
  2: "Not allowed to do that",
  3: "Number out of range",
  7: "Amount is zero",
  10: "Bad instruction data",
  14: "Already exists",
  20: "The reserve cannot back this cover right now",
  21: "Nothing to settle yet",
  22: "The share price is out of date",
  23: "Price moved too far in one update",
  24: "New covers are paused",
  25: "End date out of range",
  26: "Fee is below the minimum",
  27: "Already settled",
  28: "No share price yet",
  29: "Floor is above this stock's limit",
  30: "Covers for this stock are closed until the next dividend is priced",
  31: "A dividend is already scheduled on this stock",
};
export const MIN_TERM_SEC = 86_400;
export const MIN_FEE_RATE_BPS = 500;
export const MAX_TERM_SEC = 400 * 86_400;
const X_DEC = 100_000_000n;

const TOKEN_2022 = TOKEN_2022_PROGRAM_ID;
const u64 = (n: bigint | number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const i64 = (n: bigint | number) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const sym8 = (s: string) => { const b = Buffer.alloc(8); b.write(s.slice(0, 8)); return b; };
const unsym = (b: Buffer) => b.toString("utf8").replace(/\0+$/, "");
const k = (pubkey: PublicKey, isSigner = false, isWritable = false) => ({ pubkey, isSigner, isWritable });

export type FloorConfig = {
  admin: PublicKey; keeper: PublicKey; usdc: PublicKey;
  outstanding: bigint; openCount: bigint; totalCovers: bigint; totalFees: bigint; totalPaid: bigint;
  maxAge: number; maxMoveBps: number; paused: boolean; grace: number; cutoff: number; maxDivBps: number;
};
export type FloorSeries = {
  address: PublicKey; symbol: string; xMint: PublicKey; priceMicro: bigint; priceTs: number;
  anchorMicro: bigint; nextExTs: number; maxFloorMicro: bigint; feeBps: number;
};
/** 0 open, 1 settled (paid or nothing owed), 2 ended by a corporate action (fee refunded). */
export type CoverOnchainState = 0 | 1 | 2;
export type FloorCoverState = {
  address: PublicKey; owner: PublicKey; series: PublicKey; symbol: string;
  floorMicro: bigint; shares: bigint; fee: bigint; m0: bigint; start: number; maturity: number; nonce: bigint;
  state: CoverOnchainState; settled: boolean; payout: bigint; actualMicro: bigint; settledAt: number; mEnd: bigint; priceMicro: bigint; exTs: number;
};

export function decodeConfig(d: Buffer): FloorConfig | null {
  if (d.length < 192 || d.subarray(0, 8).toString() !== "CFLCFG02") return null;
  return {
    admin: new PublicKey(d.subarray(8, 40)), keeper: new PublicKey(d.subarray(40, 72)), usdc: new PublicKey(d.subarray(72, 104)),
    outstanding: d.readBigUInt64LE(104), openCount: d.readBigUInt64LE(112), totalCovers: d.readBigUInt64LE(120),
    totalFees: d.readBigUInt64LE(128), totalPaid: d.readBigUInt64LE(136),
    maxAge: d.readUInt32LE(144), maxMoveBps: d.readUInt16LE(148), paused: d[150] === 1,
    grace: d.readUInt32LE(156), cutoff: d.readUInt32LE(160), maxDivBps: d.readUInt16LE(164),
  };
}
export function decodeSeries(address: PublicKey, d: Buffer): FloorSeries | null {
  if (d.length < 128 || d.subarray(0, 8).toString() !== "CFLSER02") return null;
  return {
    address, symbol: unsym(d.subarray(8, 16)), xMint: new PublicKey(d.subarray(16, 48)), priceMicro: d.readBigUInt64LE(48), priceTs: Number(d.readBigInt64LE(56)),
    anchorMicro: d.readBigUInt64LE(72), nextExTs: Number(d.readBigInt64LE(80)), maxFloorMicro: d.readBigUInt64LE(88), feeBps: d.readUInt16LE(96),
  };
}
export function decodeCover(address: PublicKey, d: Buffer): FloorCoverState | null {
  if (d.length < 200 || d.subarray(0, 8).toString() !== "CFLCOV02") return null;
  return {
    address, owner: new PublicKey(d.subarray(8, 40)), series: new PublicKey(d.subarray(40, 72)), symbol: unsym(d.subarray(72, 80)),
    floorMicro: d.readBigUInt64LE(80), shares: d.readBigUInt64LE(88), fee: d.readBigUInt64LE(96), m0: d.readBigUInt64LE(104),
    start: Number(d.readBigInt64LE(112)), maturity: Number(d.readBigInt64LE(120)), nonce: d.readBigUInt64LE(128),
    state: (d[136] as CoverOnchainState), settled: d[136] !== 0, payout: d.readBigUInt64LE(144), actualMicro: d.readBigUInt64LE(152), settledAt: Number(d.readBigInt64LE(160)),
    mEnd: d.readBigUInt64LE(168), priceMicro: d.readBigUInt64LE(176), exTs: Number(d.readBigInt64LE(184)),
  };
}

/** Max payout of a cover: floor x shares, USDC micro. */
export function maxPayoutMicro(floorMicro: bigint, shares: bigint) { return (floorMicro * shares) / X_DEC; }
/** On-chain minimum fee, matching coupon_floor: max($0.01, max payout x max(fee_bps, 5%)), rounded up. */
export function onchainMinFeeMicro(floorMicro: bigint, shares: bigint, feeBps = MIN_FEE_RATE_BPS): bigint {
  const bps = BigInt(Math.max(feeBps, MIN_FEE_RATE_BPS));
  const pct = (maxPayoutMicro(floorMicro, shares) * bps + 9_999n) / 10_000n;
  return pct > 10_000n ? pct : 10_000n;
}
/** Earliest end date the program accepts for a cover bought at `now` on this series. */
export function earliestMaturity(s: Pick<FloorSeries, "nextExTs">, c: Pick<FloorConfig, "grace">, now: number) {
  return Math.max(now + MIN_TERM_SEC, s.nextExTs + c.grace);
}
/** Whether a series is selling covers right now, and why not. */
export function seriesOpen(s: FloorSeries, c: FloorConfig, now: number): { open: boolean; reason?: string } {
  if (c.paused) return { open: false, reason: FLOOR_ERRORS[24] };
  if (!s.nextExTs || s.maxFloorMicro === 0n || now + c.cutoff > s.nextExTs) return { open: false, reason: FLOOR_ERRORS[30] };
  if (!s.priceMicro) return { open: false, reason: FLOOR_ERRORS[28] };
  return { open: true };
}
/** Dividend per share in USDC micro from the multiplier rise, rounded like the program. */
export function dividendMicro(m0: bigint, mNow: bigint, priceMicro: bigint) {
  if (mNow <= m0 || m0 === 0n) return 0n;
  return ((mNow - m0) * priceMicro + m0 / 2n) / m0;
}
export function payoutMicro(floorMicro: bigint, shares: bigint, actualMicro: bigint) {
  return actualMicro >= floorMicro ? 0n : maxPayoutMicro(floorMicro - actualMicro, shares);
}

export class FloorClient {
  constructor(public programId: PublicKey = FLOOR_PROGRAM) {}
  pda(...seeds: (Buffer | Uint8Array)[]) { return PublicKey.findProgramAddressSync(seeds, this.programId)[0]; }
  get config() { return this.pda(Buffer.from("config")); }
  get auth() { return this.pda(Buffer.from("auth")); }
  get vault() { return this.pda(Buffer.from("vault")); }
  series(xMint: PublicKey) { return this.pda(Buffer.from("series"), xMint.toBuffer()); }
  cover(owner: PublicKey, nonce: bigint) { return this.pda(Buffer.from("cover"), owner.toBuffer(), u64(nonce)); }
  private ix(keys: ReturnType<typeof k>[], data: Buffer) { return new TransactionInstruction({ programId: this.programId, keys, data }); }

  init(admin: PublicKey, usdc: PublicKey, keeper: PublicKey, p: { maxAge: number; maxMoveBps: number; grace: number; cutoff: number; maxDivBps: number }) {
    return this.ix(
      [k(admin, true, true), k(this.config, false, true), k(this.auth), k(this.vault, false, true), k(usdc), k(TOKEN_2022), k(SystemProgram.programId)],
      Buffer.concat([Buffer.from([FloorIx.Init]), keeper.toBuffer(), u32(p.maxAge), u16(p.maxMoveBps), u32(p.grace), u32(p.cutoff), u16(p.maxDivBps)]),
    );
  }
  setParams(admin: PublicKey, keeper: PublicKey, p: { maxAge: number; maxMoveBps: number; paused: boolean; grace: number; cutoff: number; maxDivBps: number }) {
    return this.ix(
      [k(admin, true), k(this.config, false, true)],
      Buffer.concat([Buffer.from([FloorIx.SetParams]), keeper.toBuffer(), u32(p.maxAge), u16(p.maxMoveBps), Buffer.from([p.paused ? 1 : 0]), u32(p.grace), u32(p.cutoff), u16(p.maxDivBps)]),
    );
  }
  setSeries(admin: PublicKey, xMint: PublicKey, nextExTs: number, maxFloorMicro: bigint, feeBps: number) {
    return this.ix([k(admin, true), k(this.config), k(this.series(xMint), false, true)], Buffer.concat([Buffer.from([FloorIx.SetSeries]), i64(nextExTs), u64(maxFloorMicro), u16(feeBps)]));
  }
  addSeries(admin: PublicKey, xMint: PublicKey, symbol: string) {
    return this.ix([k(admin, true, true), k(this.config), k(this.series(xMint), false, true), k(xMint), k(SystemProgram.programId)], Buffer.concat([Buffer.from([FloorIx.AddSeries]), sym8(symbol)]));
  }
  postPrice(signer: PublicKey, xMint: PublicKey, priceMicro: bigint) {
    return this.ix([k(signer, true), k(this.config), k(this.series(xMint), false, true)], Buffer.concat([Buffer.from([FloorIx.PostPrice]), u64(priceMicro)]));
  }
  buyCover(user: PublicKey, usdc: PublicKey, userUsdc: PublicKey, xMint: PublicKey, floorMicro: bigint, shares: bigint, maturity: bigint, fee: bigint, nonce: bigint) {
    return this.ix(
      [k(user, true, true), k(this.config, false, true), k(this.vault, false, true), k(usdc), k(userUsdc, false, true), k(this.cover(user, nonce), false, true), k(this.series(xMint)), k(xMint), k(TOKEN_2022), k(SystemProgram.programId)],
      Buffer.concat([Buffer.from([FloorIx.BuyCover]), u64(floorMicro), u64(shares), i64(maturity), u64(fee), u64(nonce)]),
    );
  }
  /** Anyone may sign. The payout goes to `ownerUsdc`, which must belong to the cover owner. */
  settle(caller: PublicKey, usdc: PublicKey, ownerUsdc: PublicKey, cover: PublicKey, xMint: PublicKey) {
    return this.ix(
      [k(caller, true), k(this.config, false, true), k(this.auth), k(this.vault, false, true), k(usdc), k(ownerUsdc, false, true), k(cover, false, true), k(this.series(xMint)), k(xMint), k(TOKEN_2022)],
      Buffer.from([FloorIx.Settle]),
    );
  }
  withdrawExcess(admin: PublicKey, usdc: PublicKey, dst: PublicKey, amount: bigint) {
    return this.ix([k(admin, true), k(this.config), k(this.auth), k(this.vault, false, true), k(usdc), k(dst, false, true), k(TOKEN_2022)], Buffer.concat([Buffer.from([FloorIx.WithdrawExcess]), u64(amount)]));
  }

  async readConfig(conn: Connection) {
    const a = await conn.getAccountInfo(this.config, "confirmed");
    return a ? decodeConfig(a.data) : null;
  }
  async readSeries(conn: Connection) {
    const list = await conn.getProgramAccounts(this.programId, { commitment: "confirmed", filters: [{ dataSize: 128 }] });
    return list.map((x) => decodeSeries(x.pubkey, x.account.data)).filter((x): x is FloorSeries => !!x);
  }
  async readCovers(conn: Connection, owner?: PublicKey) {
    const filters: ({ dataSize: number } | { memcmp: { offset: number; bytes: string } })[] = [{ dataSize: 200 }];
    if (owner) filters.push({ memcmp: { offset: 8, bytes: owner.toBase58() } });
    const list = await conn.getProgramAccounts(this.programId, { commitment: "confirmed", filters });
    return list.map((x) => decodeCover(x.pubkey, x.account.data)).filter((x): x is FloorCoverState => !!x);
  }
}
