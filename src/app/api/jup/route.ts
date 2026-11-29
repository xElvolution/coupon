import { NextRequest, NextResponse } from "next/server";
import { jupCancelOrder, jupCreateOrder, jupExecute, jupOrders, jupQuote, jupSwapTx } from "@/lib/jupiter";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const u = req.nextUrl;
  const op = u.searchParams.get("op");
  try {
    if (op === "quote") {
      const mode = u.searchParams.get("swapMode") === "ExactOut" ? "ExactOut" as const : "ExactIn" as const;
      const q = await jupQuote(u.searchParams.get("inputMint")!, u.searchParams.get("outputMint")!, u.searchParams.get("amount")!, Number(u.searchParams.get("slippageBps") ?? 50), mode);
      return NextResponse.json(q);
    }
    if (op === "orders") {
      const user = u.searchParams.get("user");
      if (!user) return NextResponse.json({ orders: [] });
      return NextResponse.json({ orders: await jupOrders(user) });
    }
    return NextResponse.json({ error: "Unknown op" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message ?? e) }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    if (b.op === "swap") return NextResponse.json({ swapTransaction: await jupSwapTx(b.quoteResponse, b.userPublicKey) });
    if (b.op === "create") return NextResponse.json(await jupCreateOrder(b));
    if (b.op === "execute") return NextResponse.json({ signature: await jupExecute(b.signedTransaction, b.requestId) });
    if (b.op === "cancel") return NextResponse.json(await jupCancelOrder(b.maker, b.order));
    return NextResponse.json({ error: "Unknown op" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message ?? e) }, { status: 400 });
  }
}
