// Dividend Floor keeper, command line. Prices each cover series and settles due covers.
// Usage: bun scripts/floor-keeper.ts [markets api] [--dry]
// Keys: COUPON_ADMIN_KEY / FLOOR_KEEPER_KEY env (JSON byte arrays), else .keys/deployer.json and
// .keys/floor-keeper.json. Never prints key material.
import fs from "fs";
import { Connection } from "@solana/web3.js";
import { adminFromEnv } from "../src/lib/vault/keeper";
import { DEPLOYMENT, RPC_URL } from "../src/lib/vault/deployment";
import { runFloorKeeper } from "../src/lib/floor/keeper";
import type { MarketSnapshot } from "../src/lib/types";

const dry = process.argv.includes("--dry");
const [api = "http://127.0.0.1:3471/api/markets"] = process.argv.slice(2).filter((a) => a !== "--dry");
const file = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8") : undefined);
const admin = dry ? null : adminFromEnv(process.env.COUPON_ADMIN_KEY ?? file(".keys/deployer.json"));
const keeper = dry ? null : adminFromEnv(process.env.FLOOR_KEEPER_KEY ?? file(".keys/floor-keeper.json"));
if (!DEPLOYMENT) throw new Error("missing deployment");
const snap = (await (await fetch(api)).json()) as { markets: MarketSnapshot[] };
const conn = new Connection(process.env.DEVNET_RPC || RPC_URL, "confirmed");
const rows = await runFloorKeeper(conn, DEPLOYMENT, snap, { admin, keeper, settler: keeper ?? admin });
for (const r of rows) console.log(r.kind.padEnd(7), r.symbol.padEnd(8), r.action.padEnd(18), r.sig ?? "", r.detail ?? "");
fs.mkdirSync("docs", { recursive: true });
fs.writeFileSync("docs/floor-keeper.devnet.json", JSON.stringify({ at: new Date().toISOString(), rows }, null, 2) + "\n");
