import { NextResponse } from "next/server";
import { getPoolsData, ownerLiquidity, poolActivity } from "@/lib/pools/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// GET /api/pools            pool, farm and vault stats with history parsed from chain logs
// GET /api/pools?pool=ID    that pool's recent swaps / adds / removes
// GET /api/pools?owner=PK   that owner's liquidity adds / removes (fees earned vs deposit)
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const owner = q.get("owner"), pool = q.get("pool");
  try {
    if (pool) return NextResponse.json(await poolActivity(pool), { headers: { "Cache-Control": "s-maxage=30, stale-while-revalidate=120" } });
    if (owner) {
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner)) return NextResponse.json({ error: "bad owner" }, { status: 400 });
      return NextResponse.json(await ownerLiquidity(owner), { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json(await getPoolsData(), { headers: { "Cache-Control": "s-maxage=30, stale-while-revalidate=300" } });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error)?.message ?? e) }, { status: 502 });
  }
}
