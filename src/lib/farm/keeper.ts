// Farm + Earn keeper, run by the daily cron (/api/keeper) and scripts/farms-keeper.ts.
//  1. sweep: measure perps trading and liquidation fees since the last sweep from chain logs and
//     route exactly that USDC from the treasury into farms with stake, pro rata to staked value.
//  2. harvest: every Earn vault whose farm stake has pending USDC is harvested (claim, zap, restake)
//     by the vault keeper (or the admin), with min_lp from an off chain zap quote less 2%, so a
//     sandwiched pool makes the harvest revert instead of compounding at a bad price.
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import { CouponVault, type Deployment } from "../vault/sdk";
import perps from "../perps/registry.devnet.json";
import { poolDefs, lpValue, type Reserves } from "../pools/core";
import { FarmClient, readFarm, readStake, readVault, pendingOf, harvestMinLp, type FarmDeployment } from "./sdk";
import { measurePerpsRevenue, withRetry } from "./revenue";

export type FarmKeeperRow = { step: string; pool?: string; usdc?: number; sig?: string; skipped?: string };

export async function runFarmKeeper(conn: Connection, dep: Deployment, fdep: FarmDeployment, admin: Keypair | null, opts: { maxDays?: number; keeper?: Keypair | null } = {}): Promise<FarmKeeperRow[]> {
  const rows: FarmKeeperRow[] = [];
  const vault = new CouponVault(dep);
  const fc = new FarmClient(vault, fdep);
  const defs = poolDefs(vault).filter((p) => fdep.farms.includes(p.id));
  const keys = defs.flatMap((p) => { const k = fc.keys(p); return [k.farm, fc.stake(k.farm, k.vault), new PublicKey(p.poolToken), new PublicKey(p.poolUsdc), new PublicKey(p.lp)]; });
  const infos = (await withRetry(() => conn.getMultipleAccountsInfo(keys, "confirmed"))).map((a) => (a ? Buffer.from(a.data) : null));
  const st = defs.map((p, i) => {
    const [f, vs, t, u, lp] = infos.slice(i * 5, i * 5 + 5);
    const r: Reserves = { token: t ? t.readBigUInt64LE(64) : 0n, usdc: u ? u.readBigUInt64LE(64) : 0n, supply: lp ? lp.readBigUInt64LE(36) : 0n };
    const farm = f ? readFarm(f) : null;
    return { p, farm, vaultStake: vs ? readStake(vs) : null, stakedUsd: farm ? (Number(farm.totalStaked) / 1e8) * (lpValue(r) ?? 0) : 0 };
  });
  const send = async (ixs: TransactionInstruction[], signer = admin!) => withRetry(() => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [signer], { commitment: "confirmed" }));
  // harvests are signed by the dedicated keeper key when one is configured (set on chain with set_keeper)
  const harvester = opts.keeper ?? admin;

  // 1. sweep measured revenue
  const now = Math.floor(Date.now() / 1000);
  const last = Math.max(0, ...st.map((s) => s.farm?.lastSweepTs ?? 0));
  const from = Math.max(last + 1, now - (opts.maxDays ?? 7) * 86400);
  const live = st.filter((s) => s.farm && s.farm.totalStaked > 0n && s.stakedUsd > 0);
  const rev = await measurePerpsRevenue(conn, perps.markets.map((m) => m.market), from, now, 200);
  const total = rev.perpsFees + rev.liquidationFees;
  if (!total) rows.push({ step: "sweep", skipped: `no perps fees since ${new Date(from * 1000).toISOString()}` });
  else if (!live.length) rows.push({ step: "sweep", usdc: total, skipped: "no farm has stake yet; revenue waits for the next run" });
  else {
    const sum = live.reduce((t, s) => t + s.stakedUsd, 0);
    const have = admin ? await conn.getTokenAccountBalance(vault.ata(vault.usdc, admin.publicKey)).then((b) => Number(b.value.amount) / 1e6).catch(() => 0) : 0;
    if (!admin) rows.push({ step: "sweep", usdc: total, skipped: "dry run" });
    else if (have < total) rows.push({ step: "sweep", usdc: total, skipped: `treasury holds ${have} USDC` });
    else for (const s of live) for (const [src, amt] of [[1, rev.perpsFees], [2, rev.liquidationFees]] as const) {
      const raw = BigInt(Math.floor((amt * 1e6 * s.stakedUsd) / sum));
      if (raw <= 0n) continue;
      try { rows.push({ step: `sweep source ${src}`, pool: s.p.id, usdc: Number(raw) / 1e6, sig: await send([fc.sweepIx(admin.publicKey, s.p, raw, src)]) }); }
      catch (e) { rows.push({ step: `sweep source ${src}`, pool: s.p.id, skipped: String((e as Error).message).slice(0, 160) }); }
    }
  }

  // 2. harvest vaults with pending farm USDC (re-read after the sweep)
  for (const s of st) {
    if (!fdep.vaults.includes(s.p.id)) continue;
    const k = fc.keys(s.p);
    const [f, vs, va, t, u, lp] = await withRetry(() => conn.getMultipleAccountsInfo([k.farm, fc.stake(k.farm, k.vault), k.vault, new PublicKey(s.p.poolToken), new PublicKey(s.p.poolUsdc), new PublicKey(s.p.lp)], "confirmed"));
    const farm = f ? readFarm(Buffer.from(f.data)) : null, stake = vs ? readStake(Buffer.from(vs.data)) : null, v = va ? readVault(Buffer.from(va.data)) : null;
    const pending = farm && stake ? pendingOf(stake, farm, Math.floor(Date.now() / 1000)) : 0n;
    if (!v || v.totalShares === 0n || (pending <= 0n && v.idleUsdc < 1_000n)) continue;
    const r: Reserves = { token: t ? Buffer.from(t.data).readBigUInt64LE(64) : 0n, usdc: u ? Buffer.from(u.data).readBigUInt64LE(64) : 0n, supply: lp ? Buffer.from(lp.data).readBigUInt64LE(36) : 0n };
    const minLp = harvestMinLp(pending, v.feeBps, v.idleUsdc, r);
    if (!harvester) { rows.push({ step: "harvest", pool: s.p.id, usdc: Number(pending) / 1e6, skipped: `dry run (min_lp ${minLp})` }); continue; }
    try { rows.push({ step: "harvest", pool: s.p.id, usdc: Number(pending) / 1e6, sig: await send(fc.harvestIx(harvester.publicKey, s.p, new PublicKey(fdep.feeRecipient), minLp), harvester) }); }
    catch (e) { rows.push({ step: "harvest", pool: s.p.id, skipped: String((e as Error).message).slice(0, 160) }); }
  }
  return rows;
}
