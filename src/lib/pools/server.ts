// Server side reads for Pools, Farms and Earn vaults: live account state plus history parsed from
// program logs (swaps, adds, removes, sweeps, harvests). Every number here comes from chain data;
// anything without history is returned as null so the UI can show a zero or an empty state instead of a guess.
import { Connection, PublicKey, type ConfirmedSignatureInfo } from "@solana/web3.js";
import { CouponVault } from "../vault/sdk";
import { DEPLOYMENT, RPC_URL } from "../vault/deployment";
import { FARM_DEPLOYMENT } from "../farm/deployment";
import { FarmClient, readFarm, readVault, readStake, pendingOf } from "../farm/sdk";
import { withRetry } from "../farm/revenue";
import { poolDefs, parsePoolLogs, parseFarmLogs, parseVaultLogs, harvestCycle, priceOf, tvlOf, lpValue, type PoolDef, type Reserves } from "./core";

export type Activity = { kind: string; user: string; token: number; usdc: number; lp?: number; sig: string; ts: number };
export type PoolStat = {
  id: string; reserves: { token: string; usdc: string; supply: string }; price: number | null; tvl: number; lpValue: number | null;
  vol24h: number | null; fees24h: number | null; swaps24h: number; vol7d: number | null; feeApr: number | null; lastTs: number | null;
};
export type FarmStat = {
  id: string; farm: string; totalStaked: string; stakedUsd: number; swept: number; claimed: number; sweeps: number; lastSweepTs: number;
  bySource: number[]; history: { ts: number; usdc: number; source: number; sig: string }[]; reward30d: number | null; rewardApr: number | null;
};
export type VaultStat = {
  id: string; vault: string; totalLp: number; totalShares: number; tvl: number; sharePrice: number | null; feeBps: number; harvests: number;
  harvestedUsdc: number; points: { ts: number; sp: number; usdc: number; sig: string }[]; apy: number | null; createdTs: number;
};
export type PoolsData = { at: number; pools: PoolStat[]; farms: FarmStat[]; vaults: VaultStat[]; partial?: boolean };

const DAY = 86400;
const conn = () => new Connection(process.env.KEEPER_RPC || RPC_URL, "confirmed");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sigsOf(c: Connection, addr: PublicKey, limit: number) {
  return withRetry(() => c.getSignaturesForAddress(addr, { limit }, "confirmed"));
}
const txCache = new Map<string, { logs: string[]; ts: number }>();
async function logsOf(c: Connection, sigs: ConfirmedSignatureInfo[]) {
  const need = sigs.filter((s) => !s.err && !txCache.has(s.signature)).map((s) => s.signature);
  for (let i = 0; i < need.length; i += 5) {
    const txs = await withRetry(() => c.getTransactions(need.slice(i, i + 5), { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
    txs.forEach((t, j) => txCache.set(need[i + j], { logs: t?.meta?.logMessages ?? [], ts: t?.blockTime ?? 0 }));
    if (i + 5 < need.length) await sleep(250);
  }
  return sigs.filter((s) => !s.err).map((s) => ({ sig: s.signature, ...(txCache.get(s.signature) ?? { logs: [], ts: s.blockTime ?? 0 }) }));
}

export async function loadPoolsData(): Promise<PoolsData> {
  if (!DEPLOYMENT || !FARM_DEPLOYMENT) return { at: Date.now(), pools: [], farms: [], vaults: [] };
  const c = conn();
  const vault = new CouponVault(DEPLOYMENT);
  const fc = new FarmClient(vault, FARM_DEPLOYMENT);
  const defs = poolDefs(vault);
  const now = Math.floor(Date.now() / 1000);

  // live state: reserves + farm + vault accounts in two RPC calls
  const keys = defs.flatMap((p) => { const k = fc.keys(p); return [new PublicKey(p.poolToken), new PublicKey(p.poolUsdc), new PublicKey(p.lp), k.farm, k.vault, fc.stake(k.farm, k.vault)]; });
  const infos: (Buffer | null)[] = [];
  for (let i = 0; i < keys.length; i += 100) infos.push(...(await withRetry(() => c.getMultipleAccountsInfo(keys.slice(i, i + 100), "confirmed"))).map((a) => (a ? Buffer.from(a.data) : null)));
  const R: Record<string, Reserves> = {};
  defs.forEach((p, i) => {
    const [t, u, lp] = infos.slice(i * 6, i * 6 + 3);
    R[p.id] = { token: t ? t.readBigUInt64LE(64) : 0n, usdc: u ? u.readBigUInt64LE(64) : 0n, supply: lp ? lp.readBigUInt64LE(36) : 0n };
  });

  const pools: PoolStat[] = [], farms: FarmStat[] = [], vaults: VaultStat[] = [];
  let partial = false;
  for (const [i, p] of defs.entries()) {
    const r = R[p.id];
    const tvl = tvlOf(r);
    // volume: only transactions of the last 7 days are fetched (signatures carry block times)
    let v24: number | null = null, v7: number | null = null, n24 = 0, lastTs: number | null = null;
    try {
      const sigs = await sigsOf(c, new PublicKey(p.poolUsdc), 100);
      lastTs = sigs.find((x) => !x.err)?.blockTime ?? null;
      const recent = sigs.filter((x) => (x.blockTime ?? 0) >= now - 7 * DAY);
      const complete = sigs.length < 100 || (sigs[sigs.length - 1].blockTime ?? 0) < now - 7 * DAY;
      const swaps = (await logsOf(c, recent)).flatMap((t) => parsePoolLogs(t.logs, p.mint).filter((e) => e.kind === "buy" || e.kind === "sell").map((e) => ({ ...e, ts: t.ts })));
      if (complete) {
        v24 = swaps.filter((a) => a.ts >= now - DAY).reduce((t, a) => t + a.usdc, 0);
        v7 = swaps.reduce((t, a) => t + a.usdc, 0);
      }
      n24 = swaps.filter((a) => a.ts >= now - DAY).length;
    } catch { partial = true; }
    pools.push({
      id: p.id, reserves: { token: String(r.token), usdc: String(r.usdc), supply: String(r.supply) }, price: priceOf(r), tvl, lpValue: lpValue(r),
      vol24h: v24, fees24h: v24 == null ? null : v24 * 0.003, swaps24h: n24, vol7d: v7,
      // fee APR from realised 7 day swap fees; 0 when the window is complete and had no swaps
      feeApr: v7 != null && tvl > 0 ? ((v7 * 0.003) / tvl) * (365 / 7) : v7 === 0 ? 0 : null,
      lastTs,
    });

    const fRaw = infos[i * 6 + 3], vRaw = infos[i * 6 + 4], vsRaw = infos[i * 6 + 5];
    const farm = fRaw ? readFarm(fRaw) : null;
    if (farm) {
      const k = fc.keys(p);
      const fl = farm.sweeps ? await logsOf(c, await sigsOf(c, k.farm, 100)).catch(() => { partial = true; return []; }) : [];
      const history = fl.flatMap((t) => parseFarmLogs(t.logs).filter((e) => e.kind === "sweep").map((e) => ({ ts: t.ts, usdc: e.amount, source: e.source ?? 0, sig: t.sig })));
      const lv = lpValue(r) ?? 0;
      const stakedUsd = (Number(farm.totalStaked) / 1e8) * lv;
      const r30 = history.filter((h) => h.ts >= now - 30 * DAY).reduce((s, h) => s + h.usdc, 0);
      farms.push({
        id: p.id, farm: k.farm.toBase58(), totalStaked: String(farm.totalStaked), stakedUsd, swept: Number(farm.totalSwept) / 1e6, claimed: Number(farm.totalClaimed) / 1e6,
        sweeps: farm.sweeps, lastSweepTs: farm.lastSweepTs, bySource: farm.bySource.map((b) => Number(b) / 1e6), history,
        reward30d: history.length ? r30 : null,
        // realised: USDC actually distributed over the trailing 30 days against the value staked now
        rewardApr: history.length && stakedUsd > 0 && r30 > 0 ? (r30 / stakedUsd) * (365 / 30) : null,
      });
      const v = vRaw ? readVault(vRaw) : null;
      if (v) {
        const vs = vsRaw ? readStake(vsRaw) : null;
        const vl = v.harvests ? await logsOf(c, await sigsOf(c, k.vault, 100)).catch(() => { partial = true; return []; }) : [];
        const points = vl.flatMap((t) => parseVaultLogs(t.logs).filter((e) => e.kind === "harvest" && e.totalShares > 0).map((e) => ({ ts: t.ts, sp: e.totalLp / e.totalShares, usdc: e.usdc, sig: t.sig }))).reverse();
        const totalLp = Number(v.totalLp) / 1e8, totalShares = Number(v.totalShares) / 1e8;
        const sp = totalShares > 0 ? totalLp / totalShares : null;
        let apy: number | null = null;
        if (totalShares > 0 && points.length >= 1) {
          // realised from the current share-price cycle only (a full withdrawal restarts at 1.00)
          const cycle = harvestCycle(points, v.createdTs).current;
          const last = cycle.rows[cycle.rows.length - 1];
          const days = last ? (last.ts - cycle.startTs) / DAY : 0;
          if (last && days >= 1 && last.after > 1) apy = Math.pow(last.after / 1, 365 / days) - 1;
        }
        vaults.push({
          id: p.id, vault: k.vault.toBase58(), totalLp, totalShares, tvl: totalLp * lv + (vs ? Number(pendingOf(vs, farm)) / 1e6 : 0) + Number(v.idleUsdc) / 1e6, sharePrice: sp, feeBps: v.feeBps,
          harvests: v.harvests, harvestedUsdc: Number(v.harvestedUsdc) / 1e6, points, apy, createdTs: v.createdTs,
        });
      }
    }
  }
  return { at: Date.now(), pools, farms, vaults, partial };
}

/** recent swaps, adds and removes of one pool (detail page) */
export async function poolActivity(id: string): Promise<Activity[]> {
  if (!DEPLOYMENT) return [];
  const p = poolDefs(new CouponVault(DEPLOYMENT)).find((d) => d.id === id);
  if (!p) return [];
  const c = conn();
  const txs = await logsOf(c, await sigsOf(c, new PublicKey(p.poolUsdc), 20));
  return txs.flatMap((t) => parsePoolLogs(t.logs, p.mint).map((e) => ({ ...e, sig: t.sig, ts: t.ts })));
}

let cache: { at: number; data: PoolsData } | null = null; // a partial read (RPC throttling) is cached only briefly
let inflight: Promise<PoolsData> | null = null;
/** 60 s fresh, then served stale while one refresh runs */
export async function getPoolsData(): Promise<PoolsData> {
  const fresh = cache && Date.now() - cache.at < (cache.data.partial ? 10_000 : 60_000);
  if (fresh) return cache!.data;
  inflight ??= loadPoolsData().then((d) => { cache = { at: Date.now(), data: d }; return d; }).finally(() => { inflight = null; });
  return cache ? cache.data : inflight;
}

/** an owner's add / remove history across pools, for fees earned (LP growth vs deposit) */
export async function ownerLiquidity(owner: string) {
  if (!DEPLOYMENT) return {};
  const c = conn();
  const defs = poolDefs(new CouponVault(DEPLOYMENT));
  const txs = await logsOf(c, await sigsOf(c, new PublicKey(owner), 200));
  const out: Record<string, { adds: Activity[]; removes: Activity[] }> = {};
  for (const p of defs) {
    for (const t of txs) for (const e of parsePoolLogs(t.logs, p.mint)) {
      if (e.user !== owner || (e.kind !== "add" && e.kind !== "remove")) continue;
      const o = (out[p.id] ??= { adds: [], removes: [] });
      (e.kind === "add" ? o.adds : o.removes).push({ ...e, sig: t.sig, ts: t.ts });
    }
  }
  return out;
}
export type { PoolDef };
