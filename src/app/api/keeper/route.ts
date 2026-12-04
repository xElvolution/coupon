import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import { getSnapshot } from "@/lib/cache";
import { runKeeper, adminFromEnv } from "@/lib/vault/keeper";
import { DEPLOYMENT, DEPLOYMENT_ALL, RPC_URL } from "@/lib/vault/deployment";
import { runFloorKeeper } from "@/lib/floor/keeper";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Vercel cron calls this with `Authorization: Bearer $CRON_SECRET`. The admin key only comes from
// the server env var COUPON_ADMIN_KEY; without it the route reports what it would do.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!DEPLOYMENT_ALL) return NextResponse.json({ error: "no deployment" }, { status: 500 });
  const snap = await getSnapshot();
  const mainnet = Object.fromEntries(snap.markets.map((m) => [m.x, m.multiplier]));
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const admin = dry ? null : adminFromEnv(process.env.COUPON_ADMIN_KEY);
  const conn = new Connection(process.env.KEEPER_RPC || RPC_URL, "confirmed");
  const rows = await runKeeper(conn, DEPLOYMENT_ALL, mainnet, admin);
  // Dividend Floor: series terms and anchors need the admin, prices the floor keeper (FLOOR_KEEPER_KEY);
  // settling due covers is permissionless and uses whichever key is present.
  const floorKeeper = dry ? null : adminFromEnv(process.env.FLOOR_KEEPER_KEY);
  const floor = DEPLOYMENT
    ? await runFloorKeeper(conn, DEPLOYMENT, snap, { admin, keeper: floorKeeper, settler: floorKeeper ?? admin }).catch((e) => [{ kind: "terms" as const, symbol: "-", action: "error", detail: e instanceof Error ? e.message : String(e) }])
    : [];
  return NextResponse.json({ at: new Date().toISOString(), signer: admin ? admin.publicKey.toBase58() : null, rows, floor }, { headers: { "Cache-Control": "no-store" } });
}
