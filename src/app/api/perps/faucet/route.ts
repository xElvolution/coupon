import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { perpsConn, registry } from "@/lib/perps/server";
import { TOKEN_2022 } from "@/lib/perps/sdk";
import { keypairSigner, sendPolling } from "@/lib/predict/send";
import { CouponVault } from "@/lib/vault/sdk";
import { DEPLOYMENT } from "@/lib/vault/deployment";
import { clientIp, rateLimit, safeError, tooMany } from "@/lib/security";

export const dynamic = "force-dynamic";
const last = new Map<string, number>();

const readKey = (env: string, file: string) =>
  Keypair.fromSecretKey(Uint8Array.from(JSON.parse(process.env[env] ?? fs.readFileSync(path.join(process.cwd(), file), "utf8"))));

/**
 * 10,000 test USDC per wallet per 10 minutes. Local: minted by the perps admin (plus 2 SOL airdrop).
 * Devnet: minted through the coupon_faucet program's admin_mint (test USDC only, nothing of value).
 */
export async function POST(req: NextRequest) {
  const ip = rateLimit(`faucet:${clientIp(req)}`, 3, 3_600_000);
  if (!ip.ok) return tooMany(ip.retryAfter);
  const reg = registry();
  const { wallet } = await req.json().catch(() => ({}));
  let owner: PublicKey;
  try { owner = new PublicKey(wallet); } catch { return NextResponse.json({ error: "bad wallet" }, { status: 400 }); }
  const k = owner.toBase58();
  if (Date.now() - (last.get(k) ?? 0) < 600_000) return NextResponse.json({ error: "Try again in a few minutes" }, { status: 429 });
  last.set(k, Date.now());
  const conn = perpsConn();
  const usdc = new PublicKey(reg.usdcMint);
  if (reg.faucet === "coupon") {
    try {
      if (!DEPLOYMENT) throw new Error("no Coupon deployment");
      const vault = new CouponVault(DEPLOYMENT);
      const faucetAdmin = readKey("COUPON_ADMIN_KEY", ".keys/deployer.json");
      const payer = readKey("COUPON_PERPS_ADMIN_KEY", ".keys/perps-admin.json");
      const ata = getAssociatedTokenAddressSync(usdc, owner, true, TOKEN_2022);
      const sig = await sendPolling(conn, [
        createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata, owner, usdc, TOKEN_2022),
        vault.adminMint(faucetAdmin.publicKey, usdc, ata, 10_000_000_000n),
      ], payer.publicKey, keypairSigner(payer), [faucetAdmin]);
      return NextResponse.json({ ok: true, amount: 10000, signature: sig });
    } catch (e) {
      last.delete(k);
      return NextResponse.json({ error: safeError(e) }, { status: 502 });
    }
  }
  const admin = readKey("COUPON_PERPS_ADMIN_KEY", ".keys/perps-admin.json");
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
    return NextResponse.json({ error: safeError(e) }, { status: 502 });
  }
}
