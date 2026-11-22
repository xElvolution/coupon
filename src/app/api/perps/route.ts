import { NextResponse } from "next/server";
import { perpsState } from "@/lib/perps/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await perpsState();
  return NextResponse.json(s, { headers: { "Cache-Control": "no-store" } });
}
