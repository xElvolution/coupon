import { NextResponse } from "next/server";
import { getLeader, getLeaders } from "@/lib/copy/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet");
  try {
    if (wallet) {
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return NextResponse.json({ error: "bad wallet" }, { status: 400 });
      return NextResponse.json(await getLeader(wallet), { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json(await getLeaders(), { headers: { "Cache-Control": "public, max-age=20" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
