// Clients for coupon_lend (coupon backed USDC loans) and coupon_desk (limit, TWAP and recurring
// orders on the coupon and share pools). Account orders mirror the program doc comments.
import { PublicKey, SystemProgram, TransactionInstruction, type AccountMeta, type Connection, type GetProgramAccountsFilter } from "@solana/web3.js";
import { CouponVault, TOKEN_2022, X_DECIMALS, USDC_DECIMALS, type MarketDeployment, type Side } from "../vault/sdk";
import { specBySymbol } from "../perps/markets";

/** Pyth push oracle: one PriceUpdateV2 account per (shard, feed), kept fresh by the Pyth operators */
export const PYTH_PUSH_ORACLE = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
export function pythFeedAccount(feedHex: string, shard = 0) {
  const sh = Buffer.alloc(2);
  sh.writeUInt16LE(shard);
  return PublicKey.findProgramAddressSync([sh, Buffer.from(feedHex, "hex")], PYTH_PUSH_ORACLE)[0];
}
/** the xStock's Pyth feed id (hex) a lend market is priced from */
export const lendFeed = (symbol: string) => specBySymbol(symbol)?.feedId ?? null;

export type ProDeployment = {
  cluster: string;
  lend: string;
  desk: string;
  keeper: string;
  /** coupons listed for borrowing, by symbol */
  lendMarkets: string[];
};

const W = (pubkey: PublicKey, isWritable = true): AccountMeta => ({ pubkey, isSigner: false, isWritable });
const R = (pubkey: PublicKey) => W(pubkey, false);
const S = (pubkey: PublicKey, isWritable = true): AccountMeta => ({ pubkey, isSigner: true, isWritable });
const u64 = (v: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(v); return b; };
const i64 = (v: bigint) => { const b = Buffer.alloc(8); b.writeBigInt64LE(v); return b; };
const u16 = (v: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
const pda = (seeds: (Buffer | Uint8Array)[], pid: PublicKey) => PublicKey.findProgramAddressSync(seeds, pid)[0];

export const LendIx = { InitConfig: 0, AddMarket: 1, SetParams: 2, Deposit: 3, Withdraw: 4, OpenLoan: 5, AddCollateral: 6, WithdrawCollateral: 7, Borrow: 8, Repay: 9, Harvest: 10, SellIncome: 11, Liquidate: 12, Poke: 13, CloseLoan: 14, SetOracle: 15 } as const;
export type LendOracle = { address: PublicKey; feed: string; capBps: number; maxAge: number; maxConfBps: number; depthBps: number };
export function parseLendOracle(address: PublicKey, d: Buffer): LendOracle | null {
  if (d.length < 80 || d.subarray(0, 8).toString() !== "CPNLORC1") return null;
  return { address, feed: d.subarray(8, 40).toString("hex"), capBps: d.readUInt16LE(40), maxAge: d.readUInt32LE(42), maxConfBps: d.readUInt16LE(46), depthBps: d.readUInt16LE(48) };
}
export const DeskIx = { InitConfig: 0, SetConfig: 1, Place: 2, Cancel: 3, Fill: 4, Close: 5, Sweep: 6 } as const;
export const OrderKind = { Limit: 0, Twap: 1, Recurring: 2 } as const;
/** the coupon_lend program id coupon_desk reads slice price references from (LEND_ID in the program) */
export const DESK_LEND_ID = new PublicKey("AaUBb6jigB8uEHhr6VJER5DQBRRZPsiZaqet7fwec2H");
/** worst price against that reference a keeper filled slice may take (SLICE_MAX_BPS) */
export const SLICE_MAX_BPS = 300;
export const OrderSide = { Buy: 0, Sell: 1 } as const;
export const OrderStatus = { Open: 0, Done: 1, Cancelled: 2 } as const;
export const INDEX_ONE = 10n ** 18n;
export const YEAR = 365 * 24 * 3600;
export const LIQ_CEILING_BPS = 7000;

export const PRO_ERRORS: Record<number, string> = {
  40: "This slice is not due yet.",
  41: "The order has expired.",
  42: "That would take the loan past its borrow limit.",
  43: "The loan is healthy, so it cannot be liquidated.",
  44: "The lending pool does not have that much USDC free right now.",
  45: "The order is no longer open.",
  46: "Those order settings are not allowed.",
  47: "New borrowing is paused.",
  48: "Only the keeper can fill this order.",
  49: "Repay the loan before closing it.",
  50: "Nothing to do.",
  51: "The pool price is past your limit.",
  52: "The Pyth price is too old. Try again in a moment.",
  53: "The Pyth price is too uncertain right now. Try again in a moment.",
  54: "The Pyth price update is not fully verified.",
  55: "This market has no Pyth price yet, so it cannot be priced.",
  56: "This market has reached its borrow cap for the pool's depth.",
};

// ---------------- coupon_lend ----------------
export type LendConfig = {
  admin: PublicKey; usdc: PublicKey; shares: bigint; debtScaled: bigint; index: bigint; last: number;
  baseBps: number; slopeBps: number; jumpBps: number; kinkBps: number; paused: boolean; badDebt: bigint; interest: bigint;
};
export type LendMarket = {
  address: PublicKey; vmarket: PublicKey; x: PublicKey; p: PublicKey; d: PublicKey; dPool: PublicKey; pPool: PublicKey;
  ltvBps: number; liqBps: number; bonusBps: number; riskD: bigint; riskP: bigint; riskTs: number; collateral: bigint; income: bigint;
};
export type Loan = {
  address: PublicKey; owner: PublicKey; market: PublicKey; collateral: bigint; debtScaled: bigint; borrowed: bigint;
  repaidIncome: bigint; harvestedX: bigint; opened: number; escBump: number;
};

export function parseLendConfig(d: Buffer): LendConfig {
  return {
    admin: new PublicKey(d.subarray(8, 40)), usdc: new PublicKey(d.subarray(40, 72)), shares: d.readBigUInt64LE(72),
    debtScaled: d.readBigUInt64LE(80) + (d.readBigUInt64LE(88) << 64n), index: d.readBigUInt64LE(96) + (d.readBigUInt64LE(104) << 64n),
    last: Number(d.readBigInt64LE(112)), baseBps: d.readUInt16LE(120), slopeBps: d.readUInt16LE(122), jumpBps: d.readUInt16LE(124), kinkBps: d.readUInt16LE(126),
    paused: d[128] === 1, badDebt: d.readBigUInt64LE(130), interest: d.readBigUInt64LE(138),
  };
}
export function parseLendMarket(address: PublicKey, d: Buffer): LendMarket {
  const pk = (o: number) => new PublicKey(d.subarray(o, o + 32));
  return {
    address, vmarket: pk(8), x: pk(40), p: pk(72), d: pk(104), dPool: pk(136), pPool: pk(168),
    ltvBps: d.readUInt16LE(200), liqBps: d.readUInt16LE(202), bonusBps: d.readUInt16LE(204),
    riskD: d.readBigUInt64LE(206), riskP: d.readBigUInt64LE(214), riskTs: Number(d.readBigInt64LE(222)), collateral: d.readBigUInt64LE(230), income: d.readBigUInt64LE(238),
  };
}
export function parseLoan(address: PublicKey, d: Buffer): Loan {
  return {
    address, owner: new PublicKey(d.subarray(8, 40)), market: new PublicKey(d.subarray(40, 72)), collateral: d.readBigUInt64LE(72),
    debtScaled: d.readBigUInt64LE(80) + (d.readBigUInt64LE(88) << 64n), borrowed: d.readBigUInt64LE(96), repaidIncome: d.readBigUInt64LE(104),
    harvestedX: d.readBigUInt64LE(112), opened: Number(d.readBigInt64LE(120)), escBump: d[128],
  };
}

/** borrow APR in bps at utilization u (0..1), the same curve the program uses */
export function borrowRateBps(c: Pick<LendConfig, "baseBps" | "slopeBps" | "jumpBps" | "kinkBps">, u: number) {
  const ub = Math.floor(u * 10_000);
  let r = c.baseBps + Math.floor((c.slopeBps * Math.min(ub, c.kinkBps)) / 10_000);
  if (ub > c.kinkBps) r += Math.floor((c.jumpBps * (ub - c.kinkBps)) / 10_000);
  return r;
}
/** current index projected to `now` (seconds) like Config::accrue */
export function projectIndex(c: LendConfig, cash: bigint, now: number) {
  const dt = BigInt(Math.max(0, Math.floor(now) - c.last));
  const debt = (c.debtScaled * c.index) / INDEX_ONE;
  if (dt === 0n || debt === 0n) return c.index;
  const u = Number((debt * 10_000n) / (debt + cash)) / 10_000;
  const r = BigInt(borrowRateBps(c, u));
  return c.index + (c.index * r * dt) / (10_000n * BigInt(YEAR));
}
export const loanDebt = (l: Pick<Loan, "debtScaled">, index: bigint) => (l.debtScaled * index + INDEX_ONE - 1n) / INDEX_ONE;

export class LendClient {
  readonly pid: PublicKey;
  constructor(readonly v: CouponVault, lendId: string | PublicKey) { this.pid = new PublicKey(lendId); }
  get config() { return pda([Buffer.from("config")], this.pid); }
  get auth() { return pda([Buffer.from("auth")], this.pid); }
  get poolUsdc() { return this.v.ata(this.v.usdc, this.auth); }
  market(d: PublicKey) { return pda([Buffer.from("lmarket"), d.toBuffer()], this.pid); }
  loan(market: PublicKey, owner: PublicKey) { return pda([Buffer.from("loan"), market.toBuffer(), owner.toBuffer()], this.pid); }
  escrow(loan: PublicKey) { return pda([Buffer.from("esc"), loan.toBuffer()], this.pid); }
  lender(owner: PublicKey) { return pda([Buffer.from("lender"), owner.toBuffer()], this.pid); }
  oracle(lmarket: PublicKey) { return pda([Buffer.from("oracle"), lmarket.toBuffer()], this.pid); }
  /** Pyth account a market prices from: the push feed of its xStock (shard 0) */
  pyth(m: MarketDeployment) {
    const f = lendFeed(m.symbol);
    return f ? pythFeedAccount(f) : PublicKey.default;
  }
  /** oracle and Pyth accounts, in the order every pricing instruction takes them */
  private px(m: MarketDeployment, lmarket: PublicKey) { return [R(this.oracle(lmarket)), R(this.pyth(m))]; }
  private ix(data: Buffer, keys: AccountMeta[]) { return new TransactionInstruction({ programId: this.pid, keys, data }); }
  private head(actor: PublicKey): AccountMeta[] {
    return [S(actor), W(this.config), W(this.poolUsdc), R(this.v.usdc), R(this.auth), R(TOKEN_2022), R(SystemProgram.programId)];
  }
  /** every account of a loan the instructions below need */
  loanKeys(m: MarketDeployment, owner: PublicKey) {
    const k = this.v.keys(m);
    const market = this.market(k.d);
    const loan = this.loan(market, owner);
    const esc = this.escrow(loan);
    return { ...k, lmarket: market, loan, esc, escD: this.v.ata(k.d, esc), escX: this.v.ata(k.x, esc), escP: this.v.ata(k.p, esc), escU: this.v.ata(this.v.usdc, esc),
      escDLp: k.lp ? this.v.ata(k.lp, esc) : null, escPLp: k.pLp ? this.v.ata(k.pLp, esc) : null,
      dRes: this.v.ata(k.d, k.pool), dUsdc: this.v.ata(this.v.usdc, k.pool), pRes: this.v.ata(k.p, k.pPool), pUsdc: this.v.ata(this.v.usdc, k.pPool) };
  }

  initConfig(admin: PublicKey, base: number, slope: number, jump: number, kink: number) {
    return [
      this.v.ensureAta(admin, this.v.usdc, this.auth),
      this.ix(Buffer.concat([Buffer.from([LendIx.InitConfig]), u16(base), u16(slope), u16(jump), u16(kink)]), [S(admin), W(this.config), R(this.v.usdc), R(this.auth), R(this.poolUsdc), R(SystemProgram.programId)]),
    ];
  }
  addMarket(admin: PublicKey, m: MarketDeployment, ltv: number, liq: number, bonus: number) {
    const k = this.loanKeys(m, admin);
    return this.ix(Buffer.concat([Buffer.from([LendIx.AddMarket]), u16(ltv), u16(liq), u16(bonus)]), [
      S(admin), R(this.config), W(k.lmarket), R(k.market), R(k.d), R(k.pool), R(k.dRes), R(k.dUsdc), R(k.pPool), R(k.pRes), R(k.pUsdc), R(SystemProgram.programId),
    ]);
  }
  setParams(admin: PublicKey, rate: [number, number, number, number], paused: boolean, risk?: { m: MarketDeployment; ltv: number; liq: number; bonus: number }) {
    const data = [Buffer.from([LendIx.SetParams]), ...rate.map(u16), Buffer.from([paused ? 1 : 0])];
    const keys = [S(admin, false), W(this.config), R(this.poolUsdc)];
    if (risk) {
      data.push(u16(risk.ltv), u16(risk.liq), u16(risk.bonus));
      keys.push(W(this.market(new PublicKey(risk.m.dMint))));
    }
    return this.ix(Buffer.concat(data), keys);
  }
  deposit(lender: PublicKey, usdc: bigint) {
    return this.ix(Buffer.concat([Buffer.from([LendIx.Deposit]), u64(usdc)]), [...this.head(lender), W(this.lender(lender)), W(this.v.ata(this.v.usdc, lender))]);
  }
  withdraw(lender: PublicKey, shares: bigint) {
    return [this.v.ensureAta(lender, this.v.usdc, lender), this.ix(Buffer.concat([Buffer.from([LendIx.Withdraw]), u64(shares)]), [...this.head(lender), W(this.lender(lender)), W(this.v.ata(this.v.usdc, lender))])];
  }
  /** loan account plus the escrow's token accounts (coupon, xStock, share, USDC and both LP mints) */
  openLoan(owner: PublicKey, m: MarketDeployment) {
    const k = this.loanKeys(m, owner);
    const atas = [k.d, k.x, k.p, this.v.usdc, k.lp, k.pLp].filter((x): x is PublicKey => !!x).map((mint) => this.v.ensureAta(owner, mint, k.esc));
    return [...atas, this.ix(Buffer.from([LendIx.OpenLoan]), [S(owner), R(this.config), R(k.lmarket), W(k.loan), R(k.esc), R(SystemProgram.programId)])];
  }
  addCollateral(owner: PublicKey, m: MarketDeployment, d: bigint) {
    const k = this.loanKeys(m, owner);
    const od = this.v.ata(k.d, owner);
    return this.ix(Buffer.concat([Buffer.from([LendIx.AddCollateral]), u64(d)]), [
      ...this.head(owner), W(k.lmarket), W(k.loan), R(k.esc), W(od), W(k.escD), R(k.d), ...this.v.hookAccounts(m, [od, k.escD]),
    ]);
  }
  withdrawCollateral(owner: PublicKey, m: MarketDeployment, d: bigint) {
    const k = this.loanKeys(m, owner);
    const od = this.v.ata(k.d, owner);
    return [this.v.ensureAta(owner, k.d, owner), this.ix(Buffer.concat([Buffer.from([LendIx.WithdrawCollateral]), u64(d)]), [
      ...this.head(owner), W(k.lmarket), W(k.loan), R(k.esc), W(od), W(k.escD), R(k.d), R(k.dRes), R(k.dUsdc), ...this.px(m, k.lmarket), ...this.v.hookAccounts(m, [k.escD, od]),
    ])];
  }
  borrow(owner: PublicKey, m: MarketDeployment, usdc: bigint) {
    const k = this.loanKeys(m, owner);
    return [this.v.ensureAta(owner, this.v.usdc, owner), this.ix(Buffer.concat([Buffer.from([LendIx.Borrow]), u64(usdc)]), [
      ...this.head(owner), W(k.lmarket), W(k.loan), W(this.v.ata(this.v.usdc, owner)), R(k.dRes), R(k.dUsdc), ...this.px(m, k.lmarket),
    ])];
  }
  repay(payer: PublicKey, loan: PublicKey, usdc: bigint) {
    return this.ix(Buffer.concat([Buffer.from([LendIx.Repay]), u64(usdc)]), [...this.head(payer), W(loan), W(this.v.ata(this.v.usdc, payer))]);
  }
  harvest(keeper: PublicKey, m: MarketDeployment, owner: PublicKey) {
    const k = this.loanKeys(m, owner);
    return this.ix(Buffer.from([LendIx.Harvest]), [
      S(keeper), R(this.config), R(k.lmarket), W(k.loan), W(k.esc), R(this.v.vaultId), R(this.v.config), W(k.market), W(this.v.pos(k.market, k.escD)),
      R(k.x), W(k.p), W(k.d), W(k.escX), W(k.escP), W(k.escD), W(this.v.ata(k.x, this.v.auth)), R(this.v.auth), R(TOKEN_2022), R(SystemProgram.programId),
    ]);
  }
  /** coupon_market trade accounts with `user` trading, in coupon_market order */
  tradeSlice(user: PublicKey, m: MarketDeployment, side: Side): AccountMeta[] {
    const keys = this.v.tradeKeys(user, m, side);
    keys[0] = W(user); // the PDA signs inside the program
    return keys;
  }
  sellIncome(keeper: PublicKey, m: MarketDeployment, owner: PublicKey, side: Side) {
    const k = this.loanKeys(m, owner);
    return this.ix(Buffer.from([LendIx.SellIncome, side === "d" ? 0 : 1]), [
      ...this.head(keeper), W(k.lmarket), W(k.loan), W(this.v.ata(this.v.usdc, owner)), ...this.px(m, k.lmarket), R(this.v.marketId), ...this.tradeSlice(k.esc, m, side),
    ]);
  }
  liquidate(liquidator: PublicKey, m: MarketDeployment, owner: PublicKey, usdc: bigint) {
    const k = this.loanKeys(m, owner);
    const ld = this.v.ata(k.d, liquidator);
    return [this.v.ensureAta(liquidator, k.d, liquidator), this.ix(Buffer.concat([Buffer.from([LendIx.Liquidate]), u64(usdc)]), [
      ...this.head(liquidator), W(k.lmarket), W(k.loan), R(k.esc), W(this.v.ata(this.v.usdc, liquidator)), W(ld), W(k.escD), R(k.d), R(k.dRes), R(k.dUsdc), ...this.px(m, k.lmarket), ...this.v.hookAccounts(m, [k.escD, ld]),
    ])];
  }
  poke(who: PublicKey, m: MarketDeployment) {
    const k = this.loanKeys(m, who);
    return this.ix(Buffer.from([LendIx.Poke]), [S(who, false), W(k.lmarket), R(k.dRes), R(k.dUsdc), R(k.pRes), R(k.pUsdc), R(this.config), ...this.px(m, k.lmarket)]);
  }
  /** admin: name the market's Pyth feed and its bounds (coupon cap, max age, max confidence, pool depth cap) */
  setOracle(admin: PublicKey, m: MarketDeployment, a: { feed: string; capBps: number; maxAge: number; maxConfBps: number; depthBps: number }) {
    const lm = this.market(new PublicKey(m.dMint));
    const age = Buffer.alloc(4);
    age.writeUInt32LE(a.maxAge);
    return this.ix(Buffer.concat([Buffer.from([LendIx.SetOracle]), Buffer.from(a.feed, "hex"), u16(a.capBps), age, u16(a.maxConfBps), u16(a.depthBps)]), [
      S(admin), R(this.config), R(lm), W(this.oracle(lm)), R(SystemProgram.programId),
    ]);
  }
  async readOracles(conn: Connection, ms: MarketDeployment[]) {
    const keys = ms.map((m) => this.oracle(this.market(new PublicKey(m.dMint))));
    const infos = await conn.getMultipleAccountsInfo(keys);
    return ms.map((m, i) => ({ m, oracle: infos[i] ? parseLendOracle(keys[i], infos[i]!.data) : null }));
  }
  closeLoan(owner: PublicKey, m: MarketDeployment) {
    const k = this.loanKeys(m, owner);
    const od = this.v.ata(k.d, owner);
    return [
      ...[k.d, k.x, k.p, this.v.usdc].map((mint) => this.v.ensureAta(owner, mint, owner)),
      this.ix(Buffer.from([LendIx.CloseLoan]), [
        ...this.head(owner), W(k.lmarket), W(k.loan), W(k.esc), R(k.d), W(od), W(k.escD), R(k.x), W(this.v.ata(k.x, owner)), W(k.escX), R(k.p), W(this.v.ata(k.p, owner)), W(k.escP),
        W(this.v.ata(this.v.usdc, owner)), W(k.escU), W(k.escDLp ?? k.escD), W(k.escPLp ?? k.escP), ...this.v.hookAccounts(m, [k.escD, od]),
      ]),
    ];
  }

  async readConfig(conn: Connection) {
    const [c, cash] = await conn.getMultipleAccountsInfo([this.config, this.poolUsdc]);
    if (!c) return null;
    return { config: parseLendConfig(c.data), cash: cash && cash.data.length >= 72 ? cash.data.readBigUInt64LE(64) : 0n };
  }
  async readMarkets(conn: Connection, ms: MarketDeployment[]) {
    const keys = ms.map((m) => this.market(new PublicKey(m.dMint)));
    const infos = await conn.getMultipleAccountsInfo(keys);
    return ms.map((m, i) => ({ m, market: infos[i] ? parseLendMarket(keys[i], infos[i]!.data) : null }));
  }
  async readLoans(conn: Connection, owner?: PublicKey) {
    const filters: GetProgramAccountsFilter[] = [{ dataSize: 144 }];
    if (owner) filters.push({ memcmp: { offset: 8, bytes: owner.toBase58() } });
    const rows = await conn.getProgramAccounts(this.pid, { filters });
    return rows.filter((r) => r.account.data.subarray(0, 8).toString() === "CPNLOAN1").map((r) => parseLoan(r.pubkey, r.account.data));
  }
  async readLender(conn: Connection, owner: PublicKey) {
    const a = await conn.getAccountInfo(this.lender(owner));
    return a ? { shares: a.data.readBigUInt64LE(40), basis: a.data.readBigUInt64LE(48) } : null;
  }
}

// ---------------- coupon_desk ----------------
export type Order = {
  address: PublicKey; owner: PublicKey; vmarket: PublicKey; mint: PublicKey; isD: boolean; side: number; kind: number; status: number;
  id: bigint; totalIn: bigint; remaining: bigint; limitPx: bigint; slices: number; filled: number; interval: number; nextAt: number;
  expires: number; outTotal: bigint; created: number; lastFill: number;
};
export function parseOrder(address: PublicKey, d: Buffer): Order {
  const pk = (o: number) => new PublicKey(d.subarray(o, o + 32));
  return {
    address, owner: pk(8), vmarket: pk(40), mint: pk(72), isD: d[104] === 1, side: d[105], kind: d[106], status: d[107], id: d.readBigUInt64LE(112),
    totalIn: d.readBigUInt64LE(120), remaining: d.readBigUInt64LE(128), limitPx: d.readBigUInt64LE(136), slices: d.readUInt16LE(144), filled: d.readUInt16LE(146),
    interval: Number(d.readBigInt64LE(152)), nextAt: Number(d.readBigInt64LE(160)), expires: Number(d.readBigInt64LE(168)), outTotal: d.readBigUInt64LE(176),
    created: Number(d.readBigInt64LE(184)), lastFill: Number(d.readBigInt64LE(192)),
  };
}
export type PlaceArgs = {
  id: bigint; kind: number; side: number; totalIn: bigint; limitPx: bigint; slices: number; interval: number; startAt: number; expires: number;
};

export class DeskClient {
  readonly pid: PublicKey;
  constructor(readonly v: CouponVault, deskId: string | PublicKey) { this.pid = new PublicKey(deskId); }
  get config() { return pda([Buffer.from("config")], this.pid); }
  desk(owner: PublicKey) { return pda([Buffer.from("desk"), owner.toBuffer()], this.pid); }
  order(owner: PublicKey, id: bigint) { return pda([Buffer.from("order"), owner.toBuffer(), u64(id)], this.pid); }
  private ix(data: Buffer, keys: AccountMeta[]) { return new TransactionInstruction({ programId: this.pid, keys, data }); }
  initConfig(admin: PublicKey, keeper: PublicKey) {
    return this.ix(Buffer.from([DeskIx.InitConfig]), [S(admin), W(this.config), R(this.v.usdc), R(keeper), R(SystemProgram.programId)]);
  }
  setConfig(admin: PublicKey, keeper: PublicKey, paused: boolean) {
    return this.ix(Buffer.from([DeskIx.SetConfig, paused ? 1 : 0]), [S(admin, false), W(this.config), R(keeper)]);
  }
  /** the desk's token accounts for one side of a market (the trade needs all of them) */
  deskAtas(payer: PublicKey, owner: PublicKey, m: MarketDeployment, side: Side) {
    const desk = this.desk(owner);
    const k = this.v.keys(m);
    const t = this.v.side(m, side);
    return [t.mint, this.v.usdc, t.lp, side === "d" ? k.x : null].filter((x): x is PublicKey => !!x).map((mint) => this.v.ensureAta(payer, mint, desk));
  }
  place(owner: PublicKey, m: MarketDeployment, side: Side, a: PlaceArgs) {
    const desk = this.desk(owner);
    const k = this.v.keys(m);
    const t = this.v.side(m, side);
    const src = a.side === OrderSide.Buy ? this.v.usdc : t.mint;
    const osrc = this.v.ata(src, owner), dsrc = this.v.ata(src, desk);
    const data = Buffer.concat([
      Buffer.from([DeskIx.Place]), u64(a.id), Buffer.from([a.kind, a.side]), u64(a.totalIn), u64(a.limitPx), u16(a.slices), i64(BigInt(a.interval)), i64(BigInt(a.startAt)), i64(BigInt(a.expires)),
    ]);
    const hook = side === "d" && a.side === OrderSide.Sell ? this.v.hookAccounts(m, [osrc, dsrc]) : [];
    return [
      ...this.deskAtas(owner, owner, m, side),
      ...(a.side === OrderSide.Buy ? [this.v.ensureAta(owner, t.mint, owner)] : [this.v.ensureAta(owner, this.v.usdc, owner)]),
      this.ix(data, [S(owner), R(this.config), W(this.order(owner, a.id)), W(desk), W(osrc), W(dsrc), R(src), R(TOKEN_2022), R(SystemProgram.programId), R(k.market), R(t.pool), ...hook]),
    ];
  }
  cancel(owner: PublicKey, m: MarketDeployment, o: Pick<Order, "id" | "side" | "isD">) {
    const desk = this.desk(owner);
    const t = this.v.side(m, o.isD ? "d" : "p");
    const src = o.side === OrderSide.Buy ? this.v.usdc : t.mint;
    const osrc = this.v.ata(src, owner), dsrc = this.v.ata(src, desk);
    const hook = o.isD && o.side === OrderSide.Sell ? this.v.hookAccounts(m, [dsrc, osrc]) : [];
    return [this.v.ensureAta(owner, src, owner), this.ix(Buffer.from([DeskIx.Cancel]), [S(owner), R(this.config), W(this.order(owner, o.id)), R(desk), W(osrc), W(dsrc), R(src), R(TOKEN_2022), ...hook])];
  }
  /** `lendPid`: coupon_lend, whose market is the price reference keeper filled slices are bounded by */
  fill(keeper: PublicKey, m: MarketDeployment, o: Pick<Order, "owner" | "id" | "side" | "isD"> & { kind?: number }, amountIn: bigint, minOut: bigint, lendPid?: PublicKey) {
    const desk = this.desk(o.owner);
    const side: Side = o.isD ? "d" : "p";
    const t = this.v.side(m, side);
    const out = o.side === OrderSide.Buy ? t.mint : this.v.usdc;
    const oout = this.v.ata(out, o.owner);
    const slice = this.v.tradeKeys(desk, m, side);
    slice[0] = W(desk);
    const after = o.isD && o.side === OrderSide.Buy ? this.v.hookAccounts(m, [this.v.ata(t.mint, desk), oout]) : [];
    return this.ix(Buffer.concat([Buffer.from([DeskIx.Fill]), u64(amountIn), u64(minOut)]), [
      S(keeper), R(this.config), W(this.order(o.owner, o.id)), W(desk), W(oout), R(out), R(this.v.marketId), ...slice, ...after,
      ...(o.kind !== undefined && o.kind !== OrderKind.Limit ? [R(pda([Buffer.from("lmarket"), new PublicKey(m.dMint).toBuffer()], lendPid ?? DESK_LEND_ID))] : []),
    ]);
  }
  close(owner: PublicKey, id: bigint) {
    return this.ix(Buffer.from([DeskIx.Close]), [S(owner), W(this.order(owner, id))]);
  }
  sweep(who: PublicKey, owner: PublicKey, m: MarketDeployment) {
    const k = this.v.keys(m);
    const desk = this.desk(owner);
    return [this.v.ensureAta(who, k.x, owner), this.ix(Buffer.from([DeskIx.Sweep]), [S(who, false), R(desk), R(owner), W(this.v.ata(k.x, desk)), W(this.v.ata(k.x, owner)), R(k.x), R(TOKEN_2022)])];
  }
  async readOrders(conn: Connection, owner?: PublicKey) {
    const filters: GetProgramAccountsFilter[] = [{ dataSize: 208 }];
    if (owner) filters.push({ memcmp: { offset: 8, bytes: owner.toBase58() } });
    const rows = await conn.getProgramAccounts(this.pid, { filters });
    return rows.filter((r) => r.account.data.subarray(0, 8).toString() === "CPNDORD1").map((r) => parseOrder(r.pubkey, r.account.data));
  }
}

/** price in USDC per whole token from raw reserves (token 8 decimals, USDC 6) */
export const poolPrice = (resTok: bigint, resUsdc: bigint) => (resTok > 0n ? Number(resUsdc) / 1e6 / (Number(resTok) / 10 ** X_DECIMALS) : null);
/** micro USDC per whole token, the unit limit prices use on chain */
export const toMicroPx = (usd: number) => BigInt(Math.round(usd * 10 ** USDC_DECIMALS));
