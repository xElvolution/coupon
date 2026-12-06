import { NextRequest, NextResponse } from "next/server";
import { jupCancelOrder, jupCreateOrder, jupExecute, jupOrders, jupQuote, jupSwapTx } from "@/lib/jupiter";
import { BASE58_KEY, clientIp, rateLimit, safeError, tooMany } from "@/lib/security";

const bad = (m: string) => NextResponse.json({ error: m }, { status: 400 });

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const rl = rateLimit(`jup:${clientIp(req)}`, 120, 60_000);
  if (!rl.ok) return tooMany(rl.retryAfter);
  const u = req.nextUrl;
  const op = u.searchParams.get("op");
  try {
    if (op === "quote") {
      const mode = u.searchParams.get("swapMode") === "ExactOut" ? "ExactOut" as const : "ExactIn" as const;
      const inputMint = u.searchParams.get("inputMint") ?? "", outputMint = u.searchParams.get("outputMint") ?? "", amount = u.searchParams.get("amount") ?? "";
      const slippageBps = Number(u.searchParams.get("slippageBps") ?? 50);
      if (!BASE58_KEY.test(inputMint) || !BASE58_KEY.test(outputMint)) return bad("bad mint");
      if (!/^[1-9][0-9]{0,19}$/.test(amount)) return bad("bad amount");
      if (!Number.isInteger(slippageBps) || slippageBps < 1 || slippageBps > 5_000) return bad("bad slippage");
      const q = await jupQuote(inputMint, outputMint, amount, slippageBps, mode);
      return NextResponse.json(q);
    }
    if (op === "orders") {
      const user = u.searchParams.get("user");
      if (!user) return NextResponse.json({ orders: [] });
      if (!BASE58_KEY.test(user)) return bad("bad user");
      return NextResponse.json({ orders: await jupOrders(user) });
    }
    return NextResponse.json({ error: "Unknown op" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: safeError(e) }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  const rl = rateLimit(`jup:${clientIp(req)}`, 60, 60_000);
  if (!rl.ok) return tooMany(rl.retryAfter);
  try {
    const b = await req.json();
    if (b?.userPublicKey != null && !BASE58_KEY.test(String(b.userPublicKey))) return bad("bad wallet");
    if (b?.maker != null && !BASE58_KEY.test(String(b.maker))) return bad("bad wallet");
    if (b.op === "swap") return NextResponse.json({ swapTransaction: await jupSwapTx(b.quoteResponse, b.userPublicKey) });
    if (b.op === "create") return NextResponse.json(await jupCreateOrder(b));
    if (b.op === "execute") return NextResponse.json({ signature: await jupExecute(b.signedTransaction, b.requestId) });
    if (b.op === "cancel") return NextResponse.json(await jupCancelOrder(b.maker, b.order));
    return NextResponse.json({ error: "Unknown op" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: safeError(e) }, { status: 400 });
  }
}
