// Devnet proofs for Pools, Farms and Earn vaults, built with the same SDK builders the app uses.
// The app signs with the connected Privy wallet; Privy does not run on localhost, so these proofs
// are signed by a dedicated test wallet (.keys/pools-tester.json) funded with 0.2 SOL by the deployer
// and test tokens from the faucet. Farm rewards are swept from the treasury in exactly the perps
// fees measured on chain (src/lib/farm/revenue.ts), never a made-up amount.
//   ADMIN_KEY=/path/deployer.json bun scripts/farms-proofs.ts [pools|farms|vaults|all]
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import fs from "fs";
import { CouponVault, type Deployment } from "../src/lib/vault/sdk";
import vdep from "../src/lib/vault/deployment.devnet.json";
import perps from "../src/lib/perps/registry.devnet.json";
import { poolDefs, type Reserves } from "../src/lib/pools/core";
import { FarmClient, readFarm, readStake, readVault, readVaultPos, pendingOf, harvestMinLp, type FarmDeployment } from "../src/lib/farm/sdk";
import fdep from "../src/lib/farm/deployment.devnet.json";
import { measurePerpsRevenue, withRetry } from "../src/lib/farm/revenue";

const what = process.argv[2] ?? "all";
const conn = new Connection(process.env.RPC ?? "https://api.devnet.solana.com", "confirmed");
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
const admin = load(process.env.ADMIN_KEY ?? ".keys/deployer.json");
const TESTER = ".keys/pools-tester.json";
if (!fs.existsSync(TESTER)) fs.writeFileSync(TESTER, JSON.stringify(Array.from(Keypair.generate().secretKey)));
const user = load(TESTER);
const vault = new CouponVault(vdep as unknown as Deployment);
const fc = new FarmClient(vault, fdep as FarmDeployment);
const pools = poolDefs(vault);
const P = pools.find((p) => p.id === "AAPLx-p")!;
const D = pools.find((p) => p.id === "AAPLx-d")!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const url = (s: string) => `https://solscan.io/tx/${s}?cluster=devnet`;

async function send(label: string, ixs: TransactionInstruction[], signers: Keypair[] = [user]) {
  const sig = await withRetry(() => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers, { commitment: "confirmed" }));
  await sleep(1500);
  const tx = await withRetry(() => conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
  const events = (tx?.meta?.logMessages ?? []).filter((l) => l.includes("event:")).map((l) => l.replace(/^Program log: /, ""));
  console.log(label, sig, events.join(" | "));
  return { step: label, sig, solscan: url(sig), signer: signers[0].publicKey.toBase58(), events, at: new Date((tx?.blockTime ?? 0) * 1000).toISOString() };
}
const bal = async (mint: string | PublicKey, owner: PublicKey) =>
  BigInt((await withRetry(() => conn.getTokenAccountBalance(vault.ata(new PublicKey(mint), owner)))).value.amount);
const reserves = async (p: typeof P): Promise<Reserves> => {
  const [t, u, lp] = await withRetry(() => conn.getMultipleAccountsInfo([new PublicKey(p.poolToken), new PublicKey(p.poolUsdc), new PublicKey(p.lp)], "confirmed"));
  return { token: t!.data.readBigUInt64LE(64), usdc: u!.data.readBigUInt64LE(64), supply: lp!.data.readBigUInt64LE(36) };
};
const write = (f: string, body: object) => fs.writeFileSync(f, JSON.stringify({ cluster: "devnet", generatedAt: new Date().toISOString(), tester: user.publicKey.toBase58(), ...body }, null, 2) + "\n");

// ---- funding ----
if ((await conn.getBalance(user.publicKey)) < 0.1e9)
  await send("fund tester 0.2 SOL", [SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: user.publicKey, lamports: 0.2e9 })], [admin]);
const xMint = vault.keys(P.dep).x;
const SETUP = ".keys/pools-tester-setup.json";
const setup: object[] = fs.existsSync(SETUP) ? JSON.parse(fs.readFileSync(SETUP, "utf8")) : [];
if ((await conn.getTokenAccountBalance(vault.ata(vault.usdc, user.publicKey)).catch(() => null)) === null) {
  setup.push(await send("faucet USDC", vault.faucet(user.publicKey, vault.usdc)));
  setup.push(await send("faucet AAPLx", vault.faucet(user.publicKey, xMint)));
  setup.push(await send("split 2 AAPLx into 2 shares + 2 coupons", vault.split(user.publicKey, P.dep, 2n * 10n ** 8n)));
  fs.writeFileSync(SETUP, JSON.stringify(setup, null, 2));
}

// ---- pools: add and remove liquidity on both AAPL pools ----
if (what === "pools" || what === "all") {
  const steps: object[] = [...setup];
  for (const [p, amt] of [[P, 10n ** 8n], [D, 10n ** 8n]] as const) {
    const r = await reserves(p);
    const usdcIn = (amt * r.usdc + r.token - 1n) / r.token;
    const lp = (amt * r.supply) / r.token;
    steps.push({ ...(await send(`add liquidity ${p.id}: 1 ${p.label} + ${Number(usdcIn) / 1e6} USDC`, vault.addLiquidity(user.publicKey, p.dep, amt, (usdcIn * 1005n) / 1000n, (lp * 995n) / 1000n, p.side))), pool: p.pair, reservesBefore: { token: String(r.token), usdc: String(r.usdc), lpSupply: String(r.supply) } });
    const have = await bal(p.lp, user.publicKey);
    const half = have / 2n;
    steps.push({ ...(await send(`remove 50% liquidity ${p.id}: ${Number(half) / 1e8} LP`, vault.removeLiquidity(user.publicKey, p.dep, half, 0n, 0n, p.side))), pool: p.pair });
  }
  write("docs/pools-proofs.devnet.json", { program: vault.marketId.toBase58(), note: "Constant product pools with a 0.30% fee that stays in the pool for LPs. Signed by a test wallet with the app's SDK builders (src/lib/vault/sdk.ts).", steps });
}

// ---- farms: stake LP, sweep measured perps fees, claim, unstake ----
const now = Math.floor(Date.now() / 1000);
let revenue: Awaited<ReturnType<typeof measurePerpsRevenue>> | null = null;
const measure = async () => (revenue ??= await measurePerpsRevenue(conn, perps.markets.map((m) => m.market), now - 30 * 86400, now));
const treasuryUsdc = async (need: bigint) => {
  const have = await bal(vault.usdc, admin.publicKey).catch(() => 0n);
  if (have < need) return [await send("treasury: faucet test USDC (devnet stand-in for the perps fee vault)", vault.faucet(admin.publicKey, vault.usdc), [admin])];
  return [];
};
if (what === "farms" || what === "all") {
  const rev = await measure();
  console.log("measured 30d perps revenue", rev);
  const steps: object[] = [];
  const lp = await bal(P.lp, user.publicKey);
  steps.push(await send(`stake ${Number(lp) / 1e8} ${P.id} LP`, fc.stakeIx(user.publicKey, P, lp)));
  const amount = BigInt(Math.round(rev.perpsFees * 1e6));
  steps.push(...(await treasuryUsdc(amount)));
  steps.push({ ...(await send(`sweep ${rev.perpsFees.toFixed(6).replace(/\.?0+$/, "")} USDC perps trading fees (source 1) into the ${P.id} farm`, [fc.sweepIx(admin.publicKey, P, amount, 1)], [admin])), revenueSigs: rev.sigs });
  const f = readFarm(Buffer.from((await conn.getAccountInfo(fc.keys(P).farm))!.data))!;
  const s = readStake(Buffer.from((await conn.getAccountInfo(fc.stake(fc.keys(P).farm, user.publicKey)))!.data))!;
  console.log("pending", pendingOf(s, f));
  steps.push(await send(`claim ${Number(pendingOf(s, f)) / 1e6} USDC`, fc.claimIx(user.publicKey, P)));
  steps.push(await send(`unstake ${Number(lp) / 1e8} LP`, fc.stakeIx(user.publicKey, P, lp, true)));
  write("docs/farms-proofs.devnet.json", {
    program: fc.farmId.toBase58(), farm: fc.keys(P).farm.toBase58(), pool: P.pair,
    revenue: { window: "30 days", from: new Date(rev.from * 1000).toISOString(), to: new Date(rev.to * 1000).toISOString(), perpsFeesUsdc: rev.perpsFees, liquidationFeesUsdc: rev.liquidationFees, trades: rev.trades, sourceSigs: rev.sigs },
    note: "Rewards are USDC only, swept in the exact amounts measured from perps open/close fee logs (no token emissions). On devnet the treasury funds the sweep from test USDC because the perps program does not yet route a protocol cut to the farm.",
    steps,
  });
}

// ---- vaults: deposit USDC (zap + stake), sweep measured liquidation fees, harvest (compound), withdraw ----
if (what === "vaults" || what === "all") {
  const rev = await measure();
  const steps: object[] = [];
  const k = fc.keys(P);
  const read = async () => readVault(Buffer.from((await conn.getAccountInfo(k.vault))!.data))!;
  const v0 = await read();
  steps.push({ ...(await send("deposit 50 USDC into the AAPL share vault (swap half, add liquidity, stake)", fc.depositIx(user.publicKey, P, 0, 50_000_000n, 0n))), vault: v0 });
  const amount = BigInt(Math.round(rev.liquidationFees * 1e6));
  steps.push(...(await treasuryUsdc(amount)));
  steps.push({ ...(await send(`sweep ${rev.liquidationFees.toFixed(6).replace(/\.?0+$/, "")} USDC liquidation fees (source 2) into the ${P.id} farm`, [fc.sweepIx(admin.publicKey, P, amount, 2)], [admin])), revenueSigs: rev.sigs });
  const before = await read();
  // harvest is keeper/admin only with a quoted min_lp (see scripts/security-proofs.ts for the keeper key run)
  const vs = readStake(Buffer.from((await conn.getAccountInfo(fc.stake(k.farm, k.vault)))!.data))!;
  const fm = readFarm(Buffer.from((await conn.getAccountInfo(k.farm))!.data))!;
  const minLp = harvestMinLp(pendingOf(vs, fm), before.feeBps, before.idleUsdc, await reserves(P));
  steps.push({ ...(await send("harvest (keeper): claim farm USDC, zap, restake", fc.harvestIx(admin.publicKey, P, new PublicKey(fdep.feeRecipient), minLp), [admin])), minLp: String(minLp) });
  const after = await read();
  const pos = readVaultPos(Buffer.from((await conn.getAccountInfo(fc.vpos(k.vault, user.publicKey)))!.data))!;
  steps.push(await send(`withdraw all ${pos.shares} shares`, fc.withdrawIx(user.publicKey, P, pos.shares, 0n, 0n)));
  const sp = (x: typeof after) => (x.totalShares ? Number(x.totalLp) / Number(x.totalShares) : 0);
  write("docs/vaults-proofs.devnet.json", {
    program: fc.earnId.toBase58(), vault: k.vault.toBase58(), pool: P.pair, feeBps: after.feeBps,
    sharePrice: { beforeHarvest: sp(before), afterHarvest: sp(after), unit: "LP per share" },
    note: "Share price = vault LP (NAV) / shares. Harvest compounds real USDC farm rewards back into LP; perf fee is 0 by default.",
    steps: steps.map((s) => JSON.parse(JSON.stringify(s, (_, x) => (typeof x === "bigint" ? x.toString() : x)))),
  });
}
