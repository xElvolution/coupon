import { NextResponse } from "next/server";
import { getPreIpo } from "@/lib/preipo/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    // fresh=1 re-reads the mints right before signing (transfer fee can change between epochs); 5s floor
    const fresh = new URL(req.url).searchParams.get("fresh") === "1";
    const v = await getPreIpo(fresh ? 5_000 : 60_000);
    return NextResponse.json(v, { headers: { "Cache-Control": "public, max-age=15, stale-while-revalidate=60" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
