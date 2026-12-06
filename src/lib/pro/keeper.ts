// Keeper for coupon_lend and coupon_desk. One pass:
//  - moves each lend market's risk price toward its pools (poke) when it is older than 15 minutes
//  - for every loan: claims coupon income into the escrow (harvest), sells it through the share and
//    coupon pools to repay the debt (sell_income), and liquidates loans whose health is below 1
//    when the keeper holds USDC for it
//  - for every open order: fills limit orders whose price has crossed (sized down to what the pool
//    can take at the limit, never under 1% of the order), and fills TWAP and recurring slices that
//    are due with a 1% price guard. Each slice is sent together with a poke of the lend market, whose
//    Pyth bounded risk price is the on-chain reference the program holds every slice to (3%).
// Every action is simulated first; nothing is sent when the simulation fails. Harvest, sell_income,
// limit fills and liquidation are permissionless, so any key can run this; unguarded TWAP and
// recurring slices need the desk's configured keeper.
import { Connection, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { CouponVault, swapOut, type Deployment, type MarketDeployment } from "../vault/sdk";
import { DeskClient, LendClient, OrderKind, OrderSide, OrderStatus, loanDebt, parseLendMarket, projectIndex, PRO_ERRORS, type Order } from "./sdk";
import type { ProDeploymentFull } from "./deployment";
import { loadAlts, sendV0, simulateV0 } from "./tx";

export type KeeperRow = { action: string; market?: string; target?: string; sig?: string; skipped?: string; error?: string };
export type KeeperOptions = { send: boolean; pokeAfterSecs?: number; guardBps?: number; log?: (r: KeeperRow) => void };

const bal = (d: Buffer | undefined | null) => (d && d.length >= 72 ? d.readBigUInt64LE(64) : 0n);

/** largest input (binary search) whose pool output still meets the order's limit price */
export function limitFillSize(o: Pick<Order, "side" | "remaining" | "limitPx"> & { totalIn?: bigint }, resTok: bigint, resUsdc: bigint) {
  const ok = (amt: bigint) => {
    if (amt <= 0n) return false;
    if (o.side === OrderSide.Buy) {
      const out = swapOut(amt, resUsdc, resTok);
      return out > 0n && out >= (amt * 100_000_000n) / o.limitPx;
    }
    const out = swapOut(amt, resTok, resUsdc);
    return out > 0n && out >= (amt * o.limitPx) / 100_000_000n;
  };
  if (ok(o.remaining)) return o.remaining;
  let lo = 0n, hi = o.remaining;
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  // the program refuses fills under 1% of the order (dust slicing); below that wait for depth
  const floor = o.totalIn !== undefined ? (o.totalIn / 100n > 1n ? o.totalIn / 100n : 1n) : 1n;
  const need = floor < o.remaining ? floor : o.remaining;
  const min = 1_000_000n;
  return lo >= need && (lo >= min || lo * 100n >= o.remaining) ? lo : 0n;
}

export async function runProKeeper(conn: Connection, vdep: Deployment, pdep: ProDeploymentFull, keeper: Keypair | null, opt: KeeperOptions) {
  const rows: KeeperRow[] = [];
  const push = (r: KeeperRow) => { rows.push(r); opt.log?.(r); };
  const v = new CouponVault(vdep);
  const lend = new LendClient(v, pdep.lend);
  const desk = new DeskClient(v, pdep.desk);
  const signer = keeper?.publicKey ?? new PublicKey(pdep.keeper);
  const now = Math.floor(Date.now() / 1000);
  const markets = vdep.markets.filter((m) => pdep.lendMarkets.includes(m.symbol));
  const byVm = new Map<string, MarketDeployment>(vdep.markets.filter((m) => m.lpMint || m.pLpMint).map((m) => [v.keys(m).market.toBase58(), m]));
  const byLm = new Map<string, MarketDeployment>(markets.map((m) => [lend.market(v.keys(m).d).toBase58(), m]));

  async function act(action: string, m: MarketDeployment, target: string, ixs: TransactionInstruction[], quiet = [50]) {
    const alts = await loadAlts(conn, [pdep.alts[m.symbol]]);
    const err = await simulateV0(conn, ixs, signer, alts);
    if (err) {
      if (err.code !== undefined && quiet.includes(err.code)) return false;
      push({ action, market: m.symbol, target, error: err.code !== undefined ? `${err.code} ${PRO_ERRORS[err.code] ?? ""}`.trim() : err.message.split("\n")[0] });
      return false;
    }
    if (!opt.send || !keeper) { push({ action, market: m.symbol, target, skipped: "would send (no keeper key)" }); return true; }
    try {
      const sig = await sendV0(conn, ixs, keeper, [], alts);
      push({ action, market: m.symbol, target, sig });
      return true;
    } catch (e) {
      push({ action, market: m.symbol, target, error: String(e).split("\n")[0].slice(0, 200) });
      return false;
    }
  }

  // ---------- lending ----------
  const cfg = await lend.readConfig(conn);
  if (cfg) {
    const lms = await lend.readMarkets(conn, markets);
    for (const { m, market } of lms) {
      if (market && now - market.riskTs > (opt.pokeAfterSecs ?? 900)) await act("poke", m, market.address.toBase58(), [lend.poke(signer, m)]);
    }
    const loans = await lend.readLoans(conn);
    const index = projectIndex(cfg.config, cfg.cash, now);
    const keeperUsdc = keeper ? bal((await conn.getAccountInfo(v.ata(v.usdc, keeper.publicKey)))?.data) : 0n;
    for (const l of loans) {
      const m = byLm.get(l.market.toBase58());
      if (!m || l.collateral === 0n) continue;
      const k = lend.loanKeys(m, l.owner);
      const who = l.owner.toBase58();
      await act("harvest", m, who, [lend.harvest(signer, m, l.owner)]);
      const [escP, escD] = await conn.getMultipleAccountsInfo([k.escP, k.escD]);
      if (bal(escP?.data) > 0n) await act("sell_income shares", m, who, [lend.sellIncome(signer, m, l.owner, "p")]);
      if (bal(escD?.data) > l.collateral) await act("sell_income coupons", m, who, [lend.sellIncome(signer, m, l.owner, "d")]);
      const info = await conn.getAccountInfo(k.lmarket);
      if (!info) continue;
      const lm = parseLendMarket(k.lmarket, info.data);
      const debt = loanDebt(l, index);
      const value = (l.collateral * lm.riskD) / 100_000_000n;
      if (debt > 0n && value * BigInt(lm.liqBps) < debt * 10_000n) {
        if (keeperUsdc === 0n) { push({ action: "liquidate", market: m.symbol, target: who, skipped: "health below 1, keeper holds no USDC" }); continue; }
        const pay = debt < keeperUsdc ? debt : keeperUsdc;
        await act("liquidate", m, who, lend.liquidate(signer, m, l.owner, pay), []);
      }
    }
  }

  // ---------- orders ----------
  const orders = (await desk.readOrders(conn)).filter((o) => o.status === OrderStatus.Open && o.remaining > 0n);
  for (const o of orders) {
    const m = byVm.get(o.vmarket.toBase58());
    if (!m) continue;
    if (o.expires !== 0 && now >= o.expires) continue;
    if (now < o.nextAt) continue;
    const side = o.isD ? "d" : "p";
    const t = v.side(m, side);
    const [rt, ru] = await conn.getMultipleAccountsInfo([v.ata(t.mint, t.pool), v.ata(v.usdc, t.pool)]);
    const resTok = bal(rt?.data), resUsdc = bal(ru?.data);
    if (resTok === 0n || resUsdc === 0n) continue;
    const label = `${o.owner.toBase58().slice(0, 6)} #${o.id}`;
    if (o.kind === OrderKind.Limit) {
      const amt = limitFillSize(o, resTok, resUsdc);
      if (amt === 0n) continue;
      await act(`fill limit ${o.side === OrderSide.Buy ? "buy" : "sell"} ${side === "d" ? "coupons" : "shares"}`, m, label, [desk.fill(signer, m, o, amt, 0n)], [11, 40, 51]);
    } else {
      if (keeper && o.limitPx === 0n && keeper.publicKey.toBase58() !== pdep.keeper) continue;
      const left = BigInt(Math.max(1, o.slices - o.filled));
      const slice = o.remaining / left;
      const quote = o.side === OrderSide.Buy ? swapOut(slice, resUsdc, resTok) : swapOut(slice, resTok, resUsdc);
      const minOut = (quote * BigInt(10_000 - (opt.guardBps ?? 100))) / 10_000n;
      if (minOut === 0n) continue;
      await act(`fill ${o.kind === OrderKind.Twap ? "TWAP" : "recurring"} slice ${o.filled + 1}/${o.slices}`, m, label, [lend.poke(signer, m), desk.fill(signer, m, o, 0n, minOut, lend.pid)], [40, 51]);
    }
  }
  return rows;
}
