/** Jupiter Swap v1 + Trigger v1 (lite, keyless). Used for spot xStocks and crypto. */

export const JUP = "https://lite-api.jup.ag";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";

export type JupQuote = {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan: unknown[];
  swapUsdValue?: string;
};

export type TriggerOrder = {
  order?: string;
  userPubkey?: string;
  inputMint: string;
  outputMint: string;
  makingAmount: string;
  takingAmount: string;
  expiredAt?: number | string | null;
  createdAt?: string;
  status?: string;
};

export async function jupQuote(inputMint: string, outputMint: string, amount: string, slippageBps: number, swapMode: "ExactIn" | "ExactOut" = "ExactIn"): Promise<JupQuote> {
  const q = new URLSearchParams({ inputMint, outputMint, amount, slippageBps: String(slippageBps), swapMode });
  const r = await fetch(`${JUP}/swap/v1/quote?${q}`, { cache: "no-store" });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || j.errorCode || `Quote failed (${r.status})`);
  return j as JupQuote;
}

export async function jupSwapTx(quoteResponse: JupQuote, userPublicKey: string): Promise<string> {
  const r = await fetch(`${JUP}/swap/v1/swap`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quoteResponse, userPublicKey, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }),
  });
  const j = await r.json();
  if (!r.ok || !j.swapTransaction) throw new Error(j.error || "Could not build the swap");
  return j.swapTransaction as string;
}

export async function jupCreateOrder(body: {
  inputMint: string; outputMint: string; maker: string; payer: string;
  makingAmount: string; takingAmount: string; expiredAt?: number;
}): Promise<{ order: string; transaction: string; requestId: string }> {
  const r = await fetch(`${JUP}/trigger/v1/createOrder`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      inputMint: body.inputMint,
      outputMint: body.outputMint,
      maker: body.maker,
      payer: body.payer,
      params: {
        makingAmount: body.makingAmount,
        takingAmount: body.takingAmount,
        ...(body.expiredAt ? { expiredAt: String(body.expiredAt) } : {}),
      },
      computeUnitPrice: "auto",
    }),
  });
  const j = await r.json();
  if (!r.ok || !j.transaction) throw new Error(j.cause || j.error || "Could not create the order");
  return { order: j.order, transaction: j.transaction, requestId: j.requestId };
}

export async function jupExecute(signedTransaction: string, requestId: string): Promise<string> {
  const r = await fetch(`${JUP}/trigger/v1/execute`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ signedTransaction, requestId }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.cause || j.error || "Could not submit the order");
  return (j.signature || j.txid || j.txId || "") as string;
}

export async function jupCancelOrder(maker: string, order: string): Promise<{ transaction: string; requestId?: string }> {
  const r = await fetch(`${JUP}/trigger/v1/cancelOrder`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ maker, order, computeUnitPrice: "auto" }),
  });
  const j = await r.json();
  if (!r.ok || !(j.transaction || j.transactions?.[0])) throw new Error(j.cause || j.error || "Could not cancel");
  return { transaction: j.transaction || j.transactions[0], requestId: j.requestId };
}

export async function jupOrders(user: string): Promise<TriggerOrder[]> {
  const r = await fetch(`${JUP}/trigger/v1/getTriggerOrders?user=${user}&orderStatus=active`, { cache: "no-store" });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "Could not load orders");
  const rows = j.orders || j.data || j.triggerOrders || [];
  return rows as TriggerOrder[];
}
