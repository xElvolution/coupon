import { NextResponse } from "next/server";
import { liveMarkets } from "@/lib/predict/activity";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const markets = await liveMarkets();
    return NextResponse.json({ at: Date.now(), markets }, { headers: { "Cache-Control": "s-maxage=10, stale-while-revalidate=30" } });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 502 });
  }
}
