import { NextResponse } from "next/server";
import { cached } from "@/lib/server-data";
import { buildStudio } from "@/lib/studio/server";

export const dynamic = "force-dynamic";

type Payload = Awaited<ReturnType<typeof buildStudio>>;
let last: Payload | null = null;
let inflight: Promise<Payload> | null = null;

/** one shared build at a time; a slow build serves the last good payload instead of an error */
function build(): Promise<Payload> {
  if (!inflight) {
    inflight = cached("studio-payload", 20_000, buildStudio)
      .then((v) => { last = v; return v; })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const data = await Promise.race([
      build(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("studio timed out")), last ? 6_000 : 20_000)),
    ]);
    return NextResponse.json(data, { headers });
  } catch (e) {
    if (last) return NextResponse.json(last, { headers: { ...headers, "X-Studio-Stale": "1" } });
    return NextResponse.json({ pending: true, error: String(e) }, { status: 202, headers });
  }
}
