// Keeper for coupon_lend, coupon_desk and perps orders.
//   bun scripts/pro-keeper.ts          one pass
//   bun scripts/pro-keeper.ts watch    a pass every PRO_KEEPER_SECS (default 15) seconds
// Keys: PRO_KEEPER_KEY / COUPON_PERPS_KEEPER_KEY (JSON secret key arrays) or .keys/pro-keeper.json and
// .keys/perps-keeper.json. Without a key that part only reports what it would do.
import fs from "fs";
import { Connection } from "@solana/web3.js";
import { RPC_URL } from "../src/lib/vault/deployment";
import { keeperPass, keyFromEnv } from "../src/lib/pro/keeperRun";

const file = (p: string) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : undefined);
const proKey = keyFromEnv(process.env.PRO_KEEPER_KEY ?? file(".keys/pro-keeper.json"));
const perpsKey = keyFromEnv(process.env.COUPON_PERPS_KEEPER_KEY ?? file(".keys/perps-keeper.json"));
const conn = new Connection(process.env.KEEPER_RPC || RPC_URL, "confirmed");
const log = (s: string) => console.log(new Date().toISOString().slice(11, 19), s);

async function once() {
  const r = await keeperPass(conn, proKey, perpsKey, log);
  for (const e of r.errors) log(`error ${e}`);
  return r;
}

if (process.argv[2] === "watch") {
  const secs = Number(process.env.PRO_KEEPER_SECS ?? 15);
  log(`watching every ${secs}s, pro signer ${proKey?.publicKey.toBase58() ?? "none"}, perps signer ${perpsKey?.publicKey.toBase58() ?? "none"}`);
  for (;;) {
    await once().catch((e) => log(`pass failed ${String(e).slice(0, 200)}`));
    await new Promise((r) => setTimeout(r, secs * 1000));
  }
} else {
  once().then((r) => { log(`done: ${r.pro.length} pro rows, ${r.perps.length} perps rows`); process.exit(r.errors.length ? 1 : 0); });
}
