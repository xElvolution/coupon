// Run the farm sweep + Earn harvest keeper by hand: ADMIN_KEY=path bun scripts/farms-keeper.ts [--dry]
import { Connection, Keypair } from "@solana/web3.js";
import fs from "fs";
import vdep from "../src/lib/vault/deployment.devnet.json";
import fdep from "../src/lib/farm/deployment.devnet.json";
import { runFarmKeeper } from "../src/lib/farm/keeper";
import type { Deployment } from "../src/lib/vault/sdk";
import type { FarmDeployment } from "../src/lib/farm/sdk";
const dry = process.argv.includes("--dry");
const admin = dry ? null : Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.ADMIN_KEY ?? ".keys/deployer.json", "utf8"))));
const dep = vdep as unknown as Deployment;
const rows = await runFarmKeeper(new Connection(process.env.RPC ?? "https://api.devnet.solana.com", "confirmed"), { ...dep, markets: dep.markets.filter((m) => !m.testOnly) }, fdep as FarmDeployment, admin);
console.log(JSON.stringify(rows, null, 2));
