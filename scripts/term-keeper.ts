// Run the term pool keeper by hand: ADMIN_KEY=path bun --conditions=react-server scripts/term-keeper.ts [--dry]
import { Connection, Keypair } from "@solana/web3.js";
import fs from "fs";
import vdep from "../src/lib/vault/deployment.devnet.json";
import tdep from "../src/lib/term/deployment.devnet.json";
import type { Deployment } from "../src/lib/vault/sdk";
import type { TermDeployment } from "../src/lib/term/sdk";
import { getSnapshot } from "../src/lib/cache";
import { runTermKeeper } from "../src/lib/term/keeper";
const dry = process.argv.includes("--dry");
const admin = dry ? null : Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.ADMIN_KEY ?? ".keys/deployer.json", "utf8"))));
const conn = new Connection(process.env.RPC ?? "https://api.devnet.solana.com", "confirmed");
console.table(await runTermKeeper(conn, vdep as unknown as Deployment, tdep as TermDeployment, await getSnapshot(), admin));
