import { NextRequest, NextResponse } from "next/server";
import { serverRpc } from "@/lib/perps/server";
import { clientIp, rateLimit, tooMany } from "@/lib/security";

export const dynamic = "force-dynamic";

/** JSON-RPC pass-through to the perps cluster, so a browser on a preview link reaches the local validator. Reads and sends only. */
const ALLOWED = new Set([
  "getAccountInfo", "getMultipleAccounts", "getProgramAccounts", "getBalance", "getTokenAccountBalance", "getTokenAccountsByOwner",
  "getParsedTokenAccountsByOwner", "getLatestBlockhash", "getBlockHeight", "getSignatureStatuses", "sendTransaction", "simulateTransaction",
  "getMinimumBalanceForRentExemption", "getFeeForMessage", "getSlot", "getEpochInfo", "getRecentPrioritizationFees", "getTokenSupply", "getVersion", "getGenesisHash",
]);

/** getProgramAccounts scans a whole program: allowed only with filters, and at a lower rate. */
const MAX_BODY = 64 * 1024;
const MAX_BATCH = 20;

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rl = rateLimit(`rpc:${ip}`, 300, 60_000);
  if (!rl.ok) return tooMany(rl.retryAfter);
  const text = await req.text().catch(() => "");
  if (text.length > MAX_BODY) return NextResponse.json({ error: "request too large" }, { status: 413 });
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { body = null; }
  const calls = (Array.isArray(body) ? body : [body]) as { method?: string; params?: unknown[] }[];
  if (!body || calls.length > MAX_BATCH || calls.some((c) => !c || typeof c.method !== "string" || !ALLOWED.has(c.method))) return NextResponse.json({ error: "method not allowed" }, { status: 400 });
  for (const c of calls) {
    if (c.method !== "getProgramAccounts") continue;
    const opts = (c.params?.[1] ?? {}) as { filters?: unknown[] };
    if (!Array.isArray(opts.filters) || opts.filters.length === 0) return NextResponse.json({ error: "getProgramAccounts needs filters" }, { status: 400 });
    const gpa = rateLimit(`rpc-gpa:${ip}`, 30, 60_000);
    if (!gpa.ok) return tooMany(gpa.retryAfter);
  }
  const r = await fetch(serverRpc(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return new NextResponse(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
}
