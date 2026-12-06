/**
 * coupon_perps client: PDAs, instruction builders and account decoders.
 * Layouts mirror program/programs/coupon_perps/src/lib.rs. Amounts are raw USDC (6 dp), prices 1e6 USD.
 */
import { PublicKey, SystemProgram, TransactionInstruction, Connection, type AccountInfo } from "@solana/web3.js";

export const TOKEN_2022 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const PYTH_RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
export const FUND_SCALE = 1_000_000_000_000n;
export const PRICE_SCALE = 1_000_000n;

export const IX = {
  INIT_CONFIG: 0, ADD_MARKET: 1, SET_PARAMS: 2, DEPOSIT_LP: 3, WITHDRAW_LP: 4, OPEN: 5, CLOSE: 6,
  ADD_COLLATERAL: 7, REMOVE_COLLATERAL: 8, LIQUIDATE: 9, PLACE_ORDER: 10, CANCEL_ORDER: 11,
  EXECUTE_ORDER: 12, UPDATE_FUNDING: 13, BOOK_DIVIDEND: 14, SET_DIVIDEND_MINT: 15, UPDATE_TRAIL: 16, PRUNE_ORDER: 17, EDIT_ORDER: 18,
} as const;
/** LIMIT opens a position; the others protect an open one (TRAILING_STOP follows the best price, LIMIT_CLOSE is reduce only) */
export const ORDER_KIND = { LIMIT: 0, TAKE_PROFIT: 1, STOP_LOSS: 2, TRAILING_STOP: 3, LIMIT_CLOSE: 4 } as const;
export const ORDER_KIND_NAME: Record<number, string> = { 0: "Limit", 1: "Take profit", 2: "Stop loss", 3: "Trailing stop", 4: "Limit close" };
export const isProtection = (kind: number) => kind >= 1 && kind <= 4;
export const ORDER_FLAG_EPOCH = 1;
export type Side = 0 | 1; // 0 long, 1 short

export const ERRORS: Record<number, string> = {
  1: "Wrong account", 2: "Not allowed", 3: "Math overflow", 7: "Amount is zero", 9: "Insufficient balance", 10: "Bad instruction data",
  11: "Price moved past your limit", 14: "Already initialized", 100: "Oracle price is stale", 101: "Oracle confidence too wide", 102: "Above max leverage",
  103: "Open interest cap reached", 104: "Position is healthy", 105: "Trigger price not reached", 106: "Position is liquidatable",
  107: "Pool liquidity reserved for open positions", 108: "Trading paused", 109: "Invalid order", 110: "Oracle update not fully verified", 111: "Stock perps are close only while the US market is closed", 112: "Risk parameters out of bounds",
};

export interface Params { openFeeBps: number; liqFeeBps: number; maintBps: number; maxConfBps: number; maxAge: number; fundBpsHour: number; paused: number }
export interface ConfigState { admin: PublicKey; keeper: PublicKey; usdc: PublicKey; params: Params; totalCollateral: bigint; totalEscrow: bigint; markets: PublicKey[] }
export interface MarketState {
  address: PublicKey; symbol: string; feed: string; maxLeverage: number; maxOi: bigint;
  longSize: bigint; longUnits: bigint; shortSize: bigint; shortUnits: bigint; idxLong: bigint; idxShort: bigint;
  lastFundingTs: number; multiplier: bigint; dividends: number; lastPrice: bigint; lastPriceTs: number;
}
export interface PositionState { address: PublicKey; owner: PublicKey; market: PublicKey; side: Side; size: bigint; units: bigint; collateral: bigint; entryIdx: bigint; openedTs: number; epoch: bigint }
export interface OrderState {
  address: PublicKey; owner: PublicKey; market: PublicKey; side: Side; kind: number; trigger: bigint; size: bigint; collateral: bigint; fee: bigint; nonce: bigint; created: number;
  /** v2 orders: position epoch at placement, flags, trailing distance (USD 1e6 or bps) and high water mark */
  epoch: bigint; flags: number; trailDist: bigint; trailBps: number; hwm: bigint;
}
export interface OraclePrice { price: number; conf: number; publishTime: number; feed: string }

const TAGS = { config: "CPPCFG01", market: "CPPMKT01", position: "CPPPOS01", order: "CPPORD01" };

export class PerpsClient {
  constructor(public programId: PublicKey) {}
  pda(...seeds: (Buffer | Uint8Array)[]) {
    return PublicKey.findProgramAddressSync(seeds, this.programId)[0];
  }
  get config() { return this.pda(Buffer.from("config")); }
  get auth() { return this.pda(Buffer.from("auth")); }
  get vault() { return this.pda(Buffer.from("vault")); }
  get lpMint() { return this.pda(Buffer.from("lp")); }
  market(symbol: string) { return this.pda(Buffer.from("market"), sym8(symbol)); }
  position(market: PublicKey, owner: PublicKey, side: Side) { return this.pda(Buffer.from("pos"), market.toBuffer(), owner.toBuffer(), Buffer.from([side])); }
  order(owner: PublicKey, nonce: bigint) { return this.pda(Buffer.from("order"), owner.toBuffer(), u64(nonce)); }

  private ix(keys: [PublicKey, boolean, boolean][], data: Buffer) {
    return new TransactionInstruction({ programId: this.programId, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data });
  }

  initConfig(admin: PublicKey, usdc: PublicKey, keeper: PublicKey, p: Params) {
    return this.ix([[admin, true, true], [this.config, false, true], [this.auth, false, false], [this.vault, false, true], [this.lpMint, false, true], [usdc, false, false], [TOKEN_2022, false, false], [SystemProgram.programId, false, false]],
      Buffer.concat([Buffer.from([IX.INIT_CONFIG]), keeper.toBuffer(), params(p)]));
  }
  addMarket(admin: PublicKey, symbol: string, feedHex: string, maxLev: number, maxOi: bigint, multiplier: bigint) {
    return this.ix([[admin, true, true], [this.config, false, true], [this.market(symbol), false, true], [SystemProgram.programId, false, false]],
      Buffer.concat([Buffer.from([IX.ADD_MARKET]), sym8(symbol), Buffer.from(feedHex, "hex"), Buffer.from([maxLev]), u64(maxOi), u64(multiplier)]));
  }
  setParams(admin: PublicKey, keeper: PublicKey, p: Params, market?: { address: PublicKey; maxLev: number; maxOi: bigint }) {
    const keys: [PublicKey, boolean, boolean][] = [[admin, true, false], [this.config, false, true]];
    let data = Buffer.concat([Buffer.from([IX.SET_PARAMS]), keeper.toBuffer(), params(p)]);
    if (market) { keys.push([market.address, false, true]); data = Buffer.concat([data, Buffer.from([market.maxLev]), u64(market.maxOi)]); }
    return this.ix(keys, data);
  }
  /** every listed market and its price account, in config order (the pool is valued at their prices) */
  private poolKeys(pairs: { market: PublicKey; price: PublicKey }[]): [PublicKey, boolean, boolean][] {
    return pairs.flatMap((p) => [[p.market, false, false], [p.price, false, false]] as [PublicKey, boolean, boolean][]);
  }
  lp(kind: "deposit" | "withdraw", user: PublicKey, usdc: PublicKey, userUsdc: PublicKey, userLp: PublicKey, amount: bigint, min: bigint, pairs: { market: PublicKey; price: PublicKey }[]) {
    return this.ix([[user, true, true], [this.config, false, false], [this.auth, false, false], [this.vault, false, true], [this.lpMint, false, true], [usdc, false, false], [userUsdc, false, true], [userLp, false, true], [TOKEN_2022, false, false], ...this.poolKeys(pairs)],
      Buffer.concat([Buffer.from([kind === "deposit" ? IX.DEPOSIT_LP : IX.WITHDRAW_LP]), u64(amount), u64(min)]));
  }
  open(user: PublicKey, market: PublicKey, price: PublicKey, usdc: PublicKey, userUsdc: PublicKey, side: Side, size: bigint, collateral: bigint, acceptable: bigint, capped = false) {
    const parts = [Buffer.from([IX.OPEN, side]), u64(size), u64(collateral), u64(acceptable)];
    if (capped) parts.push(Buffer.from([1]));
    return this.ix([[user, true, true], [this.config, false, true], [market, false, true], [price, false, false], [this.position(market, user, side), false, true], [this.auth, false, false], [this.vault, false, true], [usdc, false, false], [userUsdc, false, true], [TOKEN_2022, false, false], [SystemProgram.programId, false, false]],
      Buffer.concat(parts));
  }
  /** `orders`: the position's protection orders, cancelled (rent refunded) when this closes it fully */
  close(user: PublicKey, market: PublicKey, price: PublicKey, usdc: PublicKey, userUsdc: PublicKey, side: Side, size: bigint, acceptable: bigint, orders: PublicKey[] = []) {
    return this.ix([[user, true, true], [this.config, false, true], [market, false, true], [price, false, false], [this.position(market, user, side), false, true], [this.auth, false, false], [this.vault, false, true], [usdc, false, false], [userUsdc, false, true], [TOKEN_2022, false, false], ...orders.map((o) => [o, false, true] as [PublicKey, boolean, boolean])],
      Buffer.concat([Buffer.from([IX.CLOSE]), u64(size), u64(acceptable)]));
  }
  addCollateral(user: PublicKey, market: PublicKey, usdc: PublicKey, userUsdc: PublicKey, side: Side, amount: bigint) {
    return this.ix([[user, true, true], [this.config, false, true], [market, false, true], [this.position(market, user, side), false, true], [this.vault, false, true], [usdc, false, false], [userUsdc, false, true], [TOKEN_2022, false, false]],
      Buffer.concat([Buffer.from([IX.ADD_COLLATERAL]), u64(amount)]));
  }
  removeCollateral(user: PublicKey, market: PublicKey, price: PublicKey, usdc: PublicKey, userUsdc: PublicKey, side: Side, amount: bigint) {
    return this.ix([[user, true, true], [this.config, false, true], [market, false, true], [price, false, false], [this.position(market, user, side), false, true], [this.auth, false, false], [this.vault, false, true], [usdc, false, false], [userUsdc, false, true], [TOKEN_2022, false, false]],
      Buffer.concat([Buffer.from([IX.REMOVE_COLLATERAL]), u64(amount)]));
  }
  liquidate(liquidator: PublicKey, liqUsdc: PublicKey, pos: PositionState, price: PublicKey, usdc: PublicKey, ownerUsdc: PublicKey, orders: PublicKey[] = []) {
    const tail: [PublicKey, boolean, boolean][] = orders.length ? [[pos.owner, false, true], ...orders.map((o) => [o, false, true] as [PublicKey, boolean, boolean])] : [];
    return this.ix([[liquidator, true, true], [this.config, false, true], [pos.market, false, true], [price, false, false], [pos.address, false, true], [this.auth, false, false], [this.vault, false, true], [usdc, false, false], [liqUsdc, false, true], [ownerUsdc, false, true], [TOKEN_2022, false, false], ...tail],
      Buffer.from([IX.LIQUIDATE]));
  }
  /** trailing stops pass `trail` (distance in USD 1e6, or bps) and the market's price account */
  placeOrder(user: PublicKey, market: PublicKey, usdc: PublicKey, userUsdc: PublicKey, nonce: bigint, kind: number, side: Side, trigger: bigint, size: bigint, collateral: bigint, trail?: { dist: bigint; bps: number; price: PublicKey }) {
    const keys: [PublicKey, boolean, boolean][] = [[user, true, true], [this.config, false, true], [market, false, false], [this.order(user, nonce), false, true], [this.position(market, user, side), false, true], [this.vault, false, true], [usdc, false, false], [userUsdc, false, true], [TOKEN_2022, false, false], [SystemProgram.programId, false, false]];
    const parts = [Buffer.from([IX.PLACE_ORDER]), u64(nonce), Buffer.from([kind, side]), u64(trigger), u64(size), u64(collateral)];
    if (trail) { keys.push([trail.price, false, false]); parts.push(u64(trail.dist), u16(trail.bps)); }
    return this.ix(keys, Buffer.concat(parts));
  }
  /** move a trigger or size; for a trailing stop also its distance (restarts the mark, needs the price account) */
  editOrder(user: PublicKey, order: PublicKey, trigger: bigint, size: bigint, trail?: { dist: bigint; bps: number; market: PublicKey; price: PublicKey }) {
    const keys: [PublicKey, boolean, boolean][] = [[user, true, false], [order, false, true]];
    const parts = [Buffer.from([IX.EDIT_ORDER]), u64(trigger), u64(size)];
    if (trail) { keys.push([this.config, false, false], [trail.market, false, false], [trail.price, false, false]); parts.push(u64(trail.dist), u16(trail.bps)); }
    return this.ix(keys, Buffer.concat(parts));
  }
  updateTrail(who: PublicKey, o: OrderState, price: PublicKey) {
    return this.ix([[who, true, false], [this.config, false, false], [o.market, false, true], [price, false, false], [o.address, false, true]], Buffer.from([IX.UPDATE_TRAIL]));
  }
  pruneOrder(who: PublicKey, o: OrderState) {
    return this.ix([[who, true, false], [o.address, false, true], [this.position(o.market, o.owner, o.side), false, false], [o.owner, false, true]], Buffer.from([IX.PRUNE_ORDER]));
  }
  cancelOrder(user: PublicKey, order: PublicKey, usdc: PublicKey, userUsdc: PublicKey) {
    return this.ix([[user, true, true], [this.config, false, true], [order, false, true], [this.auth, false, false], [this.vault, false, true], [usdc, false, false], [userUsdc, false, true], [TOKEN_2022, false, false]],
      Buffer.from([IX.CANCEL_ORDER]));
  }
  /** `siblings`: the position's other protection orders, cancelled when this fill closes it fully */
  executeOrder(executor: PublicKey, o: OrderState, price: PublicKey, usdc: PublicKey, ownerUsdc: PublicKey, siblings: PublicKey[] = []) {
    return this.ix([[executor, true, true], [this.config, false, true], [o.market, false, true], [price, false, false], [o.address, false, true], [this.position(o.market, o.owner, o.side), false, true], [this.auth, false, false], [this.vault, false, true], [usdc, false, false], [ownerUsdc, false, true], [o.owner, false, true], [TOKEN_2022, false, false], ...siblings.map((x) => [x, false, true] as [PublicKey, boolean, boolean])],
      Buffer.from([IX.EXECUTE_ORDER]));
  }
  updateFunding(market: PublicKey) {
    return this.ix([[this.config, false, false], [market, false, true]], Buffer.from([IX.UPDATE_FUNDING]));
  }
  /** `xMint` is required once the market is bound with setDividendMint: the program then refuses any step above the mint's own multiplier. */
  bookDividend(keeper: PublicKey, market: PublicKey, multiplier: bigint, xMint?: PublicKey) {
    const keys: [PublicKey, boolean, boolean][] = [[keeper, true, false], [this.config, false, false], [market, false, true]];
    if (xMint) keys.push([xMint, false, false]);
    return this.ix(keys, Buffer.concat([Buffer.from([IX.BOOK_DIVIDEND]), u64(multiplier)]));
  }
  /** Admin: bind a stock market to its Token-2022 xStock mint (mainnet launch step). */
  setDividendMint(admin: PublicKey, market: PublicKey, xMint: PublicKey) {
    return this.ix([[admin, true, true], [this.config, false, false], [market, false, true], [xMint, false, false], [SystemProgram.programId, false, false]], Buffer.from([IX.SET_DIVIDEND_MINT]));
  }

  // ---------- reads ----------
  async fetchConfig(conn: Connection): Promise<ConfigState | null> {
    const a = await conn.getAccountInfo(this.config);
    return a ? decodeConfig(a.data) : null;
  }
  async fetchMarkets(conn: Connection, addrs: PublicKey[]): Promise<MarketState[]> {
    const infos = await conn.getMultipleAccountsInfo(addrs);
    return infos.flatMap((a, i) => (a ? [decodeMarket(addrs[i], a.data)] : []));
  }
  async fetchPositions(conn: Connection, owner?: PublicKey): Promise<PositionState[]> {
    const filters: { memcmp: { offset: number; bytes: string } }[] = [{ memcmp: { offset: 0, bytes: b58(TAGS.position) } }];
    if (owner) filters.push({ memcmp: { offset: 8, bytes: owner.toBase58() } });
    const list = await conn.getProgramAccounts(this.programId, { filters });
    return list.map((x) => decodePosition(x.pubkey, x.account.data)).filter((p) => p.size > 0n);
  }
  /** every position account including empty ones (their epoch decides which orders are stale) */
  async fetchAllPositions(conn: Connection, owner?: PublicKey): Promise<PositionState[]> {
    const filters: { memcmp: { offset: number; bytes: string } }[] = [{ memcmp: { offset: 0, bytes: b58(TAGS.position) } }];
    if (owner) filters.push({ memcmp: { offset: 8, bytes: owner.toBase58() } });
    const list = await conn.getProgramAccounts(this.programId, { filters });
    return list.map((x) => decodePosition(x.pubkey, x.account.data));
  }
  async fetchOrders(conn: Connection, owner?: PublicKey): Promise<OrderState[]> {
    const filters: { memcmp: { offset: number; bytes: string } }[] = [{ memcmp: { offset: 0, bytes: b58(TAGS.order) } }];
    if (owner) filters.push({ memcmp: { offset: 8, bytes: owner.toBase58() } });
    const list = await conn.getProgramAccounts(this.programId, { filters });
    return list.map((x) => decodeOrder(x.pubkey, x.account.data));
  }
}

// ---------- decoders ----------
export function decodeConfig(d: Buffer): ConfigState {
  if (d.subarray(0, 8).toString() !== TAGS.config) throw new Error("not a perps config");
  const n = d[137];
  return {
    admin: new PublicKey(d.subarray(8, 40)), keeper: new PublicKey(d.subarray(40, 72)), usdc: new PublicKey(d.subarray(72, 104)),
    params: { openFeeBps: d.readUInt16LE(104), liqFeeBps: d.readUInt16LE(106), maintBps: d.readUInt16LE(108), maxConfBps: d.readUInt16LE(110), maxAge: d.readUInt32LE(112), fundBpsHour: d.readUInt32LE(116), paused: d[120] },
    totalCollateral: rdU64(d, 121), totalEscrow: rdU64(d, 129),
    markets: Array.from({ length: n }, (_, i) => new PublicKey(d.subarray(138 + i * 32, 170 + i * 32))),
  };
}
export function decodeMarket(address: PublicKey, d: Buffer): MarketState {
  if (d.subarray(0, 8).toString() !== TAGS.market) throw new Error("not a perps market");
  return {
    address, symbol: d.subarray(8, 16).toString().replace(/\0+$/, ""), feed: d.subarray(16, 48).toString("hex"), maxLeverage: d[48], maxOi: rdU64(d, 49),
    longSize: rdU64(d, 57), longUnits: rdU64(d, 65), shortSize: rdU64(d, 73), shortUnits: rdU64(d, 81),
    idxLong: i128(d, 89), idxShort: i128(d, 105), lastFundingTs: Number(rdI64(d, 121)), multiplier: rdU64(d, 129), dividends: d.readUInt32LE(137),
    lastPrice: rdU64(d, 141), lastPriceTs: Number(rdI64(d, 149)),
  };
}
export function decodePosition(address: PublicKey, d: Buffer): PositionState {
  return {
    address, owner: new PublicKey(d.subarray(8, 40)), market: new PublicKey(d.subarray(40, 72)), side: d[72] as Side,
    size: rdU64(d, 73), units: rdU64(d, 81), collateral: rdU64(d, 89), entryIdx: i128(d, 97), openedTs: Number(rdI64(d, 113)),
    epoch: d.length >= 130 ? rdU64(d, 122) : 0n,
  };
}
export function decodeOrder(address: PublicKey, d: Buffer): OrderState {
  return {
    address, owner: new PublicKey(d.subarray(8, 40)), market: new PublicKey(d.subarray(40, 72)), side: d[72] as Side, kind: d[73],
    trigger: rdU64(d, 74), size: rdU64(d, 82), collateral: rdU64(d, 90), fee: rdU64(d, 98), nonce: rdU64(d, 106), created: Number(rdI64(d, 114)),
    ...(d.length >= 149
      ? { epoch: rdU64(d, 122), flags: d[130], trailDist: rdU64(d, 131), trailBps: d[139] | (d[140] << 8), hwm: rdU64(d, 141) }
      : { epoch: 0n, flags: 0, trailDist: 0n, trailBps: 0, hwm: 0n }),
  };
}
/** PriceUpdateV2 (Pyth receiver) to a float USD price */
export function decodePrice(a: AccountInfo<Buffer> | null): OraclePrice | null {
  if (!a || a.data.length < 133) return null;
  const d = a.data;
  const o = d[40] === 1 ? 41 : 42;
  const expo = d.readInt32LE(o + 48);
  const k = Math.pow(10, expo);
  return { feed: d.subarray(o, o + 32).toString("hex"), price: Number(rdI64(d, o + 32)) * k, conf: Number(rdU64(d, o + 40)) * k, publishTime: Number(rdI64(d, o + 52)) };
}

// ---------- math (mirrors the program) ----------
export function pnl(p: Pick<PositionState, "side" | "size" | "units">, price1e6: bigint): bigint {
  const value = (p.units * price1e6) / PRICE_SCALE;
  return p.side === 0 ? value - p.size : p.size - value;
}
export function funding(p: Pick<PositionState, "side" | "size" | "entryIdx">, m: Pick<MarketState, "idxLong" | "idxShort">): bigint {
  const idx = p.side === 0 ? m.idxLong : m.idxShort;
  return (p.size * (idx - p.entryIdx)) / FUND_SCALE;
}
/** skew funding still to accrue since the market's last update, so live numbers match what the program will settle */
export function accrued(m: MarketState, nowSec: number, fundBpsHour: number): Pick<MarketState, "idxLong" | "idxShort"> {
  const dt = BigInt(Math.max(0, nowSec - m.lastFundingTs));
  const l = m.longSize, s = m.shortSize;
  if (l + s === 0n || fundBpsHour === 0 || dt === 0n) return m;
  const paid = (BigInt(fundBpsHour) * FUND_SCALE / 10_000n) * (l - s) * dt / ((l + s) * 3600n);
  return { idxLong: m.idxLong - paid, idxShort: m.idxShort + paid };
}
/** hourly funding rate for each side as a fraction of notional (negative = pays) */
export function fundingRateHour(m: MarketState, fundBpsHour: number) {
  const l = Number(m.longSize), s = Number(m.shortSize);
  if (l + s === 0) return { long: 0, short: 0 };
  const r = (fundBpsHour / 10_000) * (l - s) / (l + s);
  return { long: -r, short: r };
}
/** price where equity hits maintenance margin */
export function liqPrice(p: Pick<PositionState, "side" | "size" | "units" | "collateral">, fund: bigint, maintBps: number): number {
  if (p.units === 0n) return 0;
  const size = Number(p.size), units = Number(p.units), c = Number(p.collateral) + Number(fund), maint = (size * maintBps) / 10_000;
  // long: c + units*px - size = maint  ->  px = (maint + size - c) / units
  const px = p.side === 0 ? (maint + size - c) / units : (size + c - maint) / units;
  return Math.max(0, px);
}
export function entryPrice(p: Pick<PositionState, "size" | "units">) {
  return p.units === 0n ? 0 : Number(p.size) / Number(p.units);
}

// ---------- bytes ----------
export function sym8(s: string) {
  const b = Buffer.alloc(8);
  b.write(s.slice(0, 8));
  return b;
}
export function u16(v: number) {
  const b = Buffer.alloc(2);
  new DataView(b.buffer, b.byteOffset, 2).setUint16(0, v, true);
  return b;
}
export function u64(v: bigint | number) {
  const b = Buffer.alloc(8);
  new DataView(b.buffer, b.byteOffset, 8).setBigUint64(0, BigInt(v), true);
  return b;
}
// DataView based: some browser Buffer polyfills lack the BigInt helpers
const dv = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);
export const rdU64 = (d: Uint8Array, o: number) => dv(d).getBigUint64(o, true);
export const rdI64 = (d: Uint8Array, o: number) => dv(d).getBigInt64(o, true);
function params(p: Params) {
  const b = Buffer.alloc(17);
  b.writeUInt16LE(p.openFeeBps, 0); b.writeUInt16LE(p.liqFeeBps, 2); b.writeUInt16LE(p.maintBps, 4); b.writeUInt16LE(p.maxConfBps, 6);
  b.writeUInt32LE(p.maxAge, 8); b.writeUInt32LE(p.fundBpsHour, 12); b[16] = p.paused;
  return b;
}
function i128(d: Buffer, o: number) {
  const lo = rdU64(d, o), hi = rdI64(d, o + 8);
  return (hi << 64n) + lo;
}
const ALPHA = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(s: string) {
  const bytes = Buffer.from(s);
  let n = BigInt("0x" + bytes.toString("hex"));
  let out = "";
  while (n > 0n) { out = ALPHA[Number(n % 58n)] + out; n /= 58n; }
  for (const x of bytes) { if (x === 0) out = "1" + out; else break; }
  return out;
}
export function errorText(e: unknown): string {
  const s = String((e as Error)?.message ?? e);
  const m = s.match(/custom program error: 0x([0-9a-f]+)/i) || s.match(/"Custom":(\d+)/);
  if (m) {
    const code = m[0].includes("0x") ? parseInt(m[1], 16) : Number(m[1]);
    if (ERRORS[code]) return ERRORS[code];
  }
  if (/insufficient funds|0x1\b/.test(s)) return "Not enough USDC";
  return s.length > 140 ? s.slice(0, 140) + "…" : s;
}
