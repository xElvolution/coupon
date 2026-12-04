// End to end check of coupon_lend and coupon_desk against the real coupon_vault and coupon_market.
//   PRO_CLUSTER=localnet bun scripts/pro-e2e.ts          (local validator, scripts/pro-local.sh)
//   PRO_CLUSTER=devnet PRO_MARKET=MSFTx bun scripts/pro-e2e.ts
// Every step asserts the onchain result. On devnet the dividend step replays the real mainnet
// multiplier bump of the chosen xStock (what the multiplier keeper does), so the income that repays
// the loan is that xStock's actual dividend. Writes docs/loans-proofs.<cluster>.json and
// docs/orders-proofs.<cluster>.json. Keys are never printed.
import fs from "fs";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { createInitializeAccount3Instruction, getAccountLenForMint, getMint, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { CouponVault, readScaledMultiplier, type Deployment } from "../src/lib/vault/sdk";
import { LendClient, DeskClient, OrderKind, OrderSide, OrderStatus, loanDebt, parseLoan, parseLendMarket, parseLendOracle, parseOrder, toMicroPx, type ProDeployment } from "../src/lib/pro/sdk";
import { expectFail, loadAlts, loadKey, log, Proofs, sendV0, sleep } from "./pro/lib";

const cluster = process.env.PRO_CLUSTER || "devnet";
const devnet = cluster === "devnet";
const rpc = process.env.RPC || (devnet ? "https://api.devnet.solana.com" : "http://127.0.0.1:8899");
const conn = new Connection(rpc, "confirmed");
const vdep: Deployment = JSON.parse(fs.readFileSync(devnet ? "src/lib/vault/deployment.devnet.json" : ".deploy/localnet-pro-vault.json", "utf8"));
const pdep: ProDeployment & { alts: Record<string, string>; risk?: { ltvBps: number; liqBps: number } } = JSON.parse(fs.readFileSync(`src/lib/pro/deployment.${cluster}.json`, "utf8"));
const SYM = process.env.PRO_MARKET || (devnet ? "MSFTx" : "SPYx");
const ONLY = process.env.PRO_ONLY || "all"; // loans | orders | all
const m = vdep.markets.find((x) => x.symbol === SYM && !x.testOnly)!;
const v = new CouponVault(vdep);
const lend = new LendClient(v, pdep.lend);
const desk = new DeskClient(v, pdep.desk);
const admin = loadKey(".keys/deployer.json", "COUPON_ADMIN_KEY");
const keeper = loadKey(".keys/pro-keeper.json", "PRO_KEEPER_KEY");
const wallet = (f: string) => (fs.existsSync(f) ? loadKey(f) : (() => { const kp = Keypair.generate(); fs.writeFileSync(f, JSON.stringify(Array.from(kp.secretKey))); return kp; })());
const tag = devnet ? "" : "-local";
const borrower = wallet(`.keys/pro-borrower${tag}.json`);
const trader = wallet(`.keys/pro-trader${tag}.json`);
const liquidator = wallet(`.keys/pro-liquidator${tag}.json`);
const alts = await loadAlts(conn, [pdep.alts[SYM]]);
const k = v.keys(m);
const U = (n: number) => BigInt(Math.round(n * 1e6));
const X = (n: number) => BigInt(Math.round(n * 1e8));
const usd = (raw: bigint) => `$${(Number(raw) / 1e6).toFixed(2)}`;
const units = (raw: bigint) => (Number(raw) / 1e8).toFixed(4);
const assert = (c: unknown, msg: string) => { if (!c) throw new Error(`assertion failed: ${msg}`); };
const loans = new Proofs();
const orders = new Proofs();
const head = (kind: string) => ({
  cluster, at: new Date().toISOString(), market: SYM,
  programs: { lend: pdep.lend, desk: pdep.desk, vault: vdep.programs.vault, market: vdep.programs.market },
  keeper: keeper.publicKey.toBase58(), wallets: { borrower: borrower.publicKey.toBase58(), trader: trader.publicKey.toBase58(), liquidator: liquidator.publicKey.toBase58() },
  note: kind === "loans"
    ? "Every signature is a transaction against the deployed coupon_lend, coupon_vault and coupon_market programs. Rows without a signature are rejected transactions the check expected (simulated, never landed). Harvest and income sales were sent by the keeper key."
    : "Every signature is a transaction against the deployed coupon_desk and coupon_market programs. Fills were sent by the keeper key. Rows without a signature are rejected transactions the check expected.",
});
const dir = devnet ? "docs" : ".deploy";
// proof files are rewritten after every row so a run that stops midway still leaves its signatures
const status = { loans: "running", orders: "running" };
const flush = (kind: "loans" | "orders", rows: unknown[]) =>
  fs.writeFileSync(`${dir}/${kind}-proofs.${cluster}.json`, JSON.stringify({ ...head(kind), status: status[kind], flows: rows }, null, 2) + "\n");
loans.onAdd = (rows) => flush("loans", rows);
orders.onAdd = (rows) => flush("orders", rows);
const role = (kp: Keypair) => (kp === keeper ? "keeper" : kp === admin ? "admin" : kp === borrower ? "borrower wallet" : kp === trader ? "trader wallet" : "liquidator wallet");
async function tx(p: Proofs, step: string, ixs: Parameters<typeof sendV0>[1], signer: Keypair, detail?: string) {
  const sig = await sendV0(conn, ixs, signer, [], alts);
  p.add(step, role(signer), sig, detail);
  return sig;
}
async function fail(p: Proofs, step: string, code: number, ixs: Parameters<typeof sendV0>[1], signer: Keypair) {
  const r = await expectFail(code, () => sendV0(conn, ixs, signer, [], alts));
  p.add(step, role(signer), undefined, r);
}
const bal = async (a: PublicKey) => { const i = await conn.getAccountInfo(a); return i && i.data.length >= 72 ? i.data.readBigUInt64LE(64) : 0n; };
const lmKey = lend.market(k.d);
const loanKey = lend.loan(lmKey, borrower.publicKey);
const loanNow = async () => parseLoan(loanKey, (await conn.getAccountInfo(loanKey))!.data);
const debtNow = async () => { const c = (await lend.readConfig(conn))!; return loanDebt(await loanNow(), c.config.index); };
/** the market's oracle bounds as the program applies them: Pyth stock price, coupon cap, depth cap */
const bounds = async () => {
  const o = parseLendOracle(lend.oracle(lmKey), (await conn.getAccountInfo(lend.oracle(lmKey)))!.data)!;
  const py = (await conn.getAccountInfo(lend.pyth(m)))!.data;
  const x = Number(py.readBigInt64LE(73)) * 10 ** py.readInt32LE(89);
  const lm = parseLendMarket(lmKey, (await conn.getAccountInfo(lmKey))!.data);
  const coll = Number(lm.collateral) / 1e8;
  const depth = coll > 0 ? (Number(await bal(v.ata(v.usdc, k.pool))) / 1e6) * (o.depthBps / 10_000) / coll : Infinity;
  return { o, x, cap: (x * o.capBps) / 10_000, depth };
};
/** a token account with the right mint and the pool as owner that is not the pool's reserve: what the old spot price trusted */
async function fakeReserve(mint: PublicKey, owner: PublicKey) {
  const kp = Keypair.generate();
  const len = getAccountLenForMint(await getMint(conn, mint, "confirmed", TOKEN_2022_PROGRAM_ID));
  await sendV0(conn, [
    SystemProgram.createAccount({ fromPubkey: trader.publicKey, newAccountPubkey: kp.publicKey, lamports: await conn.getMinimumBalanceForRentExemption(len), space: len, programId: TOKEN_2022_PROGRAM_ID }),
    createInitializeAccount3Instruction(kp.publicKey, mint, owner, TOKEN_2022_PROGRAM_ID),
  ], trader, [kp]);
  return kp.publicKey;
}
const swapKey = (ix: ReturnType<typeof lend.poke>, from: PublicKey, to: PublicKey) => { ix.keys = ix.keys.map((a) => (a.pubkey.equals(from) ? { ...a, pubkey: to } : a)); return ix; };
const spot = async (side: "d" | "p") => { const t = v.side(m, side); const rt = await bal(v.ata(t.mint, t.pool)); const ru = await bal(v.ata(v.usdc, t.pool)); return Number(ru) / 1e6 / (Number(rt) / 1e8); };

// ---------- wallets ----------
for (const w of [borrower, trader, liquidator, keeper]) {
  if ((await conn.getBalance(w.publicKey)) < 0.05e9) {
    if (devnet) await sendV0(conn, [SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: w.publicKey, lamports: 0.1e9 })], admin);
    else await conn.confirmTransaction(await conn.requestAirdrop(w.publicKey, 10e9));
  }
}
const mintTo = (to: PublicKey, mint: PublicKey, raw: bigint) => [v.ensureAta(admin.publicKey, mint, to), v.adminMint(admin.publicKey, mint, v.ata(mint, to), raw)];

if (ONLY !== "orders") {
  await sendV0(conn, [...mintTo(borrower.publicKey, k.x, X(400)), ...mintTo(borrower.publicKey, v.usdc, U(2_000))], admin);
  await sendV0(conn, [...mintTo(liquidator.publicKey, v.usdc, U(5_000))], admin);
  log("loan wallets funded with test xStock and test USDC (coupon_faucet admin)");
  const lm0 = parseLendMarket(lmKey, (await conn.getAccountInfo(lmKey))!.data);
  await tx(loans, `split 400 ${SYM} into shares and coupons`, v.split(borrower.publicKey, m, X(400)), borrower);
  const dHeld = await bal(v.ata(k.d, borrower.publicKey));
  if (!(await conn.getAccountInfo(loanKey))) await tx(loans, "open loan (loan account and escrow token accounts)", lend.openLoan(borrower.publicKey, m), borrower);
  const COL = dHeld / 2n;
  await tx(loans, `lock ${units(COL)} ${SYM} coupons as collateral`, [lend.addCollateral(borrower.publicKey, m, COL)], borrower);
  let l = await loanNow();
  assert(l.collateral >= COL, "collateral recorded");
  assert((await bal(lend.loanKeys(m, borrower.publicKey).escD)) >= COL, "coupons sit in the loan escrow");
  // ---- security regressions: reserves must be the pool's own accounts, prices come from Pyth ----
  const fakeU = await fakeReserve(v.usdc, k.pool);
  await sendV0(conn, [v.adminMint(admin.publicKey, v.usdc, fakeU, U(1_000_000))], admin);
  const lk = lend.loanKeys(m, borrower.publicKey);
  await fail(loans, "poke with a fake coupon pool USDC reserve ($1M in an account the pool does not hold) is rejected", 1, [swapKey(lend.poke(trader.publicKey, m), lk.dUsdc, fakeU)], trader);
  await fail(loans, "borrow priced from a fake reserve is rejected", 1, [swapKey(lend.borrow(borrower.publicKey, m, U(1))[1], lk.dUsdc, fakeU)], borrower);
  const other = vdep.markets.find((x) => x.symbol !== SYM && pdep.lendMarkets.includes(x.symbol) && lend.pyth(x).toBase58() !== lend.pyth(m).toBase58())!;
  await fail(loans, `borrow with ${other.symbol}'s Pyth account instead of ${SYM}'s is rejected`, 1, [swapKey(lend.borrow(borrower.publicKey, m, U(1))[1], lend.pyth(m), lend.pyth(other))], borrower);
  const b0 = await bounds();
  loans.add("oracle bounds", "check", undefined, `${SYM} Pyth $${b0.x.toFixed(2)}, coupon cap ${b0.o.capBps / 100}% = $${b0.cap.toFixed(4)}, pool depth cap ${b0.o.depthBps / 100}% of the coupon pool's USDC`);
  const pxD = Math.min(await spot("d"), Number(lm0.riskD) / 1e6, b0.cap, b0.depth);
  const limit = (Number(l.collateral) / 1e8) * pxD * (lm0.ltvBps / 10_000);
  await fail(loans, `borrow above the ${lm0.ltvBps / 100}% limit ($${(limit * 1.08).toFixed(2)}) is rejected`, 42, lend.borrow(borrower.publicKey, m, U(limit * 1.08)), borrower);
  const BORROW = U(limit * 0.9);
  const uBefore = await bal(v.ata(v.usdc, borrower.publicKey));
  await tx(loans, `borrow ${usd(BORROW)} USDC at 90% of the limit`, lend.borrow(borrower.publicKey, m, BORROW), borrower, `coupon price used $${pxD.toFixed(4)}`);
  assert((await bal(v.ata(v.usdc, borrower.publicKey))) - uBefore === BORROW, "USDC arrived");
  await fail(loans, "withdrawing most collateral while in debt is rejected", 42, lend.withdrawCollateral(borrower.publicKey, m, (COL * 8n) / 10n), borrower);
  // the Pyth cap binds: with the cap set under the pool price, a small extra borrow that fit is refused
  const tight = Math.max(1, Math.floor((pxD * 0.5) / b0.x * 10_000));
  const orc = { feed: b0.o.feed, maxAge: b0.o.maxAge, maxConfBps: b0.o.maxConfBps, depthBps: b0.o.depthBps };
  await tx(loans, `admin sets the coupon cap to ${tight / 100}% of the Pyth price ($${((b0.x * tight) / 10_000).toFixed(4)}, under the pool)`, [lend.setOracle(admin.publicKey, m, { ...orc, capBps: tight })], admin);
  await fail(loans, "borrowing $1 more is refused: the Pyth cap halves the coupon value", 42, lend.borrow(borrower.publicKey, m, U(1)), borrower);
  await tx(loans, `admin restores the coupon cap to ${b0.o.capBps / 100}%`, [lend.setOracle(admin.publicKey, m, { ...orc, capBps: b0.o.capBps })], admin);
  await tx(loans, "poke with the real reserves and Pyth moves the risk price inside the bounds", [lend.poke(trader.publicKey, m)], trader);

  // dividend: the xStock multiplier rises, the locked coupons earn it. PRO_RESUME=<earlier proof
  // file> resumes a run whose dividend step already landed (each mainnet bump replays only once):
  // the earlier rows are kept in the proof file and the dividend step is not repeated.
  const resume = process.env.PRO_RESUME ? JSON.parse(fs.readFileSync(process.env.PRO_RESUME, "utf8")) : null;
  if (resume) {
    const earlier = (resume.flows as { step: string; sig?: string; by: string; detail?: string }[]).map((r) => ({ ...r, step: `earlier run ${resume.at}: ${r.step}` }));
    loans.rows.unshift(...earlier);
    loans.add("resumed", "check", undefined, `the ${SYM} dividend replay, harvest and income sales above landed in the earlier run; this run continues from the loan`);
  }
  const cur = readScaledMultiplier((await conn.getAccountInfo(k.x))!.data as Buffer)!;
  let debtAfter = await debtNow();
  if (!resume) {
  let next = cur * 1.0025;
  let bumpNote = "local test bump of 0.25%";
  if (devnet) {
    const main = new Connection(process.env.SOLANA_RPC || "https://solana-rpc.publicnode.com", "confirmed");
    const mm = readScaledMultiplier((await main.getAccountInfo(new PublicKey(m.mainnetMint)))!.data as Buffer)!;
    if (!(mm > cur * (1 + 1e-12))) throw new Error(`${SYM} has no pending mainnet multiplier bump to replay (devnet ${cur}, mainnet ${mm}); pick another market`);
    next = mm;
    bumpNote = `replays the mainnet ${SYM} multiplier ${cur} -> ${mm} (its real dividend)`;
  }
  await tx(loans, `dividend booked: ${SYM} multiplier bump`, [v.bump(admin.publicKey, m, next)], admin, bumpNote);
  const debtBefore = await debtNow();
  await tx(loans, "keeper harvest: claim the escrow's coupon income and split it", [lend.harvest(keeper.publicKey, m, borrower.publicKey)], keeper);
  l = await loanNow();
  assert(l.harvestedX > 0n, "income claimed");
  await tx(loans, "keeper sell_income (shares) through the share pool, USDC repays the loan", [lend.sellIncome(keeper.publicKey, m, borrower.publicKey, "p")], keeper);
  await tx(loans, "keeper sell_income (coupons) through the coupon pool, USDC repays the loan", [lend.sellIncome(keeper.publicKey, m, borrower.publicKey, "d")], keeper);
  l = await loanNow();
  debtAfter = await debtNow();
  assert(l.repaidIncome > 0n && debtAfter < debtBefore, "dividends reduced the debt");
  loans.add("result: dividends repaid", "check", undefined, `claimed ${units(l.harvestedX)} ${SYM}, repaid ${usd(l.repaidIncome)}, debt ${usd(debtBefore)} -> ${usd(debtAfter)}`);
  }
  if (debtAfter < U(5)) {
    // the dividend paid the whole loan off: borrow again so repay and liquidation have a debt to work on
    const b1 = await bounds();
    const lm1 = parseLendMarket(lmKey, (await conn.getAccountInfo(lmKey))!.data);
    const px1 = Math.min(await spot("d"), Number(lm1.riskD) / 1e6, b1.cap, b1.depth);
    const again = U((Number(l.collateral) / 1e8) * px1 * (lm1.ltvBps / 10_000) * 0.8 - Number(debtAfter) / 1e6);
    await tx(loans, `borrow ${usd(again)} again (the dividend repaid the first loan in full)`, lend.borrow(borrower.publicKey, m, again), borrower, `coupon price used $${px1.toFixed(4)}`);
    debtAfter = await debtNow();
  }

  await tx(loans, `repay ${usd(debtAfter / 3n)} by hand`, [lend.repay(borrower.publicKey, loanKey, debtAfter / 3n)], borrower);
  await tx(loans, "withdraw a little collateral within the limit", lend.withdrawCollateral(borrower.publicKey, m, COL / 20n), borrower);
  await fail(loans, "liquidating a healthy loan is rejected", 43, lend.liquidate(liquidator.publicKey, m, borrower.publicKey, U(10)), liquidator);

  // liquidation: the risk settings drop below this loan's LTV, then are restored
  const rate: [number, number, number, number] = [200, 1000, 10000, 8000];
  const lmNow = parseLendMarket(lmKey, (await conn.getAccountInfo(lmKey))!.data);
  const ltvNow = Number(await debtNow()) / 1e6 / ((Number((await loanNow()).collateral) / 1e8) * (Number(lmNow.riskD) / 1e6));
  const liqT = Math.floor(ltvNow * 10_000 * 0.8), ltvT = Math.floor(liqT * 0.6);
  await tx(loans, `admin lowers the liquidation threshold to ${(liqT / 100).toFixed(2)}% (loan is at ${(ltvNow * 100).toFixed(2)}%)`, [lend.setParams(admin.publicKey, rate, false, { m, ltv: ltvT, liq: liqT, bonus: 500 })], admin);
  const dLiq0 = await bal(v.ata(k.d, liquidator.publicKey));
  const dBeforeLiq = await debtNow();
  await tx(loans, "liquidator repays half the debt and receives coupons plus the 5% bonus", lend.liquidate(liquidator.publicKey, m, borrower.publicKey, dBeforeLiq), liquidator);
  const seized = (await bal(v.ata(k.d, liquidator.publicKey))) - dLiq0;
  const dAfterLiq = await debtNow();
  assert(seized > 0n && dAfterLiq < dBeforeLiq, "liquidation moved coupons and debt");
  loans.add("result: liquidation", "check", undefined, `debt ${usd(dBeforeLiq)} -> ${usd(dAfterLiq)}, liquidator received ${units(seized)} coupons`);
  await tx(loans, `admin restores ltv ${(pdep.risk?.ltvBps ?? 5000) / 100}% and liquidation ${(pdep.risk?.liqBps ?? 6500) / 100}%`, [lend.setParams(admin.publicKey, rate, false, { m, ltv: pdep.risk?.ltvBps ?? 5000, liq: pdep.risk?.liqBps ?? 6500, bonus: 500 })], admin);
  await tx(loans, "repay the rest (u64 max repays everything)", [lend.repay(borrower.publicKey, loanKey, 2n ** 64n - 1n)], borrower);
  assert((await debtNow()) === 0n, "debt cleared");
  await tx(loans, "close the loan: collateral and leftovers back, escrow accounts closed", lend.closeLoan(borrower.publicKey, m), borrower);
  assert(!(await conn.getAccountInfo(loanKey)), "loan account closed");
  await tx(loans, "lender deposit 500 USDC", [lend.deposit(liquidator.publicKey, U(500))], liquidator);
  const lender = (await lend.readLender(conn, liquidator.publicKey))!;
  await tx(loans, "lender withdraws its shares at NAV", lend.withdraw(liquidator.publicKey, lender.shares), liquidator);
  status.loans = "all checks passed";
  flush("loans", loans.rows);
}

if (ONLY !== "loans") {
  await sendV0(conn, [...mintTo(trader.publicKey, k.x, X(600)), ...mintTo(trader.publicKey, v.usdc, U(20_000))], admin);
  const ts = async () => (await conn.getBlockTime(await conn.getSlot()))!;
  let id = BigInt(Date.now());
  const orderOf = async (oid: bigint) => parseOrder(desk.order(trader.publicKey, oid), (await conn.getAccountInfo(desk.order(trader.publicKey, oid)))!.data);
  await tx(orders, `trader splits 600 ${SYM}`, v.split(trader.publicKey, m, X(600)), trader);
  await tx(orders, "poke the lend market: its Pyth bounded risk price is the reference keeper slices are held to", [lend.poke(trader.publicKey, m)], trader);

  // limit buy on the share pool, 3% under the price: no fill until the price crosses
  const pPx = await spot("p");
  const lim = id++;
  await tx(orders, `limit buy shares with $400 at $${(pPx * 0.97).toFixed(2)} (3% under the pool)`, desk.place(trader.publicKey, m, "p", { id: lim, kind: OrderKind.Limit, side: OrderSide.Buy, totalIn: U(400), limitPx: toMicroPx(pPx * 0.97), slices: 1, interval: 0, startAt: 0, expires: 0 }), trader);
  await fail(orders, "keeper fill before the price crosses is rejected by the limit", 11, [desk.fill(keeper.publicKey, m, await orderOf(lim), U(400), 0n)], keeper);
  // a sale of about 2.5% of the pool's shares moves a constant product price about 5%, enough to cross
  const pPool = await bal(v.ata(k.p, v.side(m, "p").pool));
  const pBal = await bal(v.ata(k.p, trader.publicKey));
  const dump = pPool / 40n < pBal ? pPool / 40n : pBal;
  const uSell0 = await bal(v.ata(v.usdc, trader.publicKey));
  await tx(orders, "market sell pushes the share price under the limit", v.swapSell(trader.publicKey, m, dump, 0n, "p"), trader);
  const proceeds = (await bal(v.ata(v.usdc, trader.publicKey))) - uSell0;
  orders.add("pool share price", "check", undefined, `$${pPx.toFixed(2)} -> $${(await spot("p")).toFixed(2)}`);
  await tx(orders, "keeper fills the limit buy", [desk.fill(keeper.publicKey, m, await orderOf(lim), U(400), 0n)], keeper);
  let o = await orderOf(lim);
  assert(o.status === OrderStatus.Done && o.outTotal > 0n, "limit filled");
  const paid = 400 / (Number(o.outTotal) / 1e8);
  assert(paid <= pPx * 0.97 + 1e-6, "filled at or under the limit");
  orders.add("result: limit", "check", undefined, `paid $400 for ${units(o.outTotal)} shares, $${paid.toFixed(2)} each, limit $${(pPx * 0.97).toFixed(2)}`);
  await tx(orders, "market buy brings the share price back", v.swapBuy(trader.publicKey, m, proceeds, 0n, "p"), trader);

  // limit sell on the coupon pool above the price, then cancelled
  const dPx = await spot("d");
  const ls = id++;
  await tx(orders, `limit sell 20 coupons at $${(dPx * 1.2).toFixed(4)} (20% over the pool)`, desk.place(trader.publicKey, m, "d", { id: ls, kind: OrderKind.Limit, side: OrderSide.Sell, totalIn: X(20), limitPx: toMicroPx(dPx * 1.2), slices: 1, interval: 0, startAt: 0, expires: 0 }), trader);
  await fail(orders, "fill under the sell limit is rejected", 11, [desk.fill(keeper.publicKey, m, await orderOf(ls), X(20), 0n)], keeper);
  const d0 = await bal(v.ata(k.d, trader.publicKey));
  await tx(orders, "cancel the limit sell: coupons return", desk.cancel(trader.publicKey, m, await orderOf(ls)), trader);
  assert((await bal(v.ata(k.d, trader.publicKey))) - d0 === X(20), "coupons back");

  // earlier runs bought the thin devnet coupon pool up; like an arbitrageur would, sell it back to
  // the risk price first so the reference and the pool agree before the TWAP starts
  for (let i = 0; i < 12; i++) {
    const ref = Number(parseLendMarket(lmKey, (await conn.getAccountInfo(lmKey))!.data).riskD) / 1e6;
    if ((await spot("d")) <= ref * 1.005) break;
    const chunk = (await bal(v.ata(k.d, v.side(m, "d").pool))) / 100n;
    await tx(orders, `arbitrage: sell ${units(chunk)} coupons toward the $${ref.toFixed(4)} risk price`, v.swapSell(trader.publicKey, m, chunk, 0n, "d"), trader);
    await tx(orders, "poke", [lend.poke(trader.publicKey, m)], trader);
  }
  // TWAP: buy coupons with $300 in 3 slices, one a minute
  const tw = id++;
  await tx(orders, "TWAP buy coupons with $9 in 3 slices, 60 s apart (slices small against the thin devnet coupon pool: the 3% on-chain bound includes price impact)", desk.place(trader.publicKey, m, "d", { id: tw, kind: OrderKind.Twap, side: OrderSide.Buy, totalIn: U(9), limitPx: 0n, slices: 3, interval: 60, startAt: 0, expires: 0 }), trader);
  await fail(orders, "a wallet that is not the keeper cannot fill an unguarded TWAP", 48, [desk.fill(trader.publicKey, m, await orderOf(tw), 0n, 1n, lend.pid)], trader);
  // sandwich: push the coupon price up about 8%, then the keeper passes min_out 1; the program's own
  // floor (3% from the Pyth bounded risk price) refuses the fill
  const dUsdc0 = await bal(v.ata(v.usdc, v.side(m, "d").pool));
  const pump = dUsdc0 / 25n;
  const dT0 = await bal(v.ata(k.d, trader.publicKey));
  const d0px = await spot("d");
  await tx(orders, `front run: market buy of ${usd(pump)} of coupons`, v.swapBuy(trader.publicKey, m, pump, 0n, "d"), trader);
  orders.add("pool coupon price", "check", undefined, `$${d0px.toFixed(4)} -> $${(await spot("d")).toFixed(4)}`);
  await fail(orders, "keeper slice with min_out 1 into the pumped pool is refused by the on-chain floor", 11, [lend.poke(keeper.publicKey, m), desk.fill(keeper.publicKey, m, await orderOf(tw), 0n, 1n, lend.pid)], keeper);
  await tx(orders, "back run: the coupons are sold back", v.swapSell(trader.publicKey, m, (await bal(v.ata(k.d, trader.publicKey))) - dT0, 0n, "d"), trader);
  await tx(orders, "keeper fills TWAP slice 1", [lend.poke(keeper.publicKey, m), desk.fill(keeper.publicKey, m, await orderOf(tw), 0n, 1n, lend.pid)], keeper);
  await fail(orders, "slice 2 before its time is rejected", 40, [desk.fill(keeper.publicKey, m, await orderOf(tw), 0n, 1n, lend.pid)], keeper);
  for (const n of [2, 3]) {
    const due = (await orderOf(tw)).nextAt;
    while ((await ts()) < due + 1) await sleep(4000);
    await tx(orders, `keeper fills TWAP slice ${n}`, [lend.poke(keeper.publicKey, m), desk.fill(keeper.publicKey, m, await orderOf(tw), 0n, 1n, lend.pid)], keeper);
  }
  o = await orderOf(tw);
  assert(o.status === OrderStatus.Done && o.filled === 3 && o.remaining === 0n, "TWAP done");
  orders.add("result: TWAP", "check", undefined, `3 slices of $3 bought ${units(o.outTotal)} coupons`);

  // recurring buy: weekly shares, 4 weeks escrowed
  const rc = id++;
  await tx(orders, "recurring buy: $50 of shares every week for 4 weeks ($200 escrowed)", desk.place(trader.publicKey, m, "p", { id: rc, kind: OrderKind.Recurring, side: OrderSide.Buy, totalIn: U(200), limitPx: 0n, slices: 4, interval: 7 * 86400, startAt: 0, expires: 0 }), trader);
  await tx(orders, "keeper runs week 1", [lend.poke(keeper.publicKey, m), desk.fill(keeper.publicKey, m, await orderOf(rc), 0n, 1n, lend.pid)], keeper);
  o = await orderOf(rc);
  assert(o.filled === 1 && o.remaining === U(150), "one buy, three left");
  await fail(orders, "week 2 cannot run early", 40, [desk.fill(keeper.publicKey, m, o, 0n, 1n, lend.pid)], keeper);
  const u0 = await bal(v.ata(v.usdc, trader.publicKey));
  await tx(orders, "cancel the plan: the unspent $150 returns", desk.cancel(trader.publicKey, m, o), trader);
  assert((await bal(v.ata(v.usdc, trader.publicKey))) - u0 === U(150), "budget back");
  for (const oid of [lim, ls, tw, rc]) await tx(orders, `close finished order ${oid}`, [desk.close(trader.publicKey, oid)], trader);
  status.orders = "all checks passed";
  flush("orders", orders.rows);
}

log("all checks passed");
