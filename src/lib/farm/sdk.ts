// Client for coupon_farm (stake LP, earn swept USDC) and coupon_earn (one tap auto compounding
// vaults on share pools). Same builders for the app and the devnet scripts.
import { Buffer } from "buffer";
import { ComputeBudgetProgram, Connection, PublicKey, SystemProgram, TransactionInstruction, type AccountMeta } from "@solana/web3.js";
import { CouponVault, TOKEN_2022, type MarketDeployment } from "../vault/sdk";
import type { PoolDef } from "../pools/core";

export const ACC_SCALE = 1_000_000_000_000n;
/** reward_rate scale and stream length of coupon_farm: a sweep is paid out linearly over 7 days */
export const RATE_SCALE = 1_000_000_000n;
export const REWARD_PERIOD = 7 * 86_400;
export type FarmDeployment = { cluster: string; programs: { farm: string; earn: string }; admin: string; treasury: string; farms: string[]; vaults: string[]; feeRecipient: string };

const u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const W = (pubkey: PublicKey, isWritable = true): AccountMeta => ({ pubkey, isSigner: false, isWritable });
const R = (pubkey: PublicKey) => W(pubkey, false);
const S = (pubkey: PublicKey, isWritable = true): AccountMeta => ({ pubkey, isSigner: true, isWritable });
const rd = (b: Buffer, o: number) => b.readBigUInt64LE(o);
const rd128 = (b: Buffer, o: number) => rd(b, o) + (rd(b, o + 8) << 64n);

export type FarmState = {
  lpMint: string; pool: string; totalStaked: bigint; totalWeight: bigint; acc: bigint; undistributed: bigint;
  totalSwept: bigint; totalClaimed: bigint; lastSweepTs: number; sweeps: number; createdTs: number; bySource: bigint[];
  rewardRate: bigint; periodFinish: number; lastUpdate: number;
};
export type StakeState = { amount: bigint; weight: bigint; debt: bigint; pending: bigint; claimed: bigint; boostBps: number };
export type VaultState = {
  lpMint: string; mint: string; pool: string; farm: string; feeRecipient: string; feeBps: number; totalShares: bigint; totalLp: bigint;
  harvests: number; lastHarvestTs: number; harvestedUsdc: bigint; feesUsdc: bigint; createdTs: number; deposits: number;
  keeper: string | null; idleUsdc: bigint;
};
export type VaultPos = { shares: bigint; lpIn: bigint };

export function readFarm(d: Buffer): FarmState | null {
  if (d.length < 281 || d.subarray(0, 8).toString() !== "CPNFARM1") return null;
  const pk = (o: number) => new PublicKey(d.subarray(o, o + 32)).toBase58();
  return {
    lpMint: pk(8), pool: pk(40), totalStaked: rd(d, 136), totalWeight: rd(d, 144), acc: rd128(d, 152), undistributed: rd(d, 168), totalSwept: rd(d, 176),
    totalClaimed: rd(d, 184), lastSweepTs: Number(d.readBigInt64LE(192)), sweeps: Number(rd(d, 200)), createdTs: Number(d.readBigInt64LE(208)), bySource: [0, 1, 2, 3].map((i) => rd(d, 216 + i * 8)),
    rewardRate: d.length >= 320 ? rd128(d, 288) : 0n, periodFinish: d.length >= 320 ? Number(d.readBigInt64LE(304)) : 0, lastUpdate: d.length >= 320 ? Number(d.readBigInt64LE(312)) : 0,
  };
}
export function readStake(d: Buffer): StakeState | null {
  if (d.length < 123 || d.subarray(0, 8).toString() !== "CPNFSTK1") return null;
  return { amount: rd(d, 72), weight: rd(d, 80), debt: rd128(d, 88), pending: rd(d, 104), claimed: rd(d, 112), boostBps: d.readUInt16LE(120) };
}
/** Mirrors coupon_farm `Farm::update`: releases the stream up to `now` into acc (or undistributed) */
export function farmAt(f: FarmState, now: number): FarmState {
  const end = Math.min(now, f.periodFinish);
  if (end <= f.lastUpdate || f.rewardRate === 0n) return f;
  const emitted = (f.rewardRate * BigInt(end - f.lastUpdate)) / RATE_SCALE;
  return f.totalWeight === 0n ? { ...f, undistributed: f.undistributed + emitted, lastUpdate: now } : { ...f, acc: f.acc + (emitted * ACC_SCALE) / f.totalWeight, lastUpdate: now };
}
/**
 * Minimum LP a harvest must mint: the USDC it zaps (claimed less the performance fee, plus idle
 * rewards) valued at the pool's current LP price, less `slipBps` for the swap fee and price impact.
 * The keeper quotes this off chain right before sending, so moving the pool first reverts the harvest.
 */
export function harvestMinLp(pending: bigint, feeBps: number, idle: bigint, r: { usdc: bigint; supply: bigint }, slipBps = 200n): bigint {
  const usdc = pending - (pending * BigInt(feeBps)) / 10_000n + idle;
  if (r.usdc === 0n || usdc < 1_000n) return 0n;
  const lp = (usdc * r.supply) / (2n * r.usdc);
  return (lp * (10_000n - slipBps)) / 10_000n;
}
/** USDC still to be paid out by the current stream */
export const streamingOf = (f: FarmState, now: number) => (now >= f.periodFinish ? 0n : (f.rewardRate * BigInt(f.periodFinish - now)) / RATE_SCALE);
/** Claimable USDC of a stake at `now` (seconds), the same number the program pays */
export const pendingOf = (s: StakeState, f: FarmState, now = Math.floor(Date.now() / 1000)) => {
  const g = farmAt(f, now);
  const e = (s.weight * g.acc) / ACC_SCALE;
  return s.pending + (e > s.debt ? e - s.debt : 0n);
};
export function readVault(d: Buffer): VaultState | null {
  if (d.length < 240 || d.subarray(0, 8).toString() !== "CPNEVLT1") return null;
  const pk = (o: number) => new PublicKey(d.subarray(o, o + 32)).toBase58();
  return {
    lpMint: pk(8), mint: pk(40), pool: pk(72), farm: pk(104), feeRecipient: pk(136), feeBps: d.readUInt16LE(168), totalShares: rd(d, 176), totalLp: rd(d, 184),
    harvests: Number(rd(d, 192)), lastHarvestTs: Number(d.readBigInt64LE(200)), harvestedUsdc: rd(d, 208), feesUsdc: rd(d, 216), createdTs: Number(d.readBigInt64LE(224)), deposits: Number(rd(d, 232)),
    keeper: d.length >= 288 && !d.subarray(240, 272).every((x) => x === 0) ? pk(240) : null, idleUsdc: d.length >= 288 ? rd(d, 272) : 0n,
  };
}
export function readVaultPos(d: Buffer): VaultPos | null {
  if (d.length < 89 || d.subarray(0, 8).toString() !== "CPNEPOS1") return null;
  return { shares: rd(d, 72), lpIn: rd(d, 80) };
}

export class FarmClient {
  readonly farmId: PublicKey;
  readonly earnId: PublicKey;
  constructor(readonly vault: CouponVault, readonly dep: FarmDeployment) {
    this.farmId = new PublicKey(dep.programs.farm);
    this.earnId = new PublicKey(dep.programs.earn);
  }
  private pda(seeds: (Buffer | Uint8Array)[], pid: PublicKey) { return PublicKey.findProgramAddressSync(seeds, pid)[0]; }
  get farmConfig() { return this.pda([Buffer.from("config")], this.farmId); }
  get earnConfig() { return this.pda([Buffer.from("config")], this.earnId); }
  farm(lp: PublicKey) { return this.pda([Buffer.from("farm"), lp.toBuffer()], this.farmId); }
  stake(farm: PublicKey, owner: PublicKey) { return this.pda([Buffer.from("stake"), farm.toBuffer(), owner.toBuffer()], this.farmId); }
  vaultOf(lp: PublicKey) { return this.pda([Buffer.from("vault"), lp.toBuffer()], this.earnId); }
  vpos(vault: PublicKey, owner: PublicKey) { return this.pda([Buffer.from("pos"), vault.toBuffer(), owner.toBuffer()], this.earnId); }
  ata = (mint: PublicKey, owner: PublicKey) => this.vault.ata(mint, owner);
  hasFarm = (p: PoolDef) => this.dep.farms.includes(p.id);
  hasVault = (p: PoolDef) => this.dep.vaults.includes(p.id);
  keys(p: PoolDef) {
    const lp = new PublicKey(p.lp), farm = this.farm(lp), vault = this.vaultOf(lp);
    return { lp, mint: new PublicKey(p.mint), pool: new PublicKey(p.pool), farm, stakeVault: this.ata(lp, farm), rewardVault: this.ata(this.vault.usdc, farm), vault };
  }
  private cu = (units = 1_000_000) => ComputeBudgetProgram.setComputeUnitLimit({ units });

  // ---------- coupon_farm ----------
  initFarmConfig(admin: PublicKey) {
    return new TransactionInstruction({ programId: this.farmId, data: Buffer.from([0]), keys: [S(admin), W(this.farmConfig), R(this.vault.usdc), R(SystemProgram.programId)] });
  }
  initFarm(admin: PublicKey, p: PoolDef) {
    const k = this.keys(p);
    return [
      this.vault.ensureAta(admin, k.lp, k.farm),
      this.vault.ensureAta(admin, this.vault.usdc, k.farm),
      new TransactionInstruction({ programId: this.farmId, data: Buffer.from([1]), keys: [S(admin), R(this.farmConfig), W(k.farm), R(k.pool), R(k.lp), R(this.vault.usdc), R(k.stakeVault), R(k.rewardVault), R(SystemProgram.programId)] }),
    ];
  }
  stakeIx(user: PublicKey, p: PoolDef, amount: bigint, unstake = false) {
    const k = this.keys(p);
    return [
      ...(unstake ? [this.vault.ensureAta(user, k.lp, user)] : []),
      new TransactionInstruction({ programId: this.farmId, data: Buffer.concat([Buffer.from([unstake ? 3 : 2]), u64(amount)]), keys: [S(user), W(k.farm), W(this.stake(k.farm, user)), R(k.lp), W(this.ata(k.lp, user)), W(k.stakeVault), R(TOKEN_2022), R(SystemProgram.programId)] }),
    ];
  }
  claimIx(user: PublicKey, p: PoolDef) {
    const k = this.keys(p);
    return [
      this.vault.ensureAta(user, this.vault.usdc, user),
      new TransactionInstruction({ programId: this.farmId, data: Buffer.from([4]), keys: [S(user), W(k.farm), W(this.stake(k.farm, user)), R(this.vault.usdc), W(k.rewardVault), W(this.ata(this.vault.usdc, user)), R(TOKEN_2022)] }),
    ];
  }
  /** routes collected revenue (USDC held by `funder`) into a farm. source: 1 perps, 2 liquidation, 3 predict, 4 floor */
  sweepIx(funder: PublicKey, p: PoolDef, amount: bigint, source: number) {
    const k = this.keys(p);
    return new TransactionInstruction({ programId: this.farmId, data: Buffer.concat([Buffer.from([5]), u64(amount), Buffer.from([source])]), keys: [S(funder), W(k.farm), R(this.vault.usdc), W(this.ata(this.vault.usdc, funder)), W(k.rewardVault), R(TOKEN_2022)] });
  }

  // ---------- coupon_earn ----------
  initEarnConfig(admin: PublicKey) {
    return new TransactionInstruction({ programId: this.earnId, data: Buffer.from([0]), keys: [S(admin), W(this.earnConfig), R(this.vault.usdc), R(SystemProgram.programId)] });
  }
  initVault(admin: PublicKey, p: PoolDef, feeBps: number, feeTo: PublicKey) {
    const k = this.keys(p);
    return [
      this.vault.ensureAta(admin, this.vault.usdc, k.vault),
      this.vault.ensureAta(admin, k.mint, k.vault),
      this.vault.ensureAta(admin, k.lp, k.vault),
      this.vault.ensureAta(admin, this.vault.usdc, feeTo),
      new TransactionInstruction({ programId: this.earnId, data: Buffer.concat([Buffer.from([1]), u16(feeBps)]), keys: [
        S(admin), R(this.earnConfig), W(k.vault), R(k.pool), R(k.lp), R(k.mint), R(this.vault.usdc), R(k.farm),
        R(this.ata(this.vault.usdc, k.vault)), R(this.ata(k.mint, k.vault)), R(this.ata(k.lp, k.vault)), R(feeTo), R(SystemProgram.programId),
      ] }),
    ];
  }
  core(p: PoolDef): AccountMeta[] {
    const k = this.keys(p);
    const m: MarketDeployment = p.dep;
    const vm = this.vault.keys(m).market;
    return [
      W(k.vault), W(this.ata(this.vault.usdc, k.vault)), W(this.ata(k.mint, k.vault)), W(this.ata(k.lp, k.vault)), R(this.vault.usdc), R(k.mint), W(k.lp),
      R(this.vault.marketId), R(this.vault.marketConfig), W(k.pool), W(new PublicKey(p.poolToken)), W(new PublicKey(p.poolUsdc)),
      R(this.vault.vaultId), W(vm), R(this.farmId), W(k.farm), W(this.stake(k.farm, k.vault)), W(k.stakeVault), W(k.rewardVault), R(TOKEN_2022), R(SystemProgram.programId),
    ];
  }
  /** side 0: USDC, 1: the pool's share token */
  depositIx(user: PublicKey, p: PoolDef, side: 0 | 1, amount: bigint, minLp: bigint) {
    const k = this.keys(p);
    const src = side === 0 ? this.ata(this.vault.usdc, user) : this.ata(k.mint, user);
    return [this.cu(), new TransactionInstruction({ programId: this.earnId, data: Buffer.concat([Buffer.from([2, side]), u64(amount), u64(minLp)]), keys: [S(user), W(this.vpos(k.vault, user)), W(src), ...this.core(p)] })];
  }
  withdrawIx(user: PublicKey, p: PoolDef, shares: bigint, minToken: bigint, minUsdc: bigint) {
    const k = this.keys(p);
    return [
      this.cu(),
      this.vault.ensureAta(user, k.mint, user),
      new TransactionInstruction({ programId: this.earnId, data: Buffer.concat([Buffer.from([3]), u64(shares), u64(minToken), u64(minUsdc)]), keys: [S(user), W(this.vpos(k.vault, user)), W(this.ata(this.vault.usdc, user)), W(this.ata(k.mint, user)), ...this.core(p)] }),
    ];
  }
  /** Admin or the vault's keeper only. `minLp` comes from an off chain zap quote so a sandwiched pool reverts. */
  harvestIx(caller: PublicKey, p: PoolDef, feeRecipient: PublicKey, minLp: bigint) {
    return [this.cu(), new TransactionInstruction({ programId: this.earnId, data: Buffer.concat([Buffer.from([4]), u64(minLp)]), keys: [S(caller), R(this.earnConfig), W(this.ata(this.vault.usdc, feeRecipient)), ...this.core(p)] })];
  }
  /** Admin names the key allowed to harvest a vault (a hot keeper key separate from the admin) */
  setKeeperIx(admin: PublicKey, p: PoolDef, keeper: PublicKey) {
    return new TransactionInstruction({ programId: this.earnId, data: Buffer.from([6]), keys: [S(admin), R(this.earnConfig), W(this.keys(p).vault), R(keeper)] });
  }

  // ---------- reads ----------
  async readAll(conn: Connection, pools: PoolDef[], owner?: PublicKey | null) {
    const keys: PublicKey[] = [];
    for (const p of pools) {
      const k = this.keys(p);
      keys.push(k.farm, k.vault, this.stake(k.farm, k.vault));
      if (owner) keys.push(this.stake(k.farm, owner), this.vpos(k.vault, owner), this.ata(k.lp, owner));
    }
    const infos: (Buffer | null)[] = [];
    for (let i = 0; i < keys.length; i += 100) {
      const r = await conn.getMultipleAccountsInfo(keys.slice(i, i + 100), "confirmed");
      infos.push(...r.map((a) => (a ? Buffer.from(a.data) : null)));
    }
    const per = owner ? 6 : 3;
    return Object.fromEntries(pools.map((p, i) => {
      const [f, v, vs, us, up, ulp] = infos.slice(i * per, i * per + per);
      const farm = f ? readFarm(f) : null;
      const vault = v ? readVault(v) : null;
      const vaultStake = vs ? readStake(vs) : null;
      const stake = us ? readStake(us) : null;
      return [p.id, {
        farm, vault, vaultStake,
        stake, pending: stake && farm ? pendingOf(stake, farm) : 0n,
        vaultPos: up ? readVaultPos(up) : null,
        lpBal: ulp && ulp.length >= 72 ? ulp.readBigUInt64LE(64) : 0n,
      }];
    }));
  }
}
