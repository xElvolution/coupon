import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import { RPC_URL } from "@/lib/vault/deployment";
import { keeperPass, keyFromEnv } from "@/lib/pro/keeperRun";
import { cronAuthorized } from "@/lib/security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// One keeper pass: loan harvests, income sales and liquidations, desk order fills, perps order fills,
// trailing stop moves and stale order cleanup. Call with `Authorization: Bearer $CRON_SECRET` from a
// scheduler (every minute is enough). Keys come only from PRO_KEEPER_KEY and COUPON_PERPS_KEEPER_KEY;
// without them, or with ?dry=1, it reports what it would do and sends nothing.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!cronAuthorized(req, secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const conn = new Connection(process.env.KEEPER_RPC || RPC_URL, "confirmed");
  const r = await keeperPass(conn, dry ? null : keyFromEnv(process.env.PRO_KEEPER_KEY), dry ? null : keyFromEnv(process.env.COUPON_PERPS_KEEPER_KEY));
  return NextResponse.json({ at: new Date().toISOString(), ...r }, { headers: { "Cache-Control": "no-store" } });
}
