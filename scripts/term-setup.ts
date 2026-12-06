// Devnet setup for coupon_term: config, then one time aware pool per dividend coupon, seeded by the
// deployer at the price its projected dividends imply at an 8% discount rate.
//   ADMIN_KEY=path bun --conditions=react-server scripts/term-setup.ts
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import { createInitializeMint2Instruction, getMintLen, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import fs from "fs";
import { CouponVault, type Deployment } from "../src/lib/vault/sdk";
import vdep from "../src/lib/vault/deployment.devnet.json";
import { getSnapshot } from "../src/lib/cache";
import { couponTerms, fairPrice, YEAR_S } from "../src/lib/term/core";
import { TermClient, type TermDeployment } from "../src/lib/term/sdk";
import { withRetry } from "../src/lib/farm/revenue";

const FILE = "src/lib/term/deployment.devnet.json";
const SEED = 40; // coupons per pool
const APY_BPS = 800n;
const conn = new Connection(process.env.RPC ?? "https://api.devnet.solana.com", "confirmed");
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.ADMIN_KEY ?? ".keys/deployer.json", "utf8"))));
const dep: TermDeployment = JSON.parse(fs.readFileSync(FILE, "utf8"));
const vault = new CouponVault(vdep as unknown as Deployment);
const tc = new TermClient(vault, dep);
const save = () => fs.writeFileSync(FILE, JSON.stringify(dep, null, 2) + "\n");
const send = async (label: string, ixs: TransactionInstruction[], extra: Keypair[] = []) => {
  const sig = await withRetry(() => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [admin, ...extra], { commitment: "confirmed" }));
  console.log(label, sig);
  return sig;
};
const bal = async (mint: PublicKey) => BigInt((await conn.getTokenAccountBalance(vault.ata(mint, admin.publicKey)).catch(() => ({ value: { amount: "0" } }))).value.amount);

if (!(await conn.getAccountInfo(tc.config))) await send("term config", [tc.initConfig(admin.publicKey)]);
const snap = await getSnapshot();
for (const m of vault.dep.markets.filter((x) => !x.testOnly)) {
  if (dep.pools[m.symbol]) continue;
  const k = vault.keys(m);
  const s = snap.markets.find((x) => x.x === m.symbol);
  const mk = await conn.getAccountInfo(k.market);
  if (!s || !mk) continue;
  const maturity = Number(mk.data.readBigInt64LE(128));
  const terms = couponTerms(s, maturity);
  if (!terms) { console.log(m.symbol, "no dividends projected before maturity, skipped"); continue; }
  const now = Date.now() / 1000;
  const price = fairPrice(terms.face, 0.08, (terms.payoutTs - now) / YEAR_S);
  const usdc = BigInt(Math.round(price * SEED * 1e6));
  const d = BigInt(SEED) * 100_000_000n;
  console.log(m.symbol, { face: terms.face, payouts: terms.payouts.map((p) => [new Date(p.at).toISOString().slice(0, 10), p.usd.toFixed(4), p.kind]), price, usdc: Number(usdc) / 1e6 });
  if ((await bal(k.d)) < d) {
    if ((await bal(k.x)) < d) await send(`faucet ${m.symbol}`, vault.faucet(admin.publicKey, k.x));
    await send(`split ${SEED} ${m.symbol}`, vault.split(admin.publicKey, m, d));
  }
  if ((await bal(vault.usdc)) < usdc) await send("faucet USDC", vault.faucet(admin.publicKey, vault.usdc));
  const lp = Keypair.generate();
  const pool = tc.pool(k.d);
  const space = getMintLen([]);
  await send(`lp mint ${m.symbol}`, [
    SystemProgram.createAccount({ fromPubkey: admin.publicKey, newAccountPubkey: lp.publicKey, space, lamports: await conn.getMinimumBalanceForRentExemption(space), programId: TOKEN_2022_PROGRAM_ID }),
    createInitializeMint2Instruction(lp.publicKey, 8, pool, null, TOKEN_2022_PROGRAM_ID),
    ...tc.poolAtas(admin.publicKey, m),
  ], [lp]);
  dep.pools[m.symbol] = { lp: lp.publicKey.toBase58() };
  save();
  const sig = await send(`init term pool ${m.symbol}`, tc.initPool(admin.publicKey, m, {
    d, usdc, face: BigInt(Math.round(terms.face * 1e6)), payoutTs: terms.payoutTs, nextTs: terms.nextTs, rootE6: 20_000_000n, apyBps: APY_BPS,
  }));
  dep.pools[m.symbol].initSig = sig;
  save();
}
console.log(JSON.stringify(dep, null, 2));
