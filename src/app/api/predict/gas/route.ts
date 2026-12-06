import fs from "fs";
import { NextResponse } from "next/server";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram } from "@solana/web3.js";
import { PM_AMM } from "@/lib/predict/config";
import { sendPolling, keypairSigner } from "@/lib/predict/send";
import { clientIp, rateLimit, safeError, tooMany } from "@/lib/security";

export const dynamic = "force-dynamic";

// Devnet gas drip: the pm-AMM faucet gives mUSDC but its SOL reserve can run dry.
// Sends 0.01 devnet SOL to a wallet below 0.004 SOL, at most once per wallet per 6 hours.
const DRIP = 0.01 * LAMPORTS_PER_SOL;
const seen = new Map<string, number>();

function gasKey(): Keypair | null {
  try {
    const raw = process.env.COUPON_GAS_KEY ?? (fs.existsSync(".keys/gas.json") ? fs.readFileSync(".keys/gas.json", "utf8") : null);
    return raw ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw))) : null;
  } catch {
    return null;
  }
}

/** whole-instance cap so fresh wallets cannot drain the gas key */
const DAILY_CAP = 300;

export async function POST(req: Request) {
  const ip = rateLimit(`gas:${clientIp(req)}`, 3, 6 * 3600_000);
  if (!ip.ok) return tooMany(ip.retryAfter);
  let wallet: PublicKey;
  try {
    wallet = new PublicKey((await req.json()).wallet);
  } catch {
    return NextResponse.json({ ok: false, error: "bad wallet" }, { status: 400 });
  }
  const key = gasKey();
  if (!key) return NextResponse.json({ ok: false, error: "gas drip not configured" }, { status: 503 });
  const last = seen.get(wallet.toBase58()) ?? 0;
  if (Date.now() - last < 6 * 3600_000) return NextResponse.json({ ok: false, error: "already dripped recently" }, { status: 429 });
  const conn = new Connection(PM_AMM.rpc, "confirmed");
  const bal = await conn.getBalance(wallet);
  if (bal >= 0.004 * LAMPORTS_PER_SOL) return NextResponse.json({ ok: true, skipped: true, sol: bal / LAMPORTS_PER_SOL });
  if (!rateLimit("gas:all", DAILY_CAP, 24 * 3600_000).ok) return NextResponse.json({ ok: false, error: "gas drip is resting for today" }, { status: 429 });
  seen.set(wallet.toBase58(), Date.now());
  try {
    const sig = await sendPolling(conn, [SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: wallet, lamports: DRIP })], key.publicKey, keypairSigner(key));
    return NextResponse.json({ ok: true, signature: sig, sol: DRIP / LAMPORTS_PER_SOL });
  } catch (e) {
    seen.delete(wallet.toBase58());
    return NextResponse.json({ ok: false, error: safeError(e, 160) }, { status: 502 });
  }
}
