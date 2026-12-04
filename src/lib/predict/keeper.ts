/**
 * Coupon Resolver keeper: one tick resolves every ended market, reclaims the resolver's seed liquidity
 * from settled markets, rolls over the next price markets and runs the watchdog.
 * Used by scripts/predict-keeper.ts (box loop) and /api/predict/keeper (Vercel cron). Idempotent: running
 * it twice in a row does nothing the second time.
 *
 * Source of truth is the chain: every market whose authority is the Coupon Resolver. The JSON registry only
 * adds metadata (rules, dividend baselines) for markets created before the rollover existed.
 */
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient, type MarketAccount } from "@pm-amm/sdk";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PM_AMM } from "./config";
import { dexSettlement, pythPoint, readMultiplier } from "./oracle";
import { encodeMemo, overdue, parseQuestion, planRollover, priceSettlement, sideFor, strikeFor, ROLLOVER, type Overdue, type ResolveMemo } from "./settle";
import { priceQuestion, rulesFor, type MarketSpec } from "./spec";
import { MARKETS } from "../markets";
import { keypairSigner, sendPolling } from "./send";

export const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
/** watchdog: alert when the resolver runs low on gas or seed money */
export const MIN_SOL = 0.05;
export const MIN_USDC = ROLLOVER.seedUsdc;
const err = (e: unknown) => String(e).replace(/\s+/g, " ").slice(0, 200);

export interface ChainMarket { pda: PublicKey; acct: MarketAccount; name: string }

export const nameOf = (a: MarketAccount) => Buffer.from(a.name as unknown as number[]).toString("utf8").replace(/\0+$/g, "");

/** Every market the Coupon Resolver created (authority = resolver), straight from the program accounts. */
export async function resolverMarkets(client: PmAmmClient, resolver = PM_AMM.resolver): Promise<ChainMarket[]> {
  const ns = client.program.account as unknown as { market: { all(f: unknown[]): Promise<{ publicKey: PublicKey; account: MarketAccount }[]> } };
  const rows = await ns.market.all([{ dataSize: PM_AMM.marketSize }, { memcmp: { offset: 8, bytes: resolver.toBase58() } }]);
  return rows.map((r) => ({ pda: r.publicKey, acct: r.account, name: nameOf(r.account) }));
}

/** Registry spec for a market, or one rebuilt from its onchain name (rollover price markets). */
export function specFor(c: ChainMarket, registry: MarketSpec[]): MarketSpec | null {
  const known = registry.find((s) => s.market === c.pda.toBase58());
  if (known) return known;
  const q = parseQuestion(c.name);
  if (!q || q.kind !== "price") return null;
  const def = MARKETS.find((m) => m.x === q.symbol);
  if (!def) return null;
  const endTs = c.acct.endTs.toNumber();
  const spec: MarketSpec = {
    market: c.pda.toBase58(), marketId: c.acct.marketId.toNumber(), kind: "price", symbol: q.symbol, question: c.name, rules: "",
    endTs, createdAt: new Date(c.acct.startTs.toNumber() * 1000).toISOString(), createSig: "", seedUsdc: ROLLOVER.seedUsdc,
    seedBps: c.acct.initialPriceBps, feedId: def.xFeed, strike: q.strike,
  };
  spec.rules = rulesFor(spec);
  return spec;
}

export interface KeeperReport {
  at: string;
  signer: string | null;
  dry: boolean;
  resolved: { market: string; question: string; side: "yes" | "no"; value: number; source: string; sig: string }[];
  waiting: { market: string; question: string; reason: string; retryAt: number }[];
  reclaimed: { market: string; sigs: string[] }[];
  created: { market: string; question: string; strike: number; endTs: number; sig: string; cadence: string }[];
  alerts: string[];
  overdue: Overdue[];
  balances: { sol: number; usdc: number };
}

export interface KeeperOpts {
  conn: Connection;
  /** null = dry run (plan only, sends nothing) */
  signer: Keypair | null;
  registry: MarketSpec[];
  now?: number;
  log?: (line: string) => void;
  /** skip the rollover step (tests, one-off settles) */
  noRollover?: boolean;
  /** live xStock price for rollover strikes; defaults to the latest onchain xStock trade */
  spot?: (symbol: string) => Promise<number | null>;
}

export function clients(conn: Connection, signer: Keypair | null) {
  if (!signer) return PmAmmClient.readOnly(conn, PM_AMM.programId, PM_AMM.usdcMint);
  const provider = new AnchorProvider(conn, new Wallet(signer), { commitment: "confirmed" });
  const c = PmAmmClient.fromProvider(provider, PM_AMM.programId, PM_AMM.usdcMint);
  // confirm by polling: websocket confirmation hangs under Bun and serverless
  c.sendIxs = (ixs, signers = []) => sendPolling(conn, ixs, signer.publicKey, keypairSigner(signer), signers);
  return c;
}

/** Resolve one market with a memo carrying the settlement source, value and time. */
export async function resolveWithMemo(conn: Connection, client: PmAmmClient, signer: Keypair, market: PublicKey, memo: ResolveMemo): Promise<string> {
  const ix = await client.ix.resolveMarket({ signer: signer.publicKey, market, side: memo.side });
  const m = new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: signer.publicKey, isSigner: true, isWritable: false }], data: Buffer.from(encodeMemo(memo), "utf8") });
  return sendPolling(conn, [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ix, m], signer.publicKey, keypairSigner(signer));
}

async function balances(conn: Connection, owner: PublicKey) {
  const sol = (await conn.getBalance(owner)) / 1e9;
  const ata = getAssociatedTokenAddressSync(PM_AMM.usdcMint, owner);
  const usdc = await conn.getTokenAccountBalance(ata).then((r) => r.value.uiAmount ?? 0).catch(() => 0);
  return { sol, usdc };
}

/** Live xStock price on mainnet (Jupiter price API, the same source the app quotes), only to place rollover strikes. */
async function dexSpot(symbol: string): Promise<number | null> {
  const def = MARKETS.find((m) => m.x === symbol);
  if (!def) return null;
  try {
    const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${def.mint}`, { signal: AbortSignal.timeout(6000) });
    const j = (await r.json()) as Record<string, { usdPrice?: number }>;
    const p = j[def.mint]?.usdPrice;
    if (p && p > 0) return p;
  } catch {
    /* fall through to the last onchain trade */
  }
  const p = await dexSettlement(def.mint, Math.floor(Date.now() / 1000)).catch(() => null);
  return p && "point" in p ? p.point.price : null;
}

export async function tick(o: KeeperOpts): Promise<KeeperReport> {
  const now = o.now ?? Math.floor(Date.now() / 1000);
  const log = o.log ?? ((l: string) => console.log(l));
  const client = clients(o.conn, o.signer);
  const owner = o.signer?.publicKey ?? PM_AMM.resolver;
  const rep: KeeperReport = { at: new Date(now * 1000).toISOString(), signer: o.signer?.publicKey.toBase58() ?? null, dry: !o.signer, resolved: [], waiting: [], reclaimed: [], created: [], alerts: [], overdue: [], balances: { sol: 0, usdc: 0 } };
  const chain = await resolverMarkets(client, owner);

  // 1. resolve every ended market
  for (const c of chain) {
    if (c.acct.resolved) continue;
    const endTs = c.acct.endTs.toNumber();
    if (endTs > now) continue;
    const spec = specFor(c, o.registry);
    if (!spec) { rep.waiting.push({ market: c.pda.toBase58(), question: c.name, reason: "unknown market terms", retryAt: now }); continue; }
    let memo: ResolveMemo | null = null;
    if (spec.kind === "price") {
      const def = MARKETS.find((m) => m.x === spec.symbol)!;
      const a = await priceSettlement(spec.feedId!, def.mint, endTs, spec.strike!, { now, pyth: pythPoint, dex: dexSettlement });
      if (!a.ok) { rep.waiting.push({ market: spec.market, question: spec.question, reason: a.reason, retryAt: a.retryAt }); log(`wait ${spec.marketId} ${spec.question} ${a.reason}`); continue; }
      memo = { side: sideFor(a.point.price, spec.strike!), source: a.point.source, value: a.point.price, observedAt: a.point.observedAt, ref: a.point.ref };
    } else {
      const r = await readMultiplier(spec.mint!, endTs).catch(() => null);
      if (!r) { rep.waiting.push({ market: spec.market, question: spec.question, reason: "mainnet RPC unavailable for the multiplier read", retryAt: now + 300 }); continue; }
      memo = { side: r.effective > spec.baseMultiplier! ? "yes" : "no", source: "xstock-multiplier", value: r.effective, observedAt: r.slot, ref: spec.mint! };
    }
    if (!o.signer) { rep.resolved.push({ market: spec.market, question: spec.question, side: memo.side, value: memo.value, source: memo.source, sig: "dry-run" }); continue; }
    try {
      const sig = await resolveWithMemo(o.conn, client, o.signer, c.pda, memo);
      c.acct.resolved = true;
      c.acct.winningSide = memo.side === "yes" ? 1 : 2;
      rep.resolved.push({ market: spec.market, question: spec.question, side: memo.side, value: memo.value, source: memo.source, sig });
      const reg = o.registry.find((s) => s.market === spec.market);
      if (reg) reg.resolution = { side: memo.side, sig, at: new Date().toISOString(), source: memo.source, value: memo.value, observedAt: memo.observedAt, ref: memo.ref };
      log(`resolved ${spec.marketId} ${spec.question} ${memo.side.toUpperCase()} ${memo.value} ${memo.source} ${sig}`);
    } catch (e) {
      rep.alerts.push(`resolve failed ${spec.question}: ${err(e)}`);
    }
  }

  // 2. reclaim the resolver's seed liquidity from settled markets. Withdrawals stop at resolution
  // (MarketAlreadyResolved), but the pool's residual YES+NO stay claimable, then claim pays the winning side.
  if (o.signer) {
    for (const c of chain) {
      if (!c.acct.resolved) continue;
      const lp = await client.fetchLpPosition(c.pda, owner).catch(() => null);
      const sigs: string[] = [];
      try {
        if (lp && !lp.shares.isZero()) {
          try {
            sigs.push(await client.send.claimLpResiduals(c.pda));
          } catch (e) {
            // 0x177b NoResidualsToClaim: already reclaimed
            if (!/0x177b|NoResidualsToClaim/.test(String(e))) throw e;
          }
        }
        const bal = (mint: PublicKey) => o.conn.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner)).then((r) => Number(r.value.amount)).catch(() => 0);
        if ((await bal(c.acct.yesMint)) > 0 || (await bal(c.acct.noMint)) > 0) sigs.push(await client.send.claimWinnings(c.pda));
      } catch (e) {
        rep.alerts.push(`reclaim failed ${c.name}: ${err(e)}`);
      }
      if (sigs.length) { rep.reclaimed.push({ market: c.pda.toBase58(), sigs }); log(`reclaimed ${c.name} ${sigs.join(",")}`); }
    }
  }

  rep.balances = await balances(o.conn, owner).catch(() => ({ sol: 0, usdc: 0 }));

  // 3. rollover: keep one open market per name and cadence
  if (!o.noRollover) {
    const open = chain
      .map((c) => ({ c, q: parseQuestion(c.name) }))
      .filter((x) => x.q && !x.c.acct.resolved && x.c.acct.endTs.toNumber() > now)
      .map((x) => ({ kind: x.q!.kind, symbol: x.q!.symbol, endTs: x.c.acct.endTs.toNumber(), resolved: false }));
    for (const p of planRollover(open, now)) {
      const spot = await (o.spot ?? dexSpot)(p.symbol);
      if (!spot) { rep.alerts.push(`rollover skipped ${p.symbol}: no live price`); continue; }
      const strike = strikeFor(spot);
      const question = priceQuestion(p.symbol, strike, p.endTs);
      if (!o.signer) { rep.created.push({ market: "dry-run", question, strike, endTs: p.endTs, sig: "dry-run", cadence: p.cadence }); continue; }
      if (rep.balances.usdc < ROLLOVER.seedUsdc || rep.balances.sol < 0.02) { rep.alerts.push(`rollover skipped ${question}: resolver balance low (${rep.balances.sol.toFixed(3)} SOL, ${rep.balances.usdc.toFixed(2)} mUSDC)`); continue; }
      try {
        const r = await client.send.createMarket({ name: question, durationSecs: p.endTs - Math.floor(Date.now() / 1000), initialPriceBps: 5000, depositUsdc: ROLLOVER.seedUsdc });
        rep.created.push({ market: r.marketPda, question, strike, endTs: p.endTs, sig: r.signature, cadence: p.cadence });
        rep.balances.usdc -= ROLLOVER.seedUsdc;
        log(`created ${r.marketId} ${question} ${r.signature}`);
      } catch (e) {
        rep.alerts.push(`rollover failed ${question}: ${err(e)}`);
      }
    }
  }

  // 4. watchdog
  const still = chain.map((c) => ({ market: c.pda.toBase58(), question: c.name, endTs: c.acct.endTs.toNumber(), resolved: c.acct.resolved }));
  rep.overdue = overdue(still, now);
  for (const x of rep.overdue) rep.alerts.push(`OVERDUE ${Math.round(x.overdueS / 60)} min past end, unresolved: ${x.question} (${x.market})`);
  if (rep.balances.sol < MIN_SOL) rep.alerts.push(`resolver SOL low: ${rep.balances.sol.toFixed(4)}`);
  if (rep.balances.usdc < MIN_USDC) rep.alerts.push(`resolver mUSDC low: ${rep.balances.usdc.toFixed(2)}`);
  for (const a of rep.alerts) log(`ALERT ${a}`);
  return rep;
}
