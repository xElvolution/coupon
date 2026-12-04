// Local validator only: one test xStock market (SPYx at its mainnet multiplier) with a seeded
// coupon pool and share pool, written to .deploy/localnet-pro-vault.json. Prices are static test
// inputs for the local check only; devnet uses the real deployment.
import fs from "fs";
import { Connection, Keypair, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import { ExtensionType, getMintLen, createInitializeMint2Instruction, createInitializeScaledUiAmountConfigInstruction, createInitializeTransferHookInstruction } from "@solana/spl-token";
import { CouponVault, TOKEN_2022, X_DECIMALS, USDC_DECIMALS, type Deployment, toRaw } from "../../src/lib/vault/sdk";
import { loadKey, sendV0 } from "./lib";

const rpc = process.env.RPC || "http://127.0.0.1:8899";
const out = ".deploy/localnet-pro-vault.json";
const conn = new Connection(rpc, "confirmed");
const admin = loadKey(".keys/deployer.json");
fs.mkdirSync(".deploy", { recursive: true });
if ((await conn.getBalance(admin.publicKey)) < 50e9) await conn.requestAirdrop(admin.publicKey, 500e9).then((s) => conn.confirmTransaction(s));

const dep: Deployment = { cluster: "localnet", programs: { vault: "9Q2QA1TmocSh7rDZWn8kxWGpoJHrxjDRV8NLxw2tVoVe", market: "EPCXp2gEtwa6c28x19XgM2oV9k3T5pLsUiAzEaJUc3WN", faucet: "5SYQ5Pp1AfR2QRLQy4WFyqbHdrVtECJ1GdkwwPepEDRE" }, admin: admin.publicKey.toBase58(), usdcMint: "", markets: [] };
const send = (ixs: TransactionInstruction[], extra: Keypair[] = []) => sendV0(conn, ixs, admin, extra, [], 400_000);
const mkMint = async (decimals: number, authority: PublicKey, multiplier?: number, multAuth?: PublicKey, hook?: PublicKey) => {
  const kp = Keypair.generate();
  const ext = multiplier ? [ExtensionType.ScaledUiAmountConfig] : hook ? [ExtensionType.TransferHook] : [];
  const space = getMintLen(ext);
  const ixs: TransactionInstruction[] = [SystemProgram.createAccount({ fromPubkey: admin.publicKey, newAccountPubkey: kp.publicKey, space, lamports: await conn.getMinimumBalanceForRentExemption(space), programId: TOKEN_2022 })];
  if (multiplier) ixs.push(createInitializeScaledUiAmountConfigInstruction(kp.publicKey, multAuth ?? authority, multiplier, TOKEN_2022));
  if (hook) ixs.push(createInitializeTransferHookInstruction(kp.publicKey, PublicKey.default, hook, TOKEN_2022));
  ixs.push(createInitializeMint2Instruction(kp.publicKey, decimals, authority, null, TOKEN_2022));
  await send(ixs, [kp]);
  return kp.publicKey.toBase58();
};

const v0 = new CouponVault({ ...dep, usdcMint: PublicKey.default.toBase58() });
dep.usdcMint = await mkMint(USDC_DECIMALS, v0.faucetAuth);
let v = new CouponVault(dep);
await send([v.initVaultConfig(admin.publicKey), v.initMarketConfig(admin.publicKey), v.initFaucetConfig(admin.publicKey)]);
await send([SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: v.rentPayer, lamports: 2e9 })]);
const MULT = 1.005714560286254, X_PRICE = 683, FAIR = 7.5;
const xMint = await mkMint(X_DECIMALS, v.faucetAuth, MULT, v.auth);
const pMint = await mkMint(X_DECIMALS, v.auth);
const dMint = await mkMint(X_DECIMALS, v.auth, undefined, undefined, v.vaultId);
const lpMint = await mkMint(X_DECIMALS, v.pool(new PublicKey(dMint)));
const pLpMint = await mkMint(X_DECIMALS, v.pool(new PublicKey(pMint)));
dep.markets.push({ symbol: "SPYx", xMint, pMint, dMint, lpMint, pLpMint, mainnetMint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", multiplier: MULT } as Deployment["markets"][number]);
v = new CouponVault(dep);
const m = dep.markets[0];
const k = v.keys(m);
await send([v.initMarket(admin.publicKey, m, BigInt(FAIR * 1e6), BigInt(365 * 86400)), v.ensureAta(admin.publicKey, k.x, v.auth)]);
const seedX = toRaw(20_000, X_DECIMALS);
const poolD = toRaw(10_000, X_DECIMALS), poolP = toRaw(4_000, X_DECIMALS);
const usdcD = (poolD * BigInt(Math.round(FAIR * 0.935 * 1e6))) / 100_000_000n;
const usdcP = (poolP * BigInt(Math.round((MULT * X_PRICE - FAIR) * 1e6))) / 100_000_000n;
await send([v.ensureAta(admin.publicKey, k.x, admin.publicKey), v.ensureAta(admin.publicKey, v.usdc, admin.publicKey), v.adminMint(admin.publicKey, k.x, v.ata(k.x, admin.publicKey), seedX), v.adminMint(admin.publicKey, v.usdc, v.ata(v.usdc, admin.publicKey), usdcD + usdcP)]);
await send(v.split(admin.publicKey, m, seedX));
await send(v.initPool(admin.publicKey, k.d, k.lp!, k.market, poolD, usdcD, m));
await send(v.initPool(admin.publicKey, k.p, k.pLp!, k.market, poolP, usdcP));
fs.writeFileSync(out, JSON.stringify(dep, null, 2) + "\n");
console.log("local vault deployment written to", out);
