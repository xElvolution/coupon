import { NextRequest, NextResponse } from "next/server";
import { serverRpc } from "@/lib/perps/server";

export const dynamic = "force-dynamic";

/** JSON-RPC pass-through to the perps cluster, so a browser on a preview link reaches the local validator. Reads and sends only. */
const ALLOWED = new Set([
  "getAccountInfo", "getMultipleAccounts", "getProgramAccounts", "getBalance", "getTokenAccountBalance", "getTokenAccountsByOwner",
  "getParsedTokenAccountsByOwner", "getLatestBlockhash", "getBlockHeight", "getSignatureStatuses", "sendTransaction", "simulateTransaction",
  "getMinimumBalanceForRentExemption", "getFeeForMessage", "getSlot", "getEpochInfo", "getRecentPrioritizationFees", "getTokenSupply", "getVersion", "getGenesisHash",
]);

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const calls = Array.isArray(body) ? body : [body];
  if (!body || calls.some((c) => !c || !ALLOWED.has(c.method))) return NextResponse.json({ error: "method not allowed" }, { status: 400 });
  const r = await fetch(serverRpc(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return new NextResponse(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
}
