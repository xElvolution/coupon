// Sets up coupon_lend and coupon_desk on a cluster: lending config and rate curve, one lending
// market per coupon that has a coupon pool, the lending pool seed, the desk config with its keeper,
// and an address lookup table per market. Writes src/lib/pro/deployment.<cluster>.json.
//   PRO_CLUSTER=devnet bun scripts/pro-setup.ts
//   PRO_CLUSTER=localnet bun scripts/pro-setup.ts      (after scripts/pro/local-vault.ts)
import fs from "fs";
import { ComputeBudgetProgram, Connection, PublicKey, SystemProgram } from "@solana/web3.js";
import { CouponVault, TOKEN_2022, type Deployment } from "../src/lib/vault/sdk";
import { LendClient, DeskClient, lendFeed, parseLendMarket } from "../src/lib/pro/sdk";
import { ensureAlt, loadKey, log, sendV0 } from "./pro/lib";

const cluster = process.env.PRO_CLUSTER || "devnet";
const rpc = process.env.RPC || (cluster === "devnet" ? "https://api.devnet.solana.com" : "http://127.0.0.1:8899");
const conn = new Connection(rpc, "confirmed");
const vdep: Deployment = JSON.parse(fs.readFileSync(cluster === "devnet" ? "src/lib/vault/deployment.devnet.json" : ".deploy/localnet-pro-vault.json", "utf8"));
const admin = loadKey(".keys/deployer.json", "COUPON_ADMIN_KEY");
const keeper = loadKey(".keys/pro-keeper.json", "PRO_KEEPER_KEY");
const lendId = loadKey(".keys/lend.json").publicKey;
const deskId = loadKey(".keys/desk.json").publicKey;
const out = `src/lib/pro/deployment.${cluster}.json`;
const prev = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
const v = new CouponVault(vdep);
const lend = new LendClient(v, lendId);
const desk = new DeskClient(v, deskId);
const send = (ixs: Parameters<typeof sendV0>[1]) => sendV0(conn, ixs, admin, [], [], 400_000);
const SEED_USDC = BigInt(process.env.SEED_USDC ?? "250000") * 1_000_000n;
// rate curve: 2% base, +10% across utilization up to the 80% kink, +100% above it
const RATE: [number, number, number, number] = [200, 1000, 10000, 8000];
// borrow up to 50% of the coupon's value, liquidate below 65% (under the 70% One Margin haircut), 5% bonus
const LTV = 5000, LIQ = 6500, BONUS = 500;

if (!(await conn.getAccountInfo(lend.config))) log("lend init_config", await send(lend.initConfig(admin.publicKey, ...RATE)));
const markets = vdep.markets.filter((m) => m.lpMint && m.pLpMint && !m.testOnly);
for (const m of markets) {
  const lm = lend.market(new PublicKey(m.dMint));
  if (!(await conn.getAccountInfo(lm))) log(`lend add_market ${m.symbol}`, await send([lend.addMarket(admin.publicKey, m, LTV, LIQ, BONUS)]));
}
// Pyth anchor per market: the xStock's feed, a coupon cap of 3x the coupon's current share of the
// stock price (at least 0.25%, at most 5%), 2% max confidence, borrowing against at most 1x the
// coupon pool's USDC depth. Devnet builds accept the last devnet print (Pyth stopped pushing the
// xStock feeds there); mainnet allows 120 s.
const MAX_AGE = Number(process.env.PYTH_MAX_AGE ?? (cluster === "mainnet-beta" ? 120 : 150 * 86_400));
for (const m of markets) {
  const feed = lendFeed(m.symbol);
  if (!feed) { log(`lend set_oracle ${m.symbol}`, "skipped: no Pyth feed"); continue; }
  const lm = lend.market(new PublicKey(m.dMint));
  const [lmI, pyI, orI] = await conn.getMultipleAccountsInfo([lm, lend.pyth(m), lend.oracle(lm)]);
  if (!lmI) continue;
  const riskD = Number(parseLendMarket(lm, lmI.data).riskD) / 1e6;
  const x = pyI && pyI.data.length >= 101 ? Number(pyI.data.readBigInt64LE(73)) * 10 ** pyI.data.readInt32LE(89) : 0;
  const capBps = x > 0 ? Math.min(500, Math.max(25, Math.ceil((3 * riskD * 10_000) / x))) : 100;
  if (orI && process.env.RESET_ORACLE !== "1") continue;
  log(`lend set_oracle ${m.symbol} cap ${capBps / 100}%${x ? ` of $${x.toFixed(2)}` : " (no Pyth account on this cluster yet)"}`, await send([lend.setOracle(admin.publicKey, m, { feed, capBps, maxAge: MAX_AGE, maxConfBps: 200, depthBps: 10_000 })]));
}
const lc = await lend.readConfig(conn);
if (lc && lc.config.shares === 0n) {
  log("seed mint", await send([v.ensureAta(admin.publicKey, v.usdc, admin.publicKey), v.adminMint(admin.publicKey, v.usdc, v.ata(v.usdc, admin.publicKey), SEED_USDC)]));
  log(`lend seed deposit ${SEED_USDC / 1_000_000n} USDC`, await send([lend.deposit(admin.publicKey, SEED_USDC)]));
}
if (!(await conn.getAccountInfo(desk.config))) log("desk init_config", await send([desk.initConfig(admin.publicKey, keeper.publicKey)]));
if ((await conn.getBalance(keeper.publicKey)) < 0.3e9) log("fund keeper", await send([SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: keeper.publicKey, lamports: 0.5e9 })]));

const alts: Record<string, string> = { ...(prev.alts ?? {}) };
for (const m of markets) {
  const k = v.keys(m);
  const addrs = [
    lend.pid, desk.pid, v.vaultId, v.marketId, TOKEN_2022, SystemProgram.programId, ComputeBudgetProgram.programId,
    new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
    lend.config, lend.auth, lend.poolUsdc, desk.config, v.config, v.marketConfig, v.auth, v.rentPayer, v.usdc,
    lend.market(k.d), k.market, k.x, k.p, k.d, k.lp!, k.pLp!, k.pool, k.pPool,
    v.ata(k.d, k.pool), v.ata(v.usdc, k.pool), v.ata(k.p, k.pPool), v.ata(v.usdc, k.pPool),
    v.ata(k.x, v.auth), v.metas(k.d), v.pos(k.market, v.ata(k.d, k.pool)),
    lend.oracle(lend.market(k.d)), lend.pyth(m),
  ];
  alts[m.symbol] = await ensureAlt(conn, admin, alts[m.symbol], addrs);
  log(`lookup table ${m.symbol}`, alts[m.symbol]);
}
const dep = { cluster, lend: lendId.toBase58(), desk: deskId.toBase58(), keeper: keeper.publicKey.toBase58(), lendMarkets: markets.map((m) => m.symbol), alts, rate: { baseBps: RATE[0], slopeBps: RATE[1], jumpBps: RATE[2], kinkBps: RATE[3] }, risk: { ltvBps: LTV, liqBps: LIQ, bonusBps: BONUS } };
fs.writeFileSync(out, JSON.stringify(dep, null, 2) + "\n");
log("written", out);
