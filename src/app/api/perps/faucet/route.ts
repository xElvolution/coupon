import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { perpsConn, registry } from "@/lib/perps/server";
import { TOKEN_2022 } from "@/lib/perps/sdk";
import { keypairSigner, sendPolling } from "@/lib/predict/send";

export const dynamic = "force-dynamic";
const last = new Map<string, number>();

/** Local cluster only: 10,000 test USDC and 2 SOL per wallet per 10 minutes. Devnet uses the Coupon faucet program. */
export async function POST(req: NextRequest) {
  const reg = registry();
  if (reg.faucet !== "local") return NextResponse.json({ error: "use the Coupon faucet on devnet" }, { status: 400 });
  const { wallet } = await req.json().catch(() => ({}));
  let owner: PublicKey;
  try { owner = new PublicKey(wallet); } catch { return NextResponse.json({ error: "bad wallet" }, { status: 400 }); }
  const k = owner.toBase58();
  if (Date.now() - (last.get(k) ?? 0) < 600_000) return NextResponse.json({ error: "Try again in a few minutes" }, { status: 429 });
  last.set(k, Date.now());
  const raw = process.env.COUPON_PERPS_ADMIN_KEY ?? fs.readFileSync(path.join(process.cwd(), ".keys/perps-admin.json"), "utf8");
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  const conn = perpsConn();
  const usdc = new PublicKey(reg.usdcMint);
  try {
    if ((await conn.getBalance(owner)) < 0.5 * LAMPORTS_PER_SOL) await conn.requestAirdrop(owner, 2 * LAMPORTS_PER_SOL);
    const ata = getAssociatedTokenAddressSync(usdc, owner, true, TOKEN_2022);
    const sig = await sendPolling(conn, [
      createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata, owner, usdc, TOKEN_2022),
      createMintToInstruction(usdc, ata, admin.publicKey, 10_000_000_000n, [], TOKEN_2022),
    ], admin.publicKey, keypairSigner(admin));
    return NextResponse.json({ ok: true, amount: 10000, signature: sig });
  } catch (e) {
    last.delete(k);
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 502 });
  }
}
