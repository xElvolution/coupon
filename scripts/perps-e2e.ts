// End to end check of coupon_perps on devnet against the real Pyth SOL/USD account.
//   PERPS_CLUSTER=devnet bun scripts/perps-e2e.ts
// Uses a test wallet (.keys/perps-e2e.json), the Coupon faucet for test USDC, and expects the keeper
// (scripts/perps-keeper.ts watch) to be running: it fills limit / take profit / stop loss orders and liquidates.
// Writes every signature to docs/perps-proofs.devnet.json. Keys are never printed.
import fs from "fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PerpsClient, TOKEN_2022, decodePrice, ORDER_KIND, type Side } from "../src/lib/perps/sdk";
import { keypairSigner, sendPolling } from "../src/lib/predict/send";
import { CouponVault } from "../src/lib/vault/sdk";
import { DEPLOYMENT } from "../src/lib/vault/deployment";
import reg from "../src/lib/perps/registry.devnet.json";

const conn = new Connection(process.env.PERPS_RPC || reg.rpc, "confirmed");
const client = new PerpsClient(new PublicKey(reg.programId));
const load = (f: string, env?: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env && process.env[env] ? process.env[env]! : fs.readFileSync(f, "utf8"))));
const user = load(".keys/perps-e2e.json");
const admin = load(".keys/perps-admin.json", "COUPON_PERPS_ADMIN_KEY");
const faucetAdmin = load(".keys/deployer.json", "COUPON_ADMIN_KEY");
const usdc = new PublicKey(reg.usdcMint);
const ata = getAssociatedTokenAddressSync(usdc, user.publicKey, false, TOKEN_2022);
const lpAta = getAssociatedTokenAddressSync(client.lpMint, user.publicKey, false, TOKEN_2022);
const m = reg.markets.find((x) => x.symbol === "SOL")!;
const market = new PublicKey(m.market);
const priceAcc = new PublicKey(m.priceAccount);
const pairs = reg.markets.map((x) => ({ market: new PublicKey(x.market), price: new PublicKey(x.priceAccount) }));
const U = (usd: number) => BigInt(Math.round(usd * 1e6));
const proofs: { step: string; sig: string; by: string; detail?: string }[] = [];
// E2E_ONLY=liq resumes at the liquidation check, keeping the proofs of an earlier partial run
const ONLY = process.env.E2E_ONLY;
if (ONLY && fs.existsSync("docs/perps-proofs.devnet.partial.json")) proofs.push(...JSON.parse(fs.readFileSync("docs/perps-proofs.devnet.partial.json", "utf8")));
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function send(step: string, ixs: Parameters<typeof sendPolling>[1], signer = user, extra: Keypair[] = [], detail?: string) {
  const sig = await sendPolling(conn, ixs, signer.publicKey, keypairSigner(signer), extra);
  proofs.push({ step, sig, by: signer === admin ? "perps admin" : "test wallet", detail });
  log(step, sig);
  return sig;
}
async function price() {
  for (;;) {
    const p = decodePrice(await conn.getAccountInfo(priceAcc));
    if (p && Date.now() / 1000 - p.publishTime < 60) return p;
    await sleep(3000);
  }
}
async function position(side: Side) {
  const a = await conn.getAccountInfo(client.position(market, user.publicKey, side));
  if (!a) return null;
  const all = await client.fetchPositions(conn, user.publicKey);
  return all.find((p) => p.market.equals(market) && p.side === side) ?? null;
}
/** wait for the keeper to act on `account`, return its newest signature that is not `after` */
async function keeperSig(step: string, account: PublicKey, done: () => Promise<boolean>, timeoutS = 240) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutS * 1000) {
    if (await done()) {
      const sigs = await conn.getSignaturesForAddress(account, { limit: 5 });
      for (const s of sigs) {
        const tx = await conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
        const signer = tx?.transaction.message.getAccountKeys().get(0)?.toBase58();
        if (signer === reg.keeper) { proofs.push({ step, sig: s.signature, by: "keeper" }); log(step, s.signature); return s.signature; }
      }
    }
    await sleep(4000);
  }
  throw new Error(`${step}: keeper did not act in ${timeoutS}s`);
}
let nonce = BigInt(Date.now());

async function main() {
  if (!DEPLOYMENT) throw new Error("no Coupon deployment");
  const vault = new CouponVault(DEPLOYMENT);
  const cfg = await client.fetchConfig(conn);
  if (!cfg) throw new Error("perps config missing");

  if (ONLY !== "liq") {
  let p: Awaited<ReturnType<typeof price>>;
  await send("faucet: 10,000 test USDC (coupon_faucet admin_mint)", [
    createAssociatedTokenAccountIdempotentInstruction(user.publicKey, ata, user.publicKey, usdc, TOKEN_2022),
    createAssociatedTokenAccountIdempotentInstruction(user.publicKey, lpAta, user.publicKey, client.lpMint, TOKEN_2022),
    vault.adminMint(faucetAdmin.publicKey, usdc, ata, U(10_000)),
  ], user, [faucetAdmin]);

  // LP
  await send("LP deposit 1,000 USDC", [client.lp("deposit", user.publicKey, usdc, ata, lpAta, U(1000), 0n, pairs)]);
  const lpBal = BigInt((await conn.getTokenAccountBalance(lpAta)).value.amount);
  await send("LP withdraw half of the LP shares", [client.lp("withdraw", user.publicKey, usdc, ata, lpAta, lpBal / 2n, 0n, pairs)], user, [], `${lpBal / 2n} shares`);

  // market open, add / remove collateral, market close (long)
  p = await price();
  await send("market open long $2,000 at 10x", [client.open(user.publicKey, market, priceAcc, usdc, ata, 0, U(2000), U(200), U(p.price * 1.01))], user, [], `Pyth SOL/USD ${p.price.toFixed(4)}`);
  await send("add collateral $50", [client.addCollateral(user.publicKey, market, usdc, ata, 0, U(50))]);
  await send("remove collateral $25", [client.removeCollateral(user.publicKey, market, priceAcc, usdc, ata, 0, U(25))]);
  p = await price();
  await send("market close half the long", [client.close(user.publicKey, market, priceAcc, usdc, ata, 0, U(1000), U(p.price * 0.99))]);

  // take profit on the remaining long: trigger just under the mark, so the next keeper pass fills it
  p = await price();
  const tpNonce = nonce++;
  await send("place take profit on the long", [client.placeOrder(user.publicKey, market, usdc, ata, tpNonce, ORDER_KIND.TAKE_PROFIT, 0, U(p.price * 0.998), U(1000), 0n)], user, [], `trigger ${(p.price * 0.998).toFixed(4)}, mark ${p.price.toFixed(4)}`);
  const tpOrder = client.order(user.publicKey, tpNonce);
  await keeperSig("keeper fills the take profit", tpOrder, async () => !(await conn.getAccountInfo(tpOrder)));

  // short, stop loss
  p = await price();
  await send("market open short $1,500 at 10x", [client.open(user.publicKey, market, priceAcc, usdc, ata, 1, U(1500), U(150), U(p.price * 0.99))]);
  p = await price();
  const slNonce = nonce++;
  await send("place stop loss on the short", [client.placeOrder(user.publicKey, market, usdc, ata, slNonce, ORDER_KIND.STOP_LOSS, 1, U(p.price * 0.998), U(1500), 0n)], user, [], `trigger ${(p.price * 0.998).toFixed(4)}, mark ${p.price.toFixed(4)}`);
  const slOrder = client.order(user.publicKey, slNonce);
  await keeperSig("keeper fills the stop loss", slOrder, async () => !(await conn.getAccountInfo(slOrder)));

  // limit open: one marketable (keeper fills), one far away (cancelled)
  p = await price();
  const limNonce = nonce++;
  await send("place limit long $1,000 at 10x", [client.placeOrder(user.publicKey, market, usdc, ata, limNonce, ORDER_KIND.LIMIT, 0, U(p.price * 1.002), U(1000), U(100))], user, [], `limit ${(p.price * 1.002).toFixed(4)}, mark ${p.price.toFixed(4)}`);
  const limOrder = client.order(user.publicKey, limNonce);
  await keeperSig("keeper fills the limit long", limOrder, async () => !(await conn.getAccountInfo(limOrder)));
  p = await price();
  await send("market close the limit long", [client.close(user.publicKey, market, priceAcc, usdc, ata, 0, U(1000), U(p.price * 0.99))]);
  const farNonce = nonce++;
  await send("place limit long far below the mark", [client.placeOrder(user.publicKey, market, usdc, ata, farNonce, ORDER_KIND.LIMIT, 0, U(p.price * 0.5), U(500), U(50))]);
  await send("cancel that limit order", [client.cancelOrder(user.publicKey, client.order(user.publicKey, farNonce), usdc, ata)]);

  }
  // liquidation: 19x long, admin raises maintenance margin to 6% (above the position's margin), keeper liquidates, admin restores 2.5%
  const p2 = await price();
  await send("market open long $1,000 at 19x", [client.open(user.publicKey, market, priceAcc, usdc, ata, 0, U(1000), U(53), U(p2.price * 1.01))]);
  const orig = cfg.params;
  await send("admin sets maintenance margin to 6% (test)", [client.setParams(admin.publicKey, cfg.keeper, { ...orig, maintBps: 600 })], admin);
  const pos = client.position(market, user.publicKey, 0);
  try {
    await keeperSig("keeper liquidates the 19x long", pos, async () => !(await position(0)));
  } finally {
    await send("admin restores maintenance margin to 2.5%", [client.setParams(admin.publicKey, cfg.keeper, orig)], admin);
  }

  fs.writeFileSync("docs/perps-proofs.devnet.json", JSON.stringify({
    cluster: "devnet", program: reg.programId, market: m.market, pythPriceAccount: m.priceAccount, pythFeed: `Crypto.SOL/USD ${m.feedId}`,
    wallet: user.publicKey.toBase58(), keeper: reg.keeper, at: new Date().toISOString(),
    note: "Every signature below is a devnet transaction against the real Pyth SOL/USD receiver account. Orders and the liquidation were executed by the keeper process.",
    flows: proofs,
  }, null, 2) + "\n");
  if (fs.existsSync("docs/perps-proofs.devnet.partial.json")) fs.unlinkSync("docs/perps-proofs.devnet.partial.json");
  log("done", proofs.length, "transactions, docs/perps-proofs.devnet.json");
}
main().catch((e) => { console.error(String(e).slice(0, 400)); if (proofs.length) fs.writeFileSync("docs/perps-proofs.devnet.partial.json", JSON.stringify(proofs, null, 2)); process.exit(1); });
