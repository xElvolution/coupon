// Pools, farms and Earn vaults: the shared, isomorphic part (pool list, quote math mirroring
// coupon_market, log parsing). Used by the app, the API routes and the devnet scripts.
import { PublicKey } from "@solana/web3.js";
import { CouponVault, FEE_BPS, USDC_DECIMALS, X_DECIMALS, fromRaw, type MarketDeployment, type Side } from "../vault/sdk";
import { MARKETS } from "../markets";

export type PoolDef = {
  id: string; // e.g. "AAPLx-p"
  symbol: string; // xStock symbol, e.g. AAPLx
  under: string; // AAPL
  name: string; // Apple
  side: Side;
  label: string; // "AAPL share"
  pair: string; // "AAPL share / USDC"
  mint: string;
  lp: string;
  pool: string;
  poolToken: string; // the pool's token reserve account
  poolUsdc: string;
  dep: MarketDeployment;
};

export const poolId = (symbol: string, side: Side) => `${symbol}-${side}`;
export const sideLabel = (side: Side) => (side === "d" ? "coupon" : "share");

export function poolDefs(vault: CouponVault): PoolDef[] {
  const out: PoolDef[] = [];
  for (const m of vault.dep.markets) {
    if (m.testOnly) continue;
    const meta = MARKETS.find((k) => k.x === m.symbol);
    for (const side of ["p", "d"] as const) {
      const t = vault.side(m, side);
      if (!t.lp) continue;
      const under = meta?.under ?? m.symbol.replace(/x$/, "");
      out.push({
        id: poolId(m.symbol, side), symbol: m.symbol, under, name: meta?.name ?? under, side,
        label: `${under} ${sideLabel(side)}`, pair: `${under} ${sideLabel(side)} / USDC`,
        mint: t.mint.toBase58(), lp: t.lp.toBase58(), pool: t.pool.toBase58(),
        poolToken: vault.ata(t.mint, t.pool).toBase58(), poolUsdc: vault.ata(vault.usdc, t.pool).toBase58(), dep: m,
      });
    }
  }
  return out;
}

export type Reserves = { token: bigint; usdc: bigint; supply: bigint };
export const priceOf = (r: Reserves) => (r.token > 0n ? fromRaw(r.usdc, USDC_DECIMALS) / fromRaw(r.token, X_DECIMALS) : null);
/** TVL in USD: both sides at the pool's own mid price, so 2x the USDC side */
export const tvlOf = (r: Reserves) => 2 * fromRaw(r.usdc, USDC_DECIMALS);
/** USD value of one LP token (8 decimals) */
export const lpValue = (r: Reserves) => (r.supply > 0n ? tvlOf(r) / fromRaw(r.supply, X_DECIMALS) : null);

// ---------- coupon_market add / remove quotes (same integer math as the program) ----------
export function quoteAdd(tokenIn: bigint, r: Reserves) {
  if (tokenIn <= 0n || r.token === 0n || r.supply === 0n) return null;
  const usdcIn = (tokenIn * r.usdc + r.token - 1n) / r.token;
  const lp = (tokenIn * r.supply) / r.token;
  const share = Number(lp) / Number(r.supply + lp);
  return { tokenIn, usdcIn, lp, share };
}
/** token amount that pairs with `usdc` at the pool ratio (rounded so usdcIn never exceeds it) */
export function tokenForUsdc(usdc: bigint, r: Reserves) {
  if (usdc <= 0n || r.usdc === 0n) return 0n;
  let t = (usdc * r.token) / r.usdc;
  while (t > 0n && (t * r.usdc + r.token - 1n) / r.token > usdc) t -= 1n;
  return t;
}
export function quoteRemove(lp: bigint, r: Reserves) {
  if (lp <= 0n || r.supply === 0n) return null;
  return { lp, tokenOut: (lp * r.token) / r.supply, usdcOut: (lp * r.usdc) / r.supply, share: Number(lp) / Number(r.supply) };
}
export const withSlip = (n: bigint, bps: number, up: boolean) => (up ? (n * BigInt(10_000 + bps)) / 10_000n + 1n : (n * BigInt(10_000 - bps)) / 10_000n);

/** USDC needed to push the pool price up (buy) or down (sell) by `pct` (0.02 = 2%), incl. the 0.30% fee */
export function depthAt(r: Reserves, pct: number) {
  const ru = fromRaw(r.usdc, USDC_DECIMALS);
  if (ru <= 0) return 0;
  const k = Math.sqrt(1 + pct);
  return pct >= 0 ? (ru * (k - 1)) / (1 - FEE_BPS / 10_000) : ru * (1 - Math.sqrt(1 + pct));
}

// ---------- log events ----------
export type PoolEvent =
  | { kind: "buy" | "sell"; user: string; token: number; usdc: number }
  | { kind: "add" | "remove"; user: string; token: number; usdc: number; lp: number }
  | { kind: "init"; user: string; token: number; usdc: number; lp: number };

const kv = (line: string) => Object.fromEntries([...line.matchAll(/(\w+)=(\S+)/g)].map((m) => [m[1], m[2]]));

/** coupon_market events of one pool mint from a transaction's logs */
export function parsePoolLogs(logs: string[], mint: string): PoolEvent[] {
  const out: PoolEvent[] = [];
  for (const raw of logs) {
    const i = raw.indexOf("event:");
    if (i < 0) continue;
    const line = raw.slice(i);
    const f = kv(line);
    if (f.d !== mint) continue;
    const T = (k: string) => Number(f[k] ?? 0) / 1e8, U = (k: string) => Number(f[k] ?? 0) / 1e6;
    if (line.startsWith("event:swap")) {
      out.push(f.side === "buy" ? { kind: "buy", user: f.user, token: T("d_out"), usdc: U("usdc_in") } : { kind: "sell", user: f.user, token: T("d_in"), usdc: U("usdc_out") });
    } else if (line.startsWith("event:add_liquidity")) out.push({ kind: "add", user: f.user, token: T("d_in"), usdc: U("usdc_in"), lp: T("lp") });
    else if (line.startsWith("event:remove_liquidity")) out.push({ kind: "remove", user: f.user, token: T("d_out"), usdc: U("usdc_out"), lp: T("lp") });
    else if (line.startsWith("event:pool_init")) out.push({ kind: "init", user: "", token: T("d_in"), usdc: U("usdc_in"), lp: T("lp") });
  }
  return out;
}

export type FarmEvent = { kind: "stake" | "unstake" | "claim" | "sweep"; farm: string; user: string; amount: number; source?: number };
export function parseFarmLogs(logs: string[]): FarmEvent[] {
  const out: FarmEvent[] = [];
  for (const raw of logs) {
    const i = raw.indexOf("event:");
    if (i < 0) continue;
    const line = raw.slice(i);
    const f = kv(line);
    if (line.startsWith("event:stake ") || line.startsWith("event:unstake ")) out.push({ kind: line.startsWith("event:stake") ? "stake" : "unstake", farm: f.farm, user: f.user, amount: Number(f.amount) / 1e8 });
    else if (line.startsWith("event:claim ")) out.push({ kind: "claim", farm: f.farm, user: f.user, amount: Number(f.usdc) / 1e6 });
    else if (line.startsWith("event:sweep ")) out.push({ kind: "sweep", farm: f.farm, user: f.funder, amount: Number(f.usdc) / 1e6, source: Number(f.source) });
  }
  return out;
}
export type VaultEvent = { kind: "deposit" | "withdraw" | "harvest"; vault: string; user: string; lp: number; usdc: number; totalLp: number; totalShares: number };
export function parseVaultLogs(logs: string[]): VaultEvent[] {
  const out: VaultEvent[] = [];
  for (const raw of logs) {
    const i = raw.indexOf("event:vault_");
    if (i < 0) continue;
    const line = raw.slice(i);
    const f = kv(line);
    const kind = line.startsWith("event:vault_deposit") ? "deposit" : line.startsWith("event:vault_withdraw") ? "withdraw" : line.startsWith("event:vault_harvest") ? "harvest" : null;
    if (!kind) continue;
    out.push({ kind, vault: f.vault, user: f.user ?? f.caller, lp: Number(f.lp) / 1e8, usdc: Number(f.usdc ?? f.usdc_out ?? (f.side === "0" ? f.amount : 0) ?? 0) / 1e6, totalLp: Number(f.total_lp) / 1e8, totalShares: Number(f.total_shares) / 1e8 });
  }
  return out;
}
/** Share price only rises with harvests. A drop means the vault was emptied and restarted at 1.00. */
export function harvestCycle<T extends { ts: number; sp: number }>(points: T[], createdTs: number) {
  type Row = T & { before: number; after: number };
  const cycles: { startTs: number; rows: Row[] }[] = [];
  let rows: Row[] = [], startTs = createdTs, prev = 1;
  for (const p of points) {
    if (p.sp + 1e-12 < prev) {
      if (rows.length) cycles.push({ startTs, rows });
      rows = [];
      startTs = p.ts;
      prev = 1;
    }
    const before = prev, after = Math.max(p.sp, before);
    rows.push({ ...p, before, after });
    prev = after;
  }
  if (rows.length) cycles.push({ startTs, rows });
  return { cycles, current: cycles[cycles.length - 1] ?? { startTs, rows: [] as Row[] }, rows: cycles.flatMap((c) => c.rows), lastSp: prev };
}

export const SOURCES: Record<number, string> = { 1: "Perps trading fees", 2: "Liquidation fees", 3: "Prediction fees", 4: "Floor premiums" };
export const pk = (s: string) => new PublicKey(s);

// ---------- Earn vault zap quotes (mirror coupon_earn) ----------
const isqrt = (n: bigint) => { if (n < 2n) return n; let x = BigInt(Math.floor(Math.sqrt(Number(n)))); while (x * x > n) x--; while ((x + 1n) * (x + 1n) <= n) x++; return x; };
/** optimal swap of `a` (reserve `r` on the input side) so the remainder adds at the pool ratio */
export const zapSwap = (a: bigint, r: bigint) => (r > 0n ? (isqrt(r * (r * 3988009n + a * 3988000n)) - 1997n * r) / 1994n : 0n);
/** LP minted by a one sided deposit: side 0 USDC, 1 the pool token */
export function quoteZap(side: 0 | 1, a: bigint, r: Reserves) {
  if (a <= 0n || r.token === 0n || r.usdc === 0n || r.supply === 0n) return null;
  if (side === 0) {
    const s = zapSwap(a, r.usdc);
    const out = swapOutRaw(s, r.usdc, r.token);
    const rt = r.token - out, ru = r.usdc + s;
    const lp = out * r.supply / rt;
    const usdcUsed = (out * ru + rt - 1n) / rt;
    return { swap: s, lp: usdcUsed <= a - s ? lp : ((a - s) * r.supply) / ru };
  }
  const s = zapSwap(a, r.token);
  const out = swapOutRaw(s, r.token, r.usdc);
  const rt = r.token + s, ru = r.usdc - out;
  const tok = a - s;
  const need = (tok * ru + rt - 1n) / rt;
  return { swap: s, lp: need <= out ? (tok * r.supply) / rt : (out * r.supply) / ru };
}
function swapOutRaw(amountIn: bigint, rIn: bigint, rOut: bigint) {
  const inFee = amountIn * BigInt(10_000 - FEE_BPS);
  return (inFee * rOut) / (rIn * 10_000n + inFee);
}
