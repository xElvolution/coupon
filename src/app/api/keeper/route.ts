import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import { getSnapshot } from "@/lib/cache";
import { runKeeper, adminFromEnv } from "@/lib/vault/keeper";
import { DEPLOYMENT, DEPLOYMENT_ALL, RPC_URL } from "@/lib/vault/deployment";
import { runFarmKeeper } from "@/lib/farm/keeper";
import { FARM_DEPLOYMENT } from "@/lib/farm/deployment";
import { runTermKeeper } from "@/lib/term/keeper";
import { TERM_DEPLOYMENT } from "@/lib/term/deployment";
import { runFloorKeeper } from "@/lib/floor/keeper";
import { secretEquals } from "@/lib/security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Vercel cron calls this with `Authorization: Bearer $CRON_SECRET`. The admin key only comes from
// the server env var COUPON_ADMIN_KEY; without it the route reports what it would do. Earn harvests
// are signed by COUPON_KEEPER_KEY when set (a hot key the admin registered with set_keeper), so the
// admin key is only needed for sweeps and price updates.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!secretEquals(req.headers.get("authorization"), `Bearer ${secret}`)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!DEPLOYMENT_ALL) return NextResponse.json({ error: "no deployment" }, { status: 500 });
  const snap = await getSnapshot();
  const mainnet = Object.fromEntries(snap.markets.map((m) => [m.x, m.multiplier]));
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const admin = dry ? null : adminFromEnv(process.env.COUPON_ADMIN_KEY);
  const keeper = dry ? null : (process.env.COUPON_KEEPER_KEY ? adminFromEnv(process.env.COUPON_KEEPER_KEY) : admin);
  const conn = new Connection(process.env.KEEPER_RPC || RPC_URL, "confirmed");
  const rows = await runKeeper(conn, DEPLOYMENT_ALL, mainnet, admin);
  // farms: sweep measured perps revenue into staked farms, then harvest Earn vaults
  const farms = FARM_DEPLOYMENT && DEPLOYMENT ? await runFarmKeeper(conn, DEPLOYMENT, FARM_DEPLOYMENT, admin, { keeper }).catch((e) => [{ step: "farms", skipped: String((e as Error)?.message ?? e).slice(0, 200) }]) : [];
  // time aware coupon pools: claim dividend income after a payout, refresh terms from the calendar
  const term = TERM_DEPLOYMENT && DEPLOYMENT ? await runTermKeeper(conn, DEPLOYMENT, TERM_DEPLOYMENT, snap, admin).catch((e) => [{ step: "term", market: "*", skipped: String((e as Error)?.message ?? e).slice(0, 200) }]) : [];
  // Dividend Floor: series terms and anchors need the admin, prices the floor keeper (FLOOR_KEEPER_KEY);
  // settling due covers is permissionless and uses whichever key is present.
  const floorKeeper = dry ? null : adminFromEnv(process.env.FLOOR_KEEPER_KEY);
  const floor = DEPLOYMENT
    ? await runFloorKeeper(conn, DEPLOYMENT, snap, { admin, keeper: floorKeeper, settler: floorKeeper ?? admin }).catch((e) => [{ kind: "terms" as const, symbol: "-", action: "error", detail: e instanceof Error ? e.message : String(e) }])
    : [];
  return NextResponse.json({ at: new Date().toISOString(), signer: admin ? admin.publicKey.toBase58() : null, rows, farms, term, floor }, { headers: { "Cache-Control": "no-store" } });
}
