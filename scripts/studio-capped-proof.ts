// One-off proof: capped 5x open should land; 6x with the cap flag should be rejected by the upgraded program.
import fs from "fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { CouponVault, TOKEN_2022, USDC_DECIMALS, toRaw } from "../src/lib/vault/sdk";
import { DEPLOYMENT } from "../src/lib/vault/deployment";
import { PerpsClient } from "../src/lib/perps/sdk";
import { PERPS, PERPS_REG } from "../src/lib/perps/config";
import { keypairSigner, sendPolling } from "../src/lib/predict/send";

if (!DEPLOYMENT) throw new Error("missing deployment");
const conn = new Connection(process.env.DEVNET_RPC || "https://api.devnet.solana.com", "confirmed");
const load = (f: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(f, "utf8"))));
const admin = load(".keys/deployer.json");
const trader = load(".keys/tester.json");
const vault = new CouponVault(DEPLOYMENT);
const pc = new PerpsClient(PERPS.programId);
const usdc = vault.usdc;
const sol = PERPS_REG.markets.find((m) => m.symbol === "SOL");
if (!sol) throw new Error("no SOL market");
const market = new PublicKey(sol.market);
const price = new PublicKey(sol.priceAccount);
const ata = getAssociatedTokenAddressSync(usdc, trader.publicKey, true, TOKEN_2022);
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function send(step: string, ixs: Parameters<typeof sendPolling>[1], signer: Keypair, extra: Keypair[] = []) {
  const sig = await sendPolling(conn, ixs, signer.publicKey, keypairSigner(signer), extra);
  log(step, sig);
  return sig;
}

const proofs: { step: string; sig: string; by: string }[] = [];
async function main() {
  const collateral = toRaw(2, USDC_DECIMALS);
  const size5 = toRaw(10, USDC_DECIMALS); // 5x
  const size6 = toRaw(12, USDC_DECIMALS); // 6x, should fail when capped
  const acceptable = 1_000_000_000_000n; // $1,000,000 wide cap
  await send("tester: mint 10 USDC for cap proof", [
    createAssociatedTokenAccountIdempotentInstruction(trader.publicKey, ata, trader.publicKey, usdc, TOKEN_2022),
    vault.adminMint(admin.publicKey, usdc, ata, toRaw(10, USDC_DECIMALS)),
  ], trader, [admin]).then((sig) => proofs.push({ step: "tester: mint 10 USDC for cap proof", sig, by: trader.publicKey.toBase58() }));

  const ok = await send("tester: capped open 5x SOL long $10", [
    pc.open(trader.publicKey, market, price, usdc, ata, 0, size5, collateral, acceptable, true),
  ], trader);
  proofs.push({ step: "tester: capped open 5x SOL long $10", sig: ok, by: trader.publicKey.toBase58() });

  try {
    await send("tester: capped open 6x should fail", [
      pc.open(trader.publicKey, market, price, usdc, ata, 0, size6, collateral, acceptable, true),
    ], trader);
    log("ERROR: 6x capped open unexpectedly succeeded");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log("6x capped open rejected (expected):", msg.slice(0, 240));
    proofs.push({ step: "tester: capped 6x rejected (no sig, program cap)", sig: "", by: trader.publicKey.toBase58() });
    // don't record empty sigs; just log
    proofs.pop();
  }

  const out = "docs/studio-seed-proofs.json";
  const prev = JSON.parse(fs.readFileSync(out, "utf8"));
  const have = new Set(prev.proofs.map((p: {sig: string}) => p.sig));
  const added = proofs.filter((p) => p.sig && !have.has(p.sig));
  fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), proofs: [...prev.proofs, ...added] }, null, 2) + "\n");
  log("added", added.length, "sigs");
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
