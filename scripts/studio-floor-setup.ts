// Initialize and fund the coupon_floor USDC vault, then run a real buy + shortfall payout.
// Uses program-controlled wallets. Never prints secret key material.
//   bun scripts/studio-floor-setup.ts
import fs from "fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { CouponVault, TOKEN_2022, USDC_DECIMALS, X_DECIMALS, toRaw } from "../src/lib/vault/sdk";
import { DEPLOYMENT } from "../src/lib/vault/deployment";
import { FloorClient, onchainMinFeeMicro } from "../src/lib/floor/sdk";
import { keypairSigner, sendPolling } from "../src/lib/predict/send";

if (!DEPLOYMENT) throw new Error("missing deployment");
const conn = new Connection(process.env.DEVNET_RPC || process.env.NEXT_PUBLIC_SOLANA_RPC || "https://api.devnet.solana.com", "confirmed");
const load = (f: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(f, "utf8"))));
const admin = load(".keys/deployer.json");
const tester = load(".keys/tester.json");
const vault = new CouponVault(DEPLOYMENT);
const floor = new FloorClient();
const usdc = vault.usdc;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const proofs: { step: string; sig: string; by: string }[] = [];

async function send(step: string, ixs: Parameters<typeof sendPolling>[1], signer: Keypair, extra: Keypair[] = []) {
  const sig = await sendPolling(conn, ixs, signer.publicKey, keypairSigner(signer), extra);
  proofs.push({ step, sig, by: signer.publicKey.toBase58() });
  log(step, sig);
  return sig;
}

async function main() {
  const fundRaw = toRaw(10_000, USDC_DECIMALS); // 10,000 USDC into the floor vault
  const adminAta = getAssociatedTokenAddressSync(usdc, admin.publicKey, true, TOKEN_2022);
  const testerAta = getAssociatedTokenAddressSync(usdc, tester.publicKey, true, TOKEN_2022);

  const cfgInfo = await conn.getAccountInfo(floor.config, "confirmed");
  if (!cfgInfo) {
    await send("floor: init", [floor.init(admin.publicKey, usdc)], admin);
  } else {
    log("floor already initialized", floor.config.toBase58());
  }

  await send("floor: mint 10000 USDC to admin", [
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, adminAta, admin.publicKey, usdc, TOKEN_2022),
    vault.adminMint(admin.publicKey, usdc, adminAta, fundRaw),
  ], admin);

  await send("floor: fund vault 10000 USDC", [
    createTransferCheckedInstruction(adminAta, usdc, floor.vault, admin.publicKey, fundRaw, USDC_DECIMALS, [], TOKEN_2022),
  ], admin);

  const shares = toRaw(1, X_DECIMALS);
  const floorMicro = toRaw(0.20, USDC_DECIMALS);
  const fee = onchainMinFeeMicro(floorMicro, shares);
  const nonce = BigInt(Date.now());
  const maturity = BigInt(Math.floor(Date.now() / 1000) + 90 * 86400);

  await send("tester: mint floor fee USDC", [
    createAssociatedTokenAccountIdempotentInstruction(tester.publicKey, testerAta, tester.publicKey, usdc, TOKEN_2022),
    vault.adminMint(admin.publicKey, usdc, testerAta, fee),
  ], tester, [admin]);

  await send("tester: buy_floor 1 SPYx @ $0.20", [
    floor.buyFloor(tester.publicKey, usdc, testerAta, "SPYx", floorMicro, shares, maturity, fee, nonce),
  ], tester);

  const pos = floor.position(tester.publicKey, nonce);
  await send("floor: pay_shortfall SPYx (actual $0)", [
    floor.payShortfall(admin.publicKey, usdc, testerAta, pos, 0n),
  ], admin);

  const vaultAcc = await conn.getAccountInfo(floor.vault, "confirmed");
  const bal = vaultAcc && vaultAcc.data.length >= 72 ? Number(vaultAcc.data.readBigUInt64LE(64)) / 1e6 : null;
  log("vault", floor.vault.toBase58(), "reservesUsdc", bal);

  const out = "docs/studio-seed-proofs.json";
  const prev = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : { proofs: [] };
  const merged = { at: new Date().toISOString(), proofs: [...(prev.proofs ?? []), ...proofs] };
  fs.writeFileSync(out, JSON.stringify(merged, null, 2) + "\n");
  log("wrote", out, "added", proofs.length, "sigs, total", merged.proofs.length);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
