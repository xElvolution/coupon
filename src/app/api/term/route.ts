import { NextResponse } from "next/server";
import { getTermData, termActivity } from "@/lib/term/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// GET /api/term              every coupon's payout schedule and its time aware pool state
// GET /api/term?symbol=AAPLx that pool's recent trades, liquidity and income events
// GET /api/term?fresh=1      bypass the 20 s cache (after a trade)
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  try {
    const sym = q.get("symbol");
    if (sym) return NextResponse.json(await termActivity(sym), { headers: { "Cache-Control": "s-maxage=20, stale-while-revalidate=60" } });
    const fresh = q.get("fresh") === "1";
    return NextResponse.json(await getTermData(fresh), { headers: { "Cache-Control": fresh ? "no-store" : "s-maxage=20, stale-while-revalidate=120" } });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error)?.message ?? e) }, { status: 502 });
  }
}
