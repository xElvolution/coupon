/**
 * Order pass of the perps keeper, shared by scripts/perps-keeper.ts (watch) and the /api/pro/keeper
 * cron route. For every open order, against the verified Pyth print the program will read:
 *   - prunes protection orders whose position closed or was replaced (rent back to the owner)
 *   - moves trailing stop high water marks (update_trail, favourable direction only)
 *   - executes triggered orders, passing the position's other protection orders so a fill that
 *     empties the position cancels them in the same transaction (one cancels the other)
 * Liquidations pass the position's protection orders for the same reason (see liquidationOrders).
 */
import { Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { ORDER_KIND, ORDER_KIND_NAME, TOKEN_2022, decodePrice, type ConfigState, type OrderState, type PerpsClient, type PositionState } from "./sdk";
import { isStale, protectionOf, siblingsOf, trackedHwm, wouldTrigger } from "./orders";

export type PerpsKeeperRow = { action: string; market: string; owner: string; nonce: string; sig?: string; error?: string };
type Send = (ixs: TransactionInstruction[]) => Promise<string>;
type MarketRef = { symbol: string; market: string; priceAccount: string };

/** at most this many sibling accounts ride along on one fill (keeps the transaction small) */
const MAX_SIBLINGS = 8;
/** a trailing mark is moved when the new print improves it by at least this many bps (saves transactions) */
const TRAIL_STEP_BPS = 5n;

export async function runPerpsOrders(conn: Connection, client: PerpsClient, cfg: ConfigState, markets: MarketRef[], usdc: PublicKey, executor: PublicKey, send: Send, log?: (r: PerpsKeeperRow) => void) {
  const rows: PerpsKeeperRow[] = [];
  const push = (r: PerpsKeeperRow) => { rows.push(r); log?.(r); };
  const infos = await conn.getMultipleAccountsInfo(markets.map((m) => new PublicKey(m.priceAccount)));
  const now = Math.floor(Date.now() / 1000);
  const print = new Map<string, { mid: bigint; conf: bigint }>();
  markets.forEach((m, i) => {
    const p = decodePrice(infos[i]);
    if (p && now - p.publishTime <= cfg.params.maxAge) print.set(m.market, { mid: BigInt(Math.round(p.price * 1e6)), conf: BigInt(Math.round(p.conf * 1e6)) });
  });
  const ref = new Map(markets.map((m) => [m.market, m]));
  const [orders, positions] = await Promise.all([client.fetchOrders(conn), client.fetchAllPositions(conn)]);
  const posOf = (o: OrderState) => positions.find((p) => p.side === o.side && p.owner.equals(o.owner) && p.market.equals(o.market));
  const done = new Set<string>();
  for (const o of orders) {
    if (done.has(o.address.toBase58())) continue;
    const m = ref.get(o.market.toBase58());
    if (!m) continue;
    const base = { market: m.symbol, owner: o.owner.toBase58(), nonce: o.nonce.toString() };
    const run = async (action: string, ixs: TransactionInstruction[]) => {
      try { push({ ...base, action, sig: await send(ixs) }); return true; } catch (e) { push({ ...base, action, error: String(e).slice(0, 180) }); return false; }
    };
    const pos = posOf(o);
    if (isStale(o, pos)) {
      await run("prune stale order", [client.pruneOrder(executor, o)]);
      continue;
    }
    const px = print.get(m.market);
    if (!px) continue;
    if (wouldTrigger(o, px.mid, px.conf)) {
      const sib = siblingsOf(o, orders).slice(0, MAX_SIBLINGS);
      const ownerUsdc = getAssociatedTokenAddressSync(usdc, o.owner, true, TOKEN_2022);
      const ok = await run(`fill ${ORDER_KIND_NAME[o.kind] ?? "order"}`, [client.executeOrder(executor, o, new PublicKey(m.priceAccount), usdc, ownerUsdc, sib)]);
      if (ok && pos && (o.kind !== ORDER_KIND.LIMIT && (o.size === 0n || o.size >= pos.size))) sib.forEach((s) => done.add(s.toBase58()));
      continue;
    }
    if (o.kind === ORDER_KIND.TRAILING_STOP) {
      const next = trackedHwm(o, px.mid);
      const moved = o.hwm === 0n ? next !== 0n : next !== o.hwm && ((next > o.hwm ? next - o.hwm : o.hwm - next) * 10_000n) / o.hwm >= TRAIL_STEP_BPS;
      if (moved) await run("move trailing stop", [client.updateTrail(executor, o, new PublicKey(m.priceAccount))]);
    }
  }
  return rows;
}

/** protection orders to cancel alongside a liquidation */
export const liquidationOrders = (pos: PositionState, orders: OrderState[]) => protectionOf(pos, orders).slice(0, MAX_SIBLINGS).map((o) => o.address);
