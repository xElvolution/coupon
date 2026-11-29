import { NextResponse } from "next/server";
import { cached } from "@/lib/server-data";
import { buildStudio } from "@/lib/studio/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await Promise.race([
      cached("studio-payload", 20_000, buildStudio),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("studio timed out")), 20_000)),
    ]);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 504 });
  }
}
