import { accrued, entryPrice, funding, liqPrice, pnl, type PositionState } from "@/lib/perps/sdk";
import type { PerpMarketLive, PerpsState } from "@/lib/perps/server";

/** live numbers for one position at the current oracle price */
export function positionView(p: PositionState, m: PerpMarketLive | undefined, s: PerpsState) {
  if (!m || !s.params) return null;
  const px = BigInt(Math.round(m.price * 1e6));
  const idx = accrued({ idxLong: BigInt(m.idxLong), idxShort: BigInt(m.idxShort), longSize: BigInt(Math.round(m.longOi * 1e6)), shortSize: BigInt(Math.round(m.shortOi * 1e6)), lastFundingTs: m.lastFundingTs } as never, Math.floor(Date.now() / 1000), s.params.fundBpsHour);
  const f = funding(p, idx);
  const u = pnl(p, px);
  const size = Number(p.size) / 1e6, coll = Number(p.collateral) / 1e6;
  const eq = coll + Number(u) / 1e6 + Number(f) / 1e6;
  return {
    size, coll, units: Number(p.units) / 1e6, entry: entryPrice(p), mark: m.price,
    pnl: Number(u) / 1e6, funding: Number(f) / 1e6, equity: eq, lev: eq > 0 ? size / eq : Infinity,
    liq: liqPrice(p, f, s.params.maintBps), roe: coll > 0 ? (Number(u) / 1e6 + Number(f) / 1e6) / coll : 0,
  };
}

