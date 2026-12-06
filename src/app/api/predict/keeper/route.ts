import { NextResponse } from "next/server";
import { secretEquals } from "@/lib/predict/secret";
import { Connection, Keypair } from "@solana/web3.js";
import { tick } from "@/lib/predict/keeper";
import { PM_AMM } from "@/lib/predict/config";
import type { MarketSpec } from "@/lib/predict/spec";
import registry from "@/lib/predict/registry.devnet.json";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Coupon Resolver keeper on Vercel cron (backstop to the 5 minute box loop). Auth: `Authorization: Bearer $CRON_SECRET`.
// The resolver key only comes from the server env var COUPON_RESOLVER_KEY; without it, or with ?dry=1, the route
// plans the tick and reports overdue markets without sending anything.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!secretEquals(req.headers.get("authorization"), `Bearer ${secret}`)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  let signer: Keypair | null = null;
  const raw = process.env.COUPON_RESOLVER_KEY;
  if (!dry && raw) {
    try {
      signer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
    } catch {
      return NextResponse.json({ error: "COUPON_RESOLVER_KEY is not a JSON byte array" }, { status: 500 });
    }
    if (!signer.publicKey.equals(PM_AMM.resolver)) return NextResponse.json({ error: "COUPON_RESOLVER_KEY does not match the Coupon Resolver" }, { status: 500 });
  }
  const lines: string[] = [];
  const rep = await tick({ conn: new Connection(process.env.PREDICT_RPC || PM_AMM.rpc, "confirmed"), signer, registry: structuredClone(registry as MarketSpec[]), log: (l) => { lines.push(l); console.log(`[predict-keeper] ${l}`); } });
  return NextResponse.json({ ...rep, log: lines }, { status: rep.overdue.length ? 207 : 200, headers: { "Cache-Control": "no-store" } });
}
