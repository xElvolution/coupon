import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";

export const FLOOR_PROGRAM = new PublicKey("HU26fcL5xBKQNN8R5efyGkZZN2MgCHymCJBfJquw4XUu");
export const FloorIx = { Init: 0, BuyFloor: 1, PayShortfall: 2 } as const;

const TOKEN_2022 = TOKEN_2022_PROGRAM_ID;
const u64 = (n: bigint | number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const i64 = (n: bigint | number) => {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(n));
  return b;
};
const sym8 = (s: string) => {
  const b = Buffer.alloc(8);
  b.write(s.slice(0, 8));
  return b;
};

export class FloorClient {
  constructor(public programId: PublicKey = FLOOR_PROGRAM) {}
  pda(...seeds: (Buffer | Uint8Array)[]) {
    return PublicKey.findProgramAddressSync(seeds, this.programId)[0];
  }
  get config() { return this.pda(Buffer.from("config")); }
  get auth() { return this.pda(Buffer.from("auth")); }
  get vault() { return this.pda(Buffer.from("vault")); }
  position(user: PublicKey, nonce: bigint) {
    return this.pda(Buffer.from("pos"), user.toBuffer(), u64(nonce));
  }
  private ix(keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[], data: Buffer) {
    return new TransactionInstruction({ programId: this.programId, keys, data });
  }
  init(admin: PublicKey, usdc: PublicKey) {
    return this.ix(
      [
        { pubkey: admin, isSigner: true, isWritable: true },
        { pubkey: this.config, isSigner: false, isWritable: true },
        { pubkey: this.auth, isSigner: false, isWritable: false },
        { pubkey: this.vault, isSigner: false, isWritable: true },
        { pubkey: usdc, isSigner: false, isWritable: false },
        { pubkey: TOKEN_2022, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      Buffer.from([FloorIx.Init]),
    );
  }
  buyFloor(user: PublicKey, usdc: PublicKey, userUsdc: PublicKey, symbol: string, floorMicro: bigint, shares: bigint, maturity: bigint, fee: bigint, nonce: bigint) {
    return this.ix(
      [
        { pubkey: user, isSigner: true, isWritable: true },
        { pubkey: this.config, isSigner: false, isWritable: false },
        { pubkey: this.vault, isSigner: false, isWritable: true },
        { pubkey: usdc, isSigner: false, isWritable: false },
        { pubkey: userUsdc, isSigner: false, isWritable: true },
        { pubkey: this.position(user, nonce), isSigner: false, isWritable: true },
        { pubkey: TOKEN_2022, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      Buffer.concat([Buffer.from([FloorIx.BuyFloor]), sym8(symbol), u64(floorMicro), u64(shares), i64(maturity), u64(fee), u64(nonce)]),
    );
  }
  payShortfall(admin: PublicKey, usdc: PublicKey, userUsdc: PublicKey, position: PublicKey, actualMicro: bigint) {
    return this.ix(
      [
        { pubkey: admin, isSigner: true, isWritable: false },
        { pubkey: this.config, isSigner: false, isWritable: false },
        { pubkey: this.auth, isSigner: false, isWritable: false },
        { pubkey: this.vault, isSigner: false, isWritable: true },
        { pubkey: usdc, isSigner: false, isWritable: false },
        { pubkey: userUsdc, isSigner: false, isWritable: true },
        { pubkey: position, isSigner: false, isWritable: true },
        { pubkey: TOKEN_2022, isSigner: false, isWritable: false },
      ],
      Buffer.concat([Buffer.from([FloorIx.PayShortfall]), u64(actualMicro)]),
    );
  }
}

/** On-chain minimum fee, matching coupon_floor: max($0.01, 5% of covered notional). */
export function onchainMinFeeMicro(floorMicro: bigint, shares: bigint): bigint {
  const cov = (floorMicro * shares) / 100_000_000n; // X_DECIMALS = 8
  const pct = (cov * 500n) / 10_000n;
  const min = 10_000n;
  return pct > min ? pct : min;
}
