/**
 * Settlement sources for Coupon markets. Isomorphic (keeper, API routes, tests).
 *
 * price markets: the Pyth price of the xStock feed with the first publish time at or after the market end.
 *   Hermes (needs PYTH_API_KEY) serves a signed update at any timestamp. Without a key we accept the Pyth
 *   push account on Solana mainnet only when it published within MAX_PUSH_LAG of the end time.
 * dividend markets: the effective Token-2022 ScaledUiAmount multiplier of the real xStock mint on mainnet.
 *   Backed raises it on every dividend, so "multiplier above the value at creation" means a dividend was paid.
 */
import { Connection, PublicKey } from "@solana/web3.js";

export const PYTH_PUSH_ORACLE = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
export const MAINNET_RPCS = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"];
export const MAX_PUSH_LAG = 120;

export interface PythPoint {
  feedId: string;
  price: number;
  conf: number;
  publishTime: number;
  source: "pyth-hermes" | "pyth-push-account";
  /** account (push) or the Hermes request that returned the signed update */
  ref: string;
}

export const pythPushAccount = (feedId: string) =>
  PublicKey.findProgramAddressSync([Buffer.from([0, 0]), Buffer.from(feedId.replace(/^0x/, ""), "hex")], PYTH_PUSH_ORACLE)[0];

/** PriceUpdateV2: disc(8) write_authority(32) verification_level(1|2) feed_id(32) price(i64) conf(u64) expo(i32) publish_time(i64) */
export function decodePriceUpdateV2(d: Buffer) {
  let o = 40;
  o += d[o] === 0 ? 2 : 1;
  const feedId = d.subarray(o, o + 32).toString("hex");
  o += 32;
  const price = Number(d.readBigInt64LE(o));
  const conf = Number(d.readBigUInt64LE(o + 8));
  const expo = d.readInt32LE(o + 16);
  const publishTime = Number(d.readBigInt64LE(o + 20));
  return { feedId, price: price * 10 ** expo, conf: conf * 10 ** expo, publishTime };
}

async function withMainnet<T>(fn: (c: Connection) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const url of [...MAINNET_RPCS, ...MAINNET_RPCS]) {
    try {
      return await fn(new Connection(url, "confirmed"));
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  throw last;
}

export async function pythFromPush(feedId: string): Promise<PythPoint | null> {
  const acct = pythPushAccount(feedId);
  const info = await withMainnet((c) => c.getAccountInfo(acct));
  if (!info) return null;
  const p = decodePriceUpdateV2(info.data);
  return { ...p, source: "pyth-push-account", ref: acct.toBase58() };
}

const HERMES = process.env.PYTH_HERMES_BASE?.trim() || "https://pyth.dourolabs.app/hermes";
export const hasPythKey = () => !!(process.env.PYTH_API_KEY?.trim() || process.env.HERMES_API_KEY?.trim());

/** Signed Pyth update for `feedId` at `ts` (unix seconds) or the latest one. Needs PYTH_API_KEY. */
export async function pythFromHermes(feedId: string, ts?: number): Promise<PythPoint | null> {
  const key = process.env.PYTH_API_KEY?.trim() || process.env.HERMES_API_KEY?.trim();
  if (!key) return null;
  const id = feedId.replace(/^0x/, "");
  const path = ts ? `/v2/updates/price/${ts}` : `/v2/updates/price/latest`;
  const url = `${HERMES}${path}?ids[]=${id}&parsed=true`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`hermes ${r.status}`);
  const j = await r.json();
  const p = j.parsed?.[0];
  if (!p) return null;
  const e = p.price.expo as number;
  return {
    feedId: id,
    price: Number(p.price.price) * 10 ** e,
    conf: Number(p.price.conf) * 10 ** e,
    publishTime: p.price.publish_time,
    source: "pyth-hermes",
    ref: `${HERMES}${path}?ids[]=${id}`,
  };
}

/** Settlement price for a market that ended at `endTs`, or null when no acceptable Pyth print exists yet. */
export async function pythSettlement(feedId: string, endTs: number): Promise<PythPoint | null> {
  if (hasPythKey()) {
    const p = await pythFromHermes(feedId, endTs);
    if (p && p.publishTime >= endTs) return p;
  }
  const push = await pythFromPush(feedId);
  if (push && push.publishTime >= endTs && push.publishTime - endTs <= MAX_PUSH_LAG) return push;
  return null;
}

export interface MultiplierRead {
  mint: string;
  multiplier: number;
  newMultiplier: number;
  effectiveTs: number;
  /** multiplier in force at `at` */
  effective: number;
  slot: number;
}

export async function readMultiplier(mint: string, at = Math.floor(Date.now() / 1000)): Promise<MultiplierRead> {
  const res = await withMainnet((c) => c.getParsedAccountInfo(new PublicKey(mint)));
  const v = res.value as { data: { parsed: { info: { extensions: { extension: string; state: Record<string, unknown> }[] } } } } | null;
  if (!v) throw new Error(`mint ${mint} not found`);
  const ext = v.data.parsed.info.extensions.find((e) => e.extension === "scaledUiAmountConfig");
  if (!ext) throw new Error(`mint ${mint} has no ScaledUiAmount`);
  const s = ext.state as { multiplier: string; newMultiplier: string; newMultiplierEffectiveTimestamp: number };
  const multiplier = Number(s.multiplier);
  const newMultiplier = Number(s.newMultiplier);
  const effectiveTs = Number(s.newMultiplierEffectiveTimestamp);
  return { mint, multiplier, newMultiplier, effectiveTs, effective: at >= effectiveTs ? newMultiplier : multiplier, slot: res.context.slot };
}

// ---- settlement fallback: real onchain xStock trades on Solana mainnet ----
import { lastCloseBefore, median, type PricePoint } from "./settle";

const GT = "https://api.geckoterminal.com/api/v2/networks/solana";
type Candle = [number, number, number, number, number, number];

async function gt<T>(url: string): Promise<T> {
  for (let i = 0; i < 8; i++) {
    const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (r.status === 429) { await new Promise((s) => setTimeout(s, Math.min(5000 * (i + 1), 20_000))); continue; }
    if (!r.ok) throw new Error(`geckoterminal ${r.status}`);
    return (await r.json()) as T;
  }
  throw new Error("geckoterminal rate limited");
}

/** The two deepest USDC quoted pools of an xStock on mainnet. */
export async function xStockUsdcPools(mint: string): Promise<{ address: string; dex: string }[]> {
  const j = await gt<{ data: { attributes: { address: string; name: string; reserve_in_usd: string }; relationships: { dex: { data: { id: string } }; quote_token: { data: { id: string } }; base_token: { data: { id: string } } } }[] }>(
    `${GT}/tokens/${mint}/pools?page=1&sort=h24_volume_usd_desc`,
  );
  const USDC = "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  return j.data
    .filter((p) => (p.relationships.quote_token.data.id === USDC || p.relationships.base_token.data.id === USDC) && Number(p.attributes.reserve_in_usd) > 5_000)
    .sort((a, b) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd))
    .slice(0, 2)
    .map((p) => ({ address: p.attributes.address, dex: p.relationships.dex.data.id }));
}

/** Last traded USD price of the xStock at or before `endTs` (1 minute candles), median across its USDC pools. */
export async function dexSettlement(mint: string, endTs: number): Promise<PricePoint | null> {
  const pools = await xStockUsdcPools(mint);
  const hits: { price: number; ts: number; pool: string }[] = [];
  for (const p of pools) {
    const j = await gt<{ data: { attributes: { ohlcv_list: Candle[] } } }>(`${GT}/pools/${p.address}/ohlcv/minute?aggregate=1&limit=60&before_timestamp=${endTs}&token=${mint}&currency=usd`);
    const c = lastCloseBefore(j.data.attributes.ohlcv_list, endTs);
    if (c) hits.push({ ...c, pool: `${p.dex}:${p.address}` });
  }
  if (!hits.length) return null;
  return {
    price: median(hits.map((h) => h.price)),
    observedAt: Math.min(...hits.map((h) => h.ts)),
    source: "xstock-dex-mainnet",
    ref: hits.map((h) => `${h.pool}@${h.ts}=${h.price.toFixed(4)}`).join(" "),
  };
}

/** Pyth print as a settlement point (first publish at or after the end). */
export async function pythPoint(feedId: string, endTs: number): Promise<PricePoint | null> {
  const p = await pythSettlement(feedId, endTs);
  return p ? { price: p.price, observedAt: p.publishTime, source: p.source, ref: p.ref } : null;
}
