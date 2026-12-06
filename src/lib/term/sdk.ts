// Client for coupon_term (time aware coupon pools). Same builders for the app and the scripts.
import { Buffer } from "buffer";
import { ComputeBudgetProgram, PublicKey, SystemProgram, TransactionInstruction, type AccountMeta } from "@solana/web3.js";
import { CouponVault, TOKEN_2022, type MarketDeployment } from "../vault/sdk";
import type { TermPoolState } from "./core";

export type TermDeployment = { cluster: string; program: string; keeper: string; pools: Record<string, { lp: string; initSig?: string }> };

const u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
const W = (pubkey: PublicKey, isWritable = true): AccountMeta => ({ pubkey, isSigner: false, isWritable });
const R = (pubkey: PublicKey) => W(pubkey, false);
const S = (pubkey: PublicKey, isWritable = true): AccountMeta => ({ pubkey, isSigner: true, isWritable });
const i128 = (b: Buffer, o: number) => b.readBigUInt64LE(o) + (b.readBigInt64LE(o + 8) << 64n);

export const TermIx = { InitConfig: 0, InitPool: 1, Sell: 2, Buy: 3, Add: 4, Remove: 5, SetTerms: 6, ClaimIncome: 7, SetKeeper: 8 } as const;

export function readTermPool(d: Buffer, rd: bigint, ru: bigint, supply: bigint): TermPoolState | null {
  if (d.length < 232 || d.subarray(0, 8).toString() !== "CPNTPOL1") return null;
  return {
    scalarRoot: Number(i128(d, 144)) / 1e18, lnRate: Number(i128(d, 160)) / 1e18, face: Number(d.readBigUInt64LE(176)) / 1e6,
    payoutTs: Number(d.readBigInt64LE(184)), nextTs: Number(d.readBigInt64LE(192)), termsTs: Number(d.readBigInt64LE(200)), incomeX: Number(d.readBigUInt64LE(208)) / 1e8,
    volume: Number(d.readBigUInt64LE(216)) / 1e6, trades: Number(d.readBigUInt64LE(224)),
    rd: Number(rd) / 1e8, ru: Number(ru) / 1e6, supply: Number(supply) / 1e8,
  };
}

export class TermClient {
  readonly id: PublicKey;
  constructor(readonly vault: CouponVault, readonly dep: TermDeployment) { this.id = new PublicKey(dep.program); }
  get config() { return PublicKey.findProgramAddressSync([Buffer.from("config")], this.id)[0]; }
  pool(d: PublicKey) { return PublicKey.findProgramAddressSync([Buffer.from("tpool"), d.toBuffer()], this.id)[0]; }
  keys(m: MarketDeployment) {
    const k = this.vault.keys(m);
    const pool = this.pool(k.d);
    const lp = this.dep.pools[m.symbol]?.lp ? new PublicKey(this.dep.pools[m.symbol].lp) : null;
    return { ...k, tpool: pool, tlp: lp, poolD: this.vault.ata(k.d, pool), poolU: this.vault.ata(this.vault.usdc, pool), poolX: this.vault.ata(k.x, pool) };
  }
  private cu() { return ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }); }
  private ix(data: Buffer, keys: AccountMeta[]) { return new TransactionInstruction({ programId: this.id, data, keys }); }

  initConfig(admin: PublicKey) { return this.ix(Buffer.from([TermIx.InitConfig]), [S(admin), W(this.config), R(this.vault.usdc), R(SystemProgram.programId)]); }
  /** pool token accounts (owned by the pool PDA) */
  poolAtas(payer: PublicKey, m: MarketDeployment) {
    const k = this.keys(m);
    return [this.vault.ensureAta(payer, k.d, k.tpool), this.vault.ensureAta(payer, this.vault.usdc, k.tpool), this.vault.ensureAta(payer, k.x, k.tpool)];
  }
  initPool(admin: PublicKey, m: MarketDeployment, a: { d: bigint; usdc: bigint; face: bigint; payoutTs: number; nextTs: number; rootE6: bigint; apyBps: bigint }) {
    const k = this.keys(m);
    const v = this.vault;
    const adD = v.ata(k.d, admin);
    return [
      this.cu(),
      v.ensureAta(admin, k.tlp!, admin),
      this.ix(Buffer.concat([Buffer.from([TermIx.InitPool]), u64(a.d), u64(a.usdc), u64(a.face), u64(BigInt(a.payoutTs)), u64(BigInt(a.nextTs)), u64(a.rootE6), u64(a.apyBps)]), [
        S(admin), R(this.config), R(k.market), R(k.d), R(v.usdc), W(k.tpool), W(k.poolD), W(k.poolU), W(k.tlp!), W(adD), W(v.ata(v.usdc, admin)), W(v.ata(k.tlp!, admin)),
        R(TOKEN_2022), R(SystemProgram.programId), R(k.x), R(k.poolX), ...v.hookAccounts(m, [adD, k.poolD]),
      ]),
    ];
  }
  private trade(user: PublicKey, m: MarketDeployment, tag: number, args: bigint[]) {
    const k = this.keys(m);
    const v = this.vault;
    const ud = v.ata(k.d, user);
    return [
      this.cu(),
      ...[k.d, v.usdc, k.tlp!, k.x].map((mint) => v.ensureAta(user, mint, user)),
      this.ix(Buffer.concat([Buffer.from([tag]), ...args.map(u64)]), [
        S(user), R(this.config), W(k.tpool), R(k.d), R(v.usdc), W(k.poolD), W(k.poolU), W(k.tlp!), W(ud), W(v.ata(v.usdc, user)), W(v.ata(k.tlp!, user)),
        R(TOKEN_2022), R(k.market), R(k.x), W(k.poolX), W(v.ata(k.x, user)), ...v.hookAccounts(m, [ud, k.poolD]),
      ]),
    ];
  }
  sell(user: PublicKey, m: MarketDeployment, dIn: bigint, minUsdc: bigint) { return this.trade(user, m, TermIx.Sell, [dIn, minUsdc]); }
  buy(user: PublicKey, m: MarketDeployment, dOut: bigint, maxUsdc: bigint) { return this.trade(user, m, TermIx.Buy, [dOut, maxUsdc]); }
  add(user: PublicKey, m: MarketDeployment, dIn: bigint, usdcMax: bigint, minLp: bigint) { return this.trade(user, m, TermIx.Add, [dIn, usdcMax, minLp]); }
  remove(user: PublicKey, m: MarketDeployment, lp: bigint, minD: bigint, minUsdc: bigint) { return this.trade(user, m, TermIx.Remove, [lp, minD, minUsdc]); }
  setTerms(keeper: PublicKey, m: MarketDeployment, face: bigint, payoutTs: number, nextTs: number) {
    const k = this.keys(m);
    return this.ix(Buffer.concat([Buffer.from([TermIx.SetTerms]), u64(face), u64(BigInt(payoutTs)), u64(BigInt(nextTs))]), [S(keeper), R(this.config), W(k.tpool), R(k.market)]);
  }
  claimIncome(caller: PublicKey, m: MarketDeployment) {
    const k = this.keys(m);
    const v = this.vault;
    return this.ix(Buffer.from([TermIx.ClaimIncome]), [
      S(caller), W(k.tpool), R(v.vaultId), R(v.config), W(k.market), W(v.pos(k.market, k.poolD)), R(k.x), R(k.p), R(k.d), W(k.poolX), R(k.poolD), W(v.ata(k.x, v.auth)), R(v.auth), R(TOKEN_2022), R(SystemProgram.programId),
    ]);
  }
  /** pool account + reserves + LP supply for each market with a term pool */
  readKeys(ms: MarketDeployment[]) {
    return ms.flatMap((m) => { const k = this.keys(m); return [k.tpool, k.poolD, k.poolU, k.tlp ?? k.tpool]; });
  }
  parse(ms: MarketDeployment[], infos: (Buffer | null | undefined)[]) {
    const out: Record<string, TermPoolState> = {};
    ms.forEach((m, i) => {
      const [p, d, u, lp] = infos.slice(i * 4, i * 4 + 4);
      if (!p || !d || !u || !lp) return;
      const s = readTermPool(p, d.readBigUInt64LE(64), u.readBigUInt64LE(64), lp.readBigUInt64LE(36));
      if (s) out[m.symbol] = s;
    });
    return out;
  }
}
