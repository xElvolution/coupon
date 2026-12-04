// Dividend Floor v2 on devnet: init, series for every xStock, reserve funding, and the proofs.
// Proofs that need a multiplier change run on a proof-only Token-2022 mint ("TESTx", the deployer is
// its multiplier authority) so the devnet xStock mints that mirror mainnet are never touched.
//   bun scripts/floor-v2-setup.ts
// Writes docs/floor-v2-proofs.devnet.json. Never prints secret key material.
import fs from "fs";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import {
  ExtensionType, createAssociatedTokenAccountIdempotentInstruction, createInitializeMintInstruction, createInitializeScaledUiAmountConfigInstruction,
  createTransferCheckedInstruction, createUpdateMultiplierDataInstruction, getAssociatedTokenAddressSync, getMintLen,
} from "@solana/spl-token";
import { CouponVault, TOKEN_2022, USDC_DECIMALS, toRaw } from "../src/lib/vault/sdk";
import { DEPLOYMENT } from "../src/lib/vault/deployment";
import { FloorClient, onchainMinFeeMicro, decodeCover, FLOOR_ERRORS } from "../src/lib/floor/sdk";
import { keypairSigner, sendPolling } from "../src/lib/predict/send";

if (!DEPLOYMENT) throw new Error("missing deployment");
const conn = new Connection(process.env.DEVNET_RPC || "https://api.devnet.solana.com", "confirmed");
const load = (f: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(f, "utf8"))));
const loadOrNew = (f: string) => {
  if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  return load(f);
};
const admin = load(".keys/deployer.json");
const tester = load(".keys/tester.json");
const keeper = loadOrNew(".keys/floor-keeper.json");
const testMintKp = loadOrNew(".keys/floor-testx-mint.json");
const stranger = loadOrNew(".keys/floor-stranger.json");
const vault = new CouponVault(DEPLOYMENT);
const fl = new FloorClient();
const usdc = vault.usdc;
const PARAMS = { maxAge: 3_600, maxMoveBps: 1_000, grace: 2 * 86_400, cutoff: 6 * 3_600, maxDivBps: 1_000 };
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const out = "docs/floor-v2-proofs.devnet.json";
const prev = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
const proofs: { step: string; sig: string; by: string; ok: boolean; note?: string }[] = [];
const usd = (micro: bigint) => (Number(micro) / 1e6).toFixed(2);

async function send(step: string, ixs: TransactionInstruction[], signer: Keypair, extra: Keypair[] = [], note?: string) {
  const sig = await sendPolling(conn, ixs, signer.publicKey, keypairSigner(signer), extra);
  proofs.push({ step, sig, by: signer.publicKey.toBase58(), ok: true, note });
  log("ok  ", step, sig);
  return sig;
}
/** Lands a transaction that the program must refuse, so the refusal is on chain with a signature. */
async function sendExpectFail(step: string, ixs: TransactionInstruction[], signer: Keypair, code: number) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: signer.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  tx.sign(signer);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  for (let i = 0; i < 40; i++) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") {
      const err = JSON.stringify(st.err);
      const want = `{"InstructionError":[${ixs.length - 1},{"Custom":${code}}]}`;
      if (err !== want) throw new Error(`${step}: expected ${want}, got ${err}`);
      proofs.push({ step, sig, by: signer.publicKey.toBase58(), ok: false, note: `refused on chain: ${code} ${FLOOR_ERRORS[code]}` });
      log("fail", step, sig, "as expected:", FLOOR_ERRORS[code]);
      return sig;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${step}: not confirmed`);
}
const now = () => Math.floor(Date.now() / 1000);
async function chainNow() {
  const slot = await conn.getSlot("confirmed");
  return (await conn.getBlockTime(slot)) ?? now();
}
async function fundSol(to: PublicKey, min: number) {
  const bal = await conn.getBalance(to, "confirmed");
  if (bal >= min * 1e9) return;
  await send(`fund ${to.toBase58().slice(0, 4)} with SOL`, [SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: to, lamports: Math.round(min * 1e9) - bal })], admin);
}
async function bumpTest(mult: number) {
  await send(`TESTx: multiplier to ${mult}`, [createUpdateMultiplierDataInstruction(testMintKp.publicKey, admin.publicKey, mult, BigInt(0), [], TOKEN_2022)], admin, [], "proof-only mint");
}
async function cover(addr: PublicKey) {
  const a = await conn.getAccountInfo(addr, "confirmed");
  return a ? decodeCover(addr, a.data) : null;
}
async function tokenBal(a: PublicKey) {
  const i = await conn.getAccountInfo(a, "confirmed");
  return i ? i.data.readBigUInt64LE(64) : 0n;
}

async function main() {
  await fundSol(keeper.publicKey, 0.05);
  await fundSol(tester.publicKey, 0.08);
  await fundSol(stranger.publicKey, 0.02);

  if (!(await conn.getAccountInfo(fl.config, "confirmed"))) await send("floor: init", [fl.init(admin.publicKey, usdc, keeper.publicKey, PARAMS)], admin);
  else log("floor already initialized", fl.config.toBase58());

  for (const m of DEPLOYMENT!.markets) {
    const x = new PublicKey(m.xMint);
    if (!(await conn.getAccountInfo(fl.series(x), "confirmed"))) await send(`series: add ${m.symbol}`, [fl.addSeries(admin.publicKey, x, m.symbol)], admin);
  }

  // proof-only mint with a ScaledUiAmount multiplier the deployer controls
  const tm = testMintKp.publicKey;
  if (!(await conn.getAccountInfo(tm, "confirmed"))) {
    const len = getMintLen([ExtensionType.ScaledUiAmountConfig]);
    await send("TESTx: create proof-only mint", [
      SystemProgram.createAccount({ fromPubkey: admin.publicKey, newAccountPubkey: tm, lamports: await conn.getMinimumBalanceForRentExemption(len), space: len, programId: TOKEN_2022 }),
      createInitializeScaledUiAmountConfigInstruction(tm, admin.publicKey, 1, TOKEN_2022),
      createInitializeMintInstruction(tm, 8, admin.publicKey, null, TOKEN_2022),
    ], admin, [testMintKp], "proof-only mint, not listed in the app");
  }
  if (!(await conn.getAccountInfo(fl.series(tm), "confirmed"))) await send("series: add TESTx", [fl.addSeries(admin.publicKey, tm, "TESTx")], admin);

  // reserve: 2,000 USDC
  const adminAta = getAssociatedTokenAddressSync(usdc, admin.publicKey, true, TOKEN_2022);
  const testerAta = getAssociatedTokenAddressSync(usdc, tester.publicKey, true, TOKEN_2022);
  if ((await tokenBal(fl.vault)) < toRaw(2_000, USDC_DECIMALS)) {
    const raw = toRaw(2_000, USDC_DECIMALS);
    await send("reserve: mint 2000 USDC to admin", [createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, adminAta, admin.publicKey, usdc, TOKEN_2022), vault.adminMint(admin.publicKey, usdc, adminAta, raw)], admin);
    await send("reserve: fund floor vault 2000 USDC", [createTransferCheckedInstruction(adminAta, usdc, fl.vault, admin.publicKey, raw, USDC_DECIMALS, [], TOKEN_2022)], admin);
  }
  await send("tester: mint 200 USDC for fees", [
    createAssociatedTokenAccountIdempotentInstruction(tester.publicKey, testerAta, tester.publicKey, usdc, TOKEN_2022),
    vault.adminMint(admin.publicKey, usdc, testerAta, toRaw(200, USDC_DECIMALS)),
  ], tester, [admin]);

  // TESTx terms: price $100 (proof only), ex-date in 7 hours, floor cap $1.00, fee 5%
  const t0 = await chainNow();
  const ex = t0 + 7 * 3_600;
  await send("TESTx: admin anchor price $100", [fl.postPrice(admin.publicKey, tm, 100_000_000n)], admin, [], "proof-only price");
  await send("TESTx: set_series ex +7h, max floor $1.00, fee 5%", [fl.setSeries(admin.publicKey, tm, ex, 1_000_000n, 500)], admin);
  const maturity = BigInt(ex + PARAMS.grace + 600);
  const buy = (who: Keypair, floor: bigint, shares: bigint, nonce: bigint, fee = onchainMinFeeMicro(floor, shares, 500)) =>
    fl.buyCover(who.publicKey, usdc, getAssociatedTokenAddressSync(usdc, who.publicKey, true, TOKEN_2022), tm, floor, shares, maturity, fee, nonce);
  const base = BigInt(Date.now()) * 10n;

  // refusals that the security review asked for
  await sendExpectFail("refuse: 1 hour cover between dividends", [fl.buyCover(tester.publicKey, usdc, testerAta, tm, 1_000_000n, 1_000_000_000n, BigInt(t0 + 3_600), 500_000n, base + 90n)], tester, 25);
  await sendExpectFail("refuse: floor above the series cap", [fl.buyCover(tester.publicKey, usdc, testerAta, tm, 1_500_000n, 1_000_000_000n, maturity, 750_000n, base + 91n)], tester, 29);
  await sendExpectFail("refuse: keeper price 30% from anchor", [fl.postPrice(keeper.publicKey, tm, 130_000_000n)], keeper, 23);

  // 1) cover, dividend below floor, settled by a stranger, paid to the owner
  const n1 = base + 1n, c1 = fl.cover(tester.publicKey, n1);
  await send("tester: buy cover TESTx floor $1.00 x 10", [buy(tester, 1_000_000n, 1_000_000_000n, n1)], tester);
  // 2) solvency: a cover larger than the free reserve is refused
  const cfg = await fl.readConfig(conn);
  const free = (await tokenBal(fl.vault)) - (cfg?.outstanding ?? 0n);
  const bigShares = 2n * free * 100n; // max payout = 2 x free reserve at a $1.00 floor; the fee cannot close that gap
  await sendExpectFail(`refuse: cover at 2x the free reserve (free $${usd(free)})`, [buy(tester, 1_000_000n, bigShares, base + 92n)], tester, 20);

  await bumpTest(1.004); // a 0.4% dividend: $0.40 on a $100 share
  await send("keeper: post TESTx price $100", [fl.postPrice(keeper.publicKey, tm, 100_000_000n)], keeper);
  const before = await tokenBal(testerAta);
  await send("stranger: settle tester's cover (permissionless)", [
    createAssociatedTokenAccountIdempotentInstruction(stranger.publicKey, testerAta, tester.publicKey, usdc, TOKEN_2022),
    fl.settle(stranger.publicKey, usdc, testerAta, c1, tm),
  ], stranger);
  const got = (await tokenBal(testerAta)) - before;
  const s1 = await cover(c1);
  log("cover 1 paid", usd(got), "dividend", usd(s1?.actualMicro ?? 0n));
  proofs[proofs.length - 1].note = `owner received $${usd(got)}: floor $1.00 - dividend $${usd(s1?.actualMicro ?? 0n)} = shortfall x 10 shares`;
  await sendExpectFail("refuse: settle the same cover twice", [fl.settle(stranger.publicKey, usdc, testerAta, c1, tm)], stranger, 27);

  // 3) dividend above floor: nothing owed, reserve freed
  const n2 = base + 2n, c2 = fl.cover(tester.publicKey, n2);
  await send("tester: buy cover TESTx floor $0.30 x 10", [buy(tester, 300_000n, 1_000_000_000n, n2)], tester);
  await bumpTest(1.008);
  await send("keeper: post TESTx price $100", [fl.postPrice(keeper.publicKey, tm, 100_000_000n)], keeper);
  await send("keeper: settle cover 2 (dividend above floor)", [fl.settle(keeper.publicKey, usdc, testerAta, c2, tm)], keeper);
  const s2 = await cover(c2);
  proofs[proofs.length - 1].note = `dividend $${usd(s2?.actualMicro ?? 0n)} >= floor $0.30, payout $${usd(s2?.payout ?? 0n)}`;

  // 4) a split is not a dividend: fee refunded
  const n3 = base + 3n, c3 = fl.cover(tester.publicKey, n3);
  await send("tester: buy cover TESTx floor $1.00 x 5", [buy(tester, 1_000_000n, 500_000_000n, n3)], tester);
  await bumpTest(2.016);
  await send("stranger: settle cover 3 after a 2 for 1 split", [fl.settle(stranger.publicKey, usdc, testerAta, c3, tm)], stranger);
  const s3 = await cover(c3);
  proofs[proofs.length - 1].note = `state ${s3?.state} (corporate action), fee $${usd(s3?.fee ?? 0n)} refunded $${usd(s3?.payout ?? 0n)}`;

  // 5) no dividend by the ex-date plus grace: opened now, settled by the keeper after it matures
  const n4 = base + 4n, c4 = fl.cover(tester.publicKey, n4);
  await send("tester: buy cover TESTx floor $0.50 x 10 (no dividend case)", [buy(tester, 500_000n, 1_000_000_000n, n4)], tester);
  await sendExpectFail("refuse: settle the no-dividend cover before the ex-date plus grace", [fl.settle(stranger.publicKey, usdc, testerAta, c4, tm)], stranger, 21);

  const conf = await fl.readConfig(conn);
  const summary = {
    program: fl.programId.toBase58(), config: fl.config.toBase58(), vault: fl.vault.toBase58(), keeper: keeper.publicKey.toBase58(),
    testMint: tm.toBase58(), reserveUsdc: usd(await tokenBal(fl.vault)), outstandingUsdc: usd(conf?.outstanding ?? 0n), openCovers: Number(conf?.openCount ?? 0n),
    pending: { cover: c4.toBase58(), settleableFrom: new Date(Number(maturity) * 1000).toISOString() },
  };
  log(summary);
  fs.mkdirSync("docs", { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), cluster: "devnet", summary, proofs: [...(prev.proofs ?? []), ...proofs] }, null, 2) + "\n");
  log("wrote", out, proofs.length, "steps");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  if (proofs.length) fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), cluster: "devnet", partial: true, proofs: [...(prev.proofs ?? []), ...proofs] }, null, 2) + "\n");
  process.exit(1);
});
