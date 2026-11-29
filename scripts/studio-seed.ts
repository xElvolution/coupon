// Seed real coupon holders on the live programs so Copy and the leaderboard have onchain rows.
// Uses program-controlled wallets already on the cluster. Never prints secret key material.
//   bun scripts/studio-seed.ts
import fs from "fs";
import { Connection, Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { CouponVault, TOKEN_2022, USDC_DECIMALS, X_DECIMALS, toRaw } from "../src/lib/vault/sdk";
import { DEPLOYMENT } from "../src/lib/vault/deployment";
import { keypairSigner, sendPolling } from "../src/lib/predict/send";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";

if (!DEPLOYMENT) throw new Error("missing deployment");
const conn = new Connection(process.env.DEVNET_RPC || process.env.NEXT_PUBLIC_SOLANA_RPC || "https://api.devnet.solana.com", "confirmed");
const load = (f: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(f, "utf8"))));
const admin = load(".keys/deployer.json");
const vault = new CouponVault(DEPLOYMENT);
const wallets: { name: string; kp: Keypair; legs: { symbol: string; shares: number; sellHalf?: boolean }[] }[] = [
  { name: "tester", kp: load(".keys/tester.json"), legs: [{ symbol: "SPYx", shares: 25 }, { symbol: "AAPLx", shares: 10 }] },
  { name: "uitester", kp: load(".keys/uitester.json"), legs: [{ symbol: "SPYx", shares: 15, sellHalf: true }] },
  { name: "perps-e2e", kp: load(".keys/perps-e2e.json"), legs: [{ symbol: "QQQx", shares: 40 }, { symbol: "NVDAx", shares: 8 }] },
  { name: "receiver", kp: load(".keys/receiver.json"), legs: [{ symbol: "METAx", shares: 12 }] },
];
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const proofs: { step: string; sig: string; by: string }[] = [];

async function send(step: string, ixs: Parameters<typeof sendPolling>[1], signer: Keypair, extra: Keypair[] = []) {
  const sig = await sendPolling(conn, ixs, signer.publicKey, keypairSigner(signer), extra);
  proofs.push({ step, sig, by: signer.publicKey.toBase58() });
  log(step, sig);
  return sig;
}

function market(symbol: string) {
  const m = DEPLOYMENT!.markets.find((x) => x.symbol === symbol && !x.testOnly);
  if (!m) throw new Error("no market " + symbol);
  return m;
}

async function main() {
  const funder = load(".keys/resolver.json");
  for (const w of wallets) {
    const bal = await conn.getBalance(w.kp.publicKey);
    const need = 0.02 * LAMPORTS_PER_SOL;
    if (bal < need && w.kp.publicKey.toBase58() !== funder.publicKey.toBase58()) {
      const lamports = Math.ceil(need - bal);
      await send(`${w.name}: fee top-up`, [SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: w.kp.publicKey, lamports })], funder);
    }
  }
  for (const w of wallets) {
    for (const leg of w.legs) {
      const m = market(leg.symbol);
      const x = new PublicKey(m.xMint);
      const ata = getAssociatedTokenAddressSync(x, w.kp.publicKey, true, TOKEN_2022);
      const raw = toRaw(leg.shares, X_DECIMALS);
      await send(`${w.name}: mint ${leg.shares} ${leg.symbol}`, [
        createAssociatedTokenAccountIdempotentInstruction(w.kp.publicKey, ata, w.kp.publicKey, x, TOKEN_2022),
        vault.adminMint(admin.publicKey, x, ata, raw),
      ], w.kp, [admin]);
      const sellRaw = leg.sellHalf ? raw / 2n : 0n;
      const ixs = [...vault.split(w.kp.publicKey, m, raw)];
      if (sellRaw > 0n) {
        // tiny min out so the sale can still land if the pool is thin
        ixs.push(...vault.swapSell(w.kp.publicKey, m, sellRaw, 1n, "d"));
      }
      await send(`${w.name}: split ${leg.symbol}${sellRaw ? " + sell half coupon" : ""}`, ixs, w.kp);
    }
  }
  const out = "docs/studio-seed-proofs.json";
  fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), proofs }, null, 2));
  log("wrote", out, proofs.length, "sigs");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
