// Coupon perps keeper.
//   bun scripts/perps-keeper.ts setup     init config, list every market in src/lib/perps/markets.ts, seed the LP pool
//   bun scripts/perps-keeper.ts feed      local validator only: write xStock prices (Jupiter) to the local Pyth stand-in
//   bun scripts/perps-keeper.ts watch     liquidate, fill triggered limit / take profit / stop loss orders, accrue funding,
//                                         book dividends when Backed raises an xStock multiplier on mainnet
//   bun scripts/perps-keeper.ts all       feed + watch in one process (local)
//   PERPS_CLUSTER=devnet bun scripts/perps-keeper.ts setup         devnet: init config, list every market whose Pyth
//                                         account on devnet is fresh, seed the LP pool with Coupon test USDC
//   PERPS_CLUSTER=devnet bun scripts/perps-keeper.ts list <SYMBOL> devnet: list one more market (fresh Pyth account required)
// Cluster: PERPS_CLUSTER=local|devnet (default local). Keys in .keys/ or env (never printed).
// Devnet prices are the real Pyth Solana receiver accounts (sponsored push feeds, shard 0). Nothing is written to them.
import fs from "fs";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { createInitializeMint2Instruction, getMintLen, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, createMintToInstruction } from "@solana/spl-token";
import { PerpsClient, TOKEN_2022, PYTH_RECEIVER, decodePrice, pnl, funding, accrued, type Params, type MarketState, type PositionState, type OrderState } from "../src/lib/perps/sdk";
import { PERP_SPECS } from "../src/lib/perps/markets";
import { readMultiplier, pythPushAccount } from "../src/lib/predict/oracle";
import { CouponVault } from "../src/lib/vault/sdk";
import { DEPLOYMENT } from "../src/lib/vault/deployment";
import { keypairSigner, sendPolling } from "../src/lib/predict/send";
import type { PerpsRegistry } from "../src/lib/perps/config";
import { liquidationAllowed } from "../src/lib/hours";

const CLUSTER = (process.env.PERPS_CLUSTER || "local") as "local" | "devnet";
const REG_PATH = `src/lib/perps/registry.${CLUSTER}.json`;
const RPC = process.env.PERPS_RPC || (CLUSTER === "local" ? "http://127.0.0.1:8899" : "https://api.devnet.solana.com");
const PROGRAM_ID = new PublicKey("FBwcLHjTVrhZZkyntCqDAEqe4mq6RrRBhYY3xuWbaLNg");
const conn = new Connection(RPC, "confirmed");
const client = new PerpsClient(PROGRAM_ID);

function key(name: string, env: string): Keypair {
  const p = `.keys/${name}.json`;
  if (process.env[env]) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(process.env[env]!)));
  if (!fs.existsSync(p)) {
    const k = Keypair.generate();
    fs.writeFileSync(p, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 });
    console.log(`created ${p} (${k.publicKey.toBase58()})`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}
const admin = key("perps-admin", "COUPON_PERPS_ADMIN_KEY");
const keeper = key("perps-keeper", "COUPON_PERPS_KEEPER_KEY");

const send = (ixs: TransactionInstruction[], payer = keeper, extra: Keypair[] = []) =>
  sendPolling(conn, ixs, payer.publicKey, keypairSigner(payer), extra);
const loadReg = (): PerpsRegistry => JSON.parse(fs.readFileSync(REG_PATH, "utf8"));
const saveReg = (r: PerpsRegistry) => fs.writeFileSync(REG_PATH, JSON.stringify(r, null, 2) + "\n");
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

/** "1.0017011968010740" -> 1e12 fixed point, exact */
function fixed12(s: string): bigint {
  const [i, f = ""] = s.split(".");
  return BigInt(i) * 1_000_000_000_000n + BigInt((f + "000000000000").slice(0, 12));
}
async function multiplier12(mint: string): Promise<bigint> {
  const m = await readMultiplier(mint);
  return fixed12(m.effective.toString().includes("e") ? m.effective.toFixed(12) : m.effective.toString());
}

// local Pyth stand-in (program/local-price-feed), loaded at the receiver address on the local validator only
const localPriceAccount = (feedHex: string) => PublicKey.findProgramAddressSync([Buffer.from("price"), Buffer.from(feedHex, "hex")], PYTH_RECEIVER)[0];
function localPriceIx(feedHex: string, price: number, confBps: number, ts: number) {
  const d = Buffer.alloc(60);
  Buffer.from(feedHex, "hex").copy(d, 0);
  const p = BigInt(Math.round(price * 1e8));
  d.writeBigInt64LE(p, 32);
  d.writeBigUInt64LE((p * BigInt(confBps)) / 10_000n, 40);
  d.writeInt32LE(-8, 48);
  d.writeBigInt64LE(BigInt(ts), 52);
  return new TransactionInstruction({ programId: PYTH_RECEIVER, keys: [{ pubkey: keeper.publicKey, isSigner: true, isWritable: true }, { pubkey: localPriceAccount(feedHex), isSigner: false, isWritable: true }, { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }], data: d });
}
async function jupiterPrices(): Promise<Record<string, number>> {
  const ids = PERP_SPECS.map((s) => s.mint).join(",");
  const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${ids}`);
  if (!r.ok) throw new Error(`jupiter ${r.status}`);
  const j = (await r.json()) as Record<string, { usdPrice: number }>;
  return Object.fromEntries(PERP_SPECS.flatMap((s) => (j[s.mint]?.usdPrice ? [[s.symbol, j[s.mint].usdPrice]] : [])));
}
let lastPrices: Record<string, number> = {};
async function feedOnce() {
  try {
    lastPrices = { ...lastPrices, ...(await jupiterPrices()) };
  } catch (e) {
    log("price source error", String(e));
  }
  const ts = Math.floor(Date.now() / 1000);
  const ixs = PERP_SPECS.filter((s) => lastPrices[s.symbol]).map((s) => localPriceIx(s.feedId, lastPrices[s.symbol], 2, ts));
  if (ixs.length) await send(ixs);
}

// devnet push feeds update about every 30 s, so a 90 s window keeps every live feed usable
const PARAMS: Params = { openFeeBps: 6, liqFeeBps: 50, maintBps: 250, maxConfBps: 100, maxAge: CLUSTER === "devnet" ? 90 : 60, fundBpsHour: 10, paused: 0 };

/** A devnet market is listable only when its Pyth receiver account exists, is fully verified and published recently. */
async function freshOnDevnet(feedId: string, maxAge = 90) {
  const acct = pythPushAccount(feedId);
  const p = decodePrice(await conn.getAccountInfo(acct));
  const ok = !!p && Math.floor(Date.now() / 1000) - p.publishTime <= maxAge;
  return { acct, ok, age: p ? Math.floor(Date.now() / 1000) - p.publishTime : null };
}

async function listDevnet(symbol: string) {
  const s = PERP_SPECS.find((x) => x.symbol === symbol);
  if (!s) throw new Error(`unknown market ${symbol}`);
  const f = await freshOnDevnet(s.feedId);
  if (!f.ok) throw new Error(`${symbol}: Pyth account ${f.acct.toBase58()} is not fresh on devnet (age ${f.age ?? "none"} s)`);
  const reg = loadReg();
  if (reg.markets.some((m) => m.symbol === symbol)) return log("already listed", symbol);
  const mult = s.kind === "xstock" ? await multiplier12(s.mint).catch(() => 1_000_000_000_000n) : 1_000_000_000_000n;
  const sig = await send([client.addMarket(admin.publicKey, s.symbol, s.feedId, s.maxLeverage, 2_000_000n * 1_000_000n, mult)], admin);
  reg.markets.push({ symbol: s.symbol, market: client.market(s.symbol).toBase58(), priceAccount: f.acct.toBase58(), feedId: s.feedId, mint: s.mint });
  saveReg(reg);
  log("market", s.symbol, sig);
}

function faucetAdmin(): Keypair {
  const raw = process.env.COUPON_ADMIN_KEY ?? fs.readFileSync(".keys/deployer.json", "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
}

async function setupDevnet() {
  const reg = loadReg();
  const usdc = new PublicKey(reg.usdcMint);
  if (!DEPLOYMENT) throw new Error("no Coupon devnet deployment");
  const vault = new CouponVault(DEPLOYMENT);
  if (!vault.usdc.equals(usdc)) throw new Error("registry usdcMint is not the Coupon devnet USDC");
  let initSig = reg.initSig;
  if (!(await client.fetchConfig(conn))) {
    initSig = await send([client.initConfig(admin.publicKey, usdc, keeper.publicKey, PARAMS)], admin);
    log("init", initSig);
  }
  Object.assign(reg, { keeper: keeper.publicKey.toBase58(), deployedAt: reg.deployedAt ?? Math.floor(Date.now() / 1000), initSig });
  saveReg(reg);
  for (const s of PERP_SPECS) {
    const f = await freshOnDevnet(s.feedId);
    if (!f.ok) { log("skip", s.symbol, "Pyth account not fresh on devnet", f.acct.toBase58(), "age", f.age ?? "none"); continue; }
    await listDevnet(s.symbol);
  }
  const listed = loadReg();
  if (!listed.markets.length) throw new Error("no market has a fresh Pyth account on devnet");
  // seed the LP pool: the Coupon faucet admin mints test USDC to the perps admin, who deposits it
  const seed = BigInt(process.env.PERPS_LP_SEED ?? "250000") * 1_000_000n;
  const fa = faucetAdmin();
  const ata = getAssociatedTokenAddressSync(usdc, admin.publicKey, false, TOKEN_2022);
  const lpAta = getAssociatedTokenAddressSync(client.lpMint, admin.publicKey, false, TOKEN_2022);
  await send([
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata, admin.publicKey, usdc, TOKEN_2022),
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, lpAta, admin.publicKey, client.lpMint, TOKEN_2022),
  ], admin);
  const mintSig = await sendPolling(conn, [vault.adminMint(fa.publicKey, usdc, ata, seed)], admin.publicKey, keypairSigner(admin), [fa]);
  log("test USDC minted to perps admin", mintSig);
  const pairs = listed.markets.map((m) => ({ market: new PublicKey(m.market), price: new PublicKey(m.priceAccount) }));
  const lpSig = await send([client.lp("deposit", admin.publicKey, usdc, ata, lpAta, seed, 0n, pairs)], admin);
  log("lp seeded", (seed / 1_000_000n).toString(), "USDC", lpSig);
}

async function setup() {
  if (CLUSTER === "devnet") return setupDevnet();
  for (const k of [admin, keeper]) {
    if ((await conn.getBalance(k.publicKey)) < 5 * LAMPORTS_PER_SOL) {
      const sig = await conn.requestAirdrop(k.publicKey, 100 * LAMPORTS_PER_SOL);
      for (let i = 0; i < 30 && !(await conn.getSignatureStatus(sig)).value?.confirmationStatus; i++) await new Promise((r) => setTimeout(r, 500));
    }
  }
  // local collateral: Token-2022 USDC, 6 dp, minted by the admin (the local faucet)
  const mintKp = Keypair.generate();
  const rent = await conn.getMinimumBalanceForRentExemption(getMintLen([]));
  await send([
    SystemProgram.createAccount({ fromPubkey: admin.publicKey, newAccountPubkey: mintKp.publicKey, lamports: rent, space: getMintLen([]), programId: TOKEN_2022 }),
    createInitializeMint2Instruction(mintKp.publicKey, 6, admin.publicKey, null, TOKEN_2022),
  ], admin, [mintKp]);
  const usdc = mintKp.publicKey;
  log("usdc", usdc.toBase58());
  // prices first: listing reads nothing, but the LP deposit values the pool at every market's price
  await feedOnce();
  const initSig = await send([client.initConfig(admin.publicKey, usdc, keeper.publicKey, PARAMS)], admin);
  log("init", initSig);
  const reg: PerpsRegistry = { cluster: "local", rpc: RPC, programId: PROGRAM_ID.toBase58(), usdcMint: usdc.toBase58(), faucet: "local", keeper: keeper.publicKey.toBase58(), deployedAt: Math.floor(Date.now() / 1000), initSig, markets: [] };
  for (const s of PERP_SPECS) {
    const mult = await multiplier12(s.mint).catch(() => 1_000_000_000_000n);
    const sig = await send([client.addMarket(admin.publicKey, s.symbol, s.feedId, s.maxLeverage, 2_000_000n * 1_000_000n, mult)], admin);
    reg.markets.push({ symbol: s.symbol, market: client.market(s.symbol).toBase58(), priceAccount: localPriceAccount(s.feedId).toBase58(), feedId: s.feedId, mint: s.mint });
    log("market", s.symbol, "multiplier", mult.toString(), sig);
  }
  saveReg(reg);
  // seed the LP pool with 250,000 USDC from the admin
  const ata = getAssociatedTokenAddressSync(usdc, admin.publicKey, false, TOKEN_2022);
  const lpAta = getAssociatedTokenAddressSync(client.lpMint, admin.publicKey, false, TOKEN_2022);
  await send([
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata, admin.publicKey, usdc, TOKEN_2022),
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, lpAta, admin.publicKey, client.lpMint, TOKEN_2022),
    createMintToInstruction(usdc, ata, admin.publicKey, 250_000_000_000n, [], TOKEN_2022),
  ], admin);
  await feedOnce();
  const pairs = reg.markets.map((m) => ({ market: new PublicKey(m.market), price: new PublicKey(m.priceAccount) }));
  const lpSig = await send([client.lp("deposit", admin.publicKey, usdc, ata, lpAta, 250_000_000_000n, 0n, pairs)], admin);
  log("lp seeded 250,000 USDC", lpSig);
}

// ---------- watch ----------
const lastFunding = new Map<string, number>();
let lastDividendCheck = 0;
async function watchOnce() {
  const reg = loadReg();
  if (!reg.markets.length) return;
  const usdc = new PublicKey(reg.usdcMint);
  const cfg = await client.fetchConfig(conn);
  if (!cfg) return;
  const markets = await client.fetchMarkets(conn, reg.markets.map((m) => new PublicKey(m.market)));
  const priceAcc = new Map(reg.markets.map((m) => [m.market, new PublicKey(m.priceAccount)]));
  const priceInfos = await conn.getMultipleAccountsInfo(reg.markets.map((m) => new PublicKey(m.priceAccount)));
  const now = Math.floor(Date.now() / 1000);
  const price = new Map<string, bigint>();
  reg.markets.forEach((m, i) => {
    const p = decodePrice(priceInfos[i]);
    if (p && now - p.publishTime <= cfg.params.maxAge) price.set(m.market, BigInt(Math.round(p.price * 1e6)));
  });
  const mk = new Map(markets.map((m) => [m.address.toBase58(), m]));
  const keeperUsdc = getAssociatedTokenAddressSync(usdc, keeper.publicKey, false, TOKEN_2022);
  const ensureAta = createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, keeperUsdc, keeper.publicKey, usdc, TOKEN_2022);

  // liquidations
  const positions: PositionState[] = await client.fetchPositions(conn);
  for (const p of positions) {
    const m = mk.get(p.market.toBase58());
    const px = price.get(p.market.toBase58());
    if (!m || !px) continue;
    const idx = accrued(m, now, cfg.params.fundBpsHour);
    const eq = p.collateral + pnl(p, px) + funding(p, idx);
    if (eq * 10_000n < p.size * BigInt(cfg.params.maintBps)) {
      const spec = PERP_SPECS.find((x) => x.symbol === m.symbol);
      const guard = liquidationAllowed(spec?.kind === "crypto" ? "crypto" : "xstock");
      if (!guard.allowed) { log("weekend guard", m.symbol, "skip liquidation", guard.label); continue; }
      const ownerUsdc = getAssociatedTokenAddressSync(usdc, p.owner, true, TOKEN_2022);
      try {
        const sig = await send([ensureAta, client.liquidate(keeper.publicKey, keeperUsdc, p, priceAcc.get(m.address.toBase58())!, usdc, ownerUsdc)]);
        log("liquidated", m.symbol, p.owner.toBase58().slice(0, 6), sig);
      } catch (e) { log("liquidate failed", m.symbol, String(e).slice(0, 160)); }
    }
  }
  // orders
  const orders: OrderState[] = await client.fetchOrders(conn);
  for (const o of orders) {
    const m = mk.get(o.market.toBase58());
    const px = price.get(o.market.toBase58());
    if (!m || !px) continue;
    const long = o.side === 0;
    const conf = (px * 2n) / 10_000n; // local feed confidence; on devnet the program checks the real band
    const hit = o.kind === 0 ? (long ? px + conf <= o.trigger : px - conf >= o.trigger)
      : o.kind === 1 ? (long ? px >= o.trigger : px <= o.trigger)
      : (long ? px <= o.trigger : px >= o.trigger);
    if (!hit) continue;
    const ownerUsdc = getAssociatedTokenAddressSync(usdc, o.owner, true, TOKEN_2022);
    try {
      const sig = await send([client.executeOrder(keeper.publicKey, o, priceAcc.get(m.address.toBase58())!, usdc, ownerUsdc)]);
      log("order filled", ["limit", "take profit", "stop loss"][o.kind], m.symbol, sig);
    } catch (e) { log("order failed", m.symbol, String(e).slice(0, 160)); }
  }
  // funding: accrue every 10 minutes for markets with open interest
  for (const m of markets) {
    if (m.longSize + m.shortSize === 0n) continue;
    const k = m.address.toBase58();
    if (now - (lastFunding.get(k) ?? 0) < 600) continue;
    lastFunding.set(k, now);
    await send([client.updateFunding(m.address)]).catch((e) => log("funding failed", m.symbol, String(e).slice(0, 120)));
  }
  // dividends: every 5 minutes compare the mainnet xStock multiplier with the booked one
  if (now - lastDividendCheck > 300) {
    lastDividendCheck = now;
    for (const m of markets) {
      const spec = reg.markets.find((x) => x.market === m.address.toBase58());
      if (!spec || PERP_SPECS.find((x) => x.symbol === spec.symbol)?.kind !== "xstock") continue;
      try {
        const next = await multiplier12(spec.mint);
        if (next > m.multiplier) {
          const sig = await send([client.bookDividend(keeper.publicKey, m.address, next)]);
          log("dividend booked", m.symbol, m.multiplier.toString(), "->", next.toString(), sig);
        }
      } catch (e) { log("dividend check failed", m.symbol, String(e).slice(0, 120)); }
    }
  }
}

async function loop(fn: () => Promise<void>, ms: number, name: string) {
  for (;;) {
    try { await fn(); } catch (e) { log(name, "error", String(e).slice(0, 200)); }
    await new Promise((r) => setTimeout(r, ms));
  }
}

const cmd = process.argv[2];
if (cmd === "setup") await setup();
else if (cmd === "list") await listDevnet(process.argv[3]);
else if (cmd === "feed") { if (CLUSTER !== "local") throw new Error("feed writes the local Pyth stand-in; devnet reads the real Pyth accounts"); await loop(feedOnce, 2000, "feed"); }
else if (cmd === "watch") await loop(watchOnce, 3000, "watch");
else if (cmd === "all") await Promise.all([...(CLUSTER === "local" ? [loop(feedOnce, 2000, "feed")] : []), loop(watchOnce, 3000, "watch")]);
else console.log("usage: bun scripts/perps-keeper.ts setup|feed|watch|all");
