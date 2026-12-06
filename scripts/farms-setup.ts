// Devnet setup for coupon_farm and coupon_earn: configs, one farm per coupon_market pool, one Earn
// vault per share pool. Idempotent: anything already on chain is skipped.
//   ADMIN_KEY=path/to/deployer.json bun scripts/farms-setup.ts [rpc]
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import fs from "fs";
import { CouponVault, type Deployment } from "../src/lib/vault/sdk";
import vdep from "../src/lib/vault/deployment.devnet.json";
import { poolDefs } from "../src/lib/pools/core";
import { FarmClient, type FarmDeployment } from "../src/lib/farm/sdk";

const FILE = "src/lib/farm/deployment.devnet.json";
const rpc = process.argv[2] ?? "https://api.devnet.solana.com";
const conn = new Connection(rpc, "confirmed");
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.ADMIN_KEY ?? ".keys/deployer.json", "utf8"))));
const dep: FarmDeployment = JSON.parse(fs.readFileSync(FILE, "utf8"));
const vault = new CouponVault(vdep as unknown as Deployment);
const fc = new FarmClient(vault, dep);
const pools = poolDefs(vault);
const send = async (label: string, ixs: TransactionInstruction[]) => {
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [admin], { commitment: "confirmed" });
  console.log(label, sig);
  return sig;
};
const exists = async (k: PublicKey) => !!(await conn.getAccountInfo(k, "confirmed"));
const save = () => fs.writeFileSync(FILE, JSON.stringify(dep, null, 2) + "\n");

if (!(await exists(fc.farmConfig))) await send("farm config", [fc.initFarmConfig(admin.publicKey)]);
for (const p of pools) {
  if (!(await exists(fc.keys(p).farm))) await send(`farm ${p.id}`, fc.initFarm(admin.publicKey, p));
  if (!dep.farms.includes(p.id)) { dep.farms.push(p.id); save(); }
}
if (!(await exists(fc.earnConfig))) await send("earn config", [fc.initEarnConfig(admin.publicKey)]);
for (const p of pools.filter((x) => x.side === "p")) {
  if (!(await exists(fc.keys(p).vault))) await send(`vault ${p.id}`, fc.initVault(admin.publicKey, p, 0, new PublicKey(dep.feeRecipient)));
  if (!dep.vaults.includes(p.id)) { dep.vaults.push(p.id); save(); }
}
console.log("farms", dep.farms.length, "vaults", dep.vaults.length);
