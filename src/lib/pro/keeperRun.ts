// One keeper pass for the pro programs and perps orders, shared by scripts/pro-keeper.ts and the
// /api/pro/keeper route. Keys come from the caller (env or a local key file); nothing is sent
// without one, and the pass then reports what it would do.
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { PerpsClient } from "../perps/sdk";
import { PERPS, PERPS_REG } from "../perps/config";
import { runPerpsOrders, type PerpsKeeperRow } from "../perps/orderKeeper";
import { keypairSigner, sendPolling } from "../predict/send";
import { DEPLOYMENT_ALL } from "../vault/deployment";
import { PRO } from "./deployment";
import { runProKeeper, type KeeperRow } from "./keeper";

export function keyFromEnv(raw: string | undefined): Keypair | null {
  if (!raw) return null;
  try { return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw))); } catch { return null; }
}

export type PassResult = { pro: KeeperRow[]; perps: PerpsKeeperRow[]; proSigner: string | null; perpsSigner: string | null; errors: string[] };

export async function keeperPass(conn: Connection, proKey: Keypair | null, perpsKey: Keypair | null, log?: (line: string) => void): Promise<PassResult> {
  const out: PassResult = { pro: [], perps: [], proSigner: proKey?.publicKey.toBase58() ?? null, perpsSigner: perpsKey?.publicKey.toBase58() ?? null, errors: [] };
  if (PRO && DEPLOYMENT_ALL) {
    try {
      out.pro = await runProKeeper(conn, DEPLOYMENT_ALL, PRO, proKey, { send: !!proKey, log: (r) => log?.(`pro ${r.action} ${r.market ?? ""} ${r.target?.slice(0, 6) ?? ""} ${r.sig ?? r.skipped ?? r.error ?? ""}`) });
    } catch (e) { out.errors.push(`pro: ${String(e).slice(0, 200)}`); }
  }
  if (perpsKey && PERPS_REG.markets.length) {
    try {
      const client = new PerpsClient(PERPS.programId);
      const cfg = await client.fetchConfig(conn);
      if (cfg) {
        out.perps = await runPerpsOrders(conn, client, cfg, PERPS_REG.markets, new PublicKey(PERPS_REG.usdcMint), perpsKey.publicKey,
          (ixs) => sendPolling(conn, ixs, perpsKey.publicKey, keypairSigner(perpsKey)),
          (r) => log?.(`perps ${r.action} ${r.market} ${r.owner.slice(0, 6)} #${r.nonce} ${r.sig ?? r.error ?? ""}`));
      }
    } catch (e) { out.errors.push(`perps: ${String(e).slice(0, 200)}`); }
  }
  return out;
}
