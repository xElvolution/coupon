// Prints the copy-trading leader table from the coupon_perps indexer. bun --conditions=react-server scripts/copy-index.ts
import { getLeaders } from "../src/lib/copy/server";
const v = await getLeaders(0);
console.log({ scannedTxs: v.scannedTxs, pending: v.pendingTxs, since: new Date(v.since * 1000).toISOString(), leaders: v.leaders.length, building: v.building.length, error: v.error });
for (const l of v.leaders.slice(0, 10)) console.log(l.wallet.slice(0, 6), "pnl30", l.pnl30.toFixed(2), "roi", l.roi30?.toFixed(3), "mdd", l.maxDrawdown30?.toFixed(3), "trips", l.trips30, "win", l.winRate30?.toFixed(2), "days", l.days, l.markets.join(","));
for (const b of v.building.slice(0, 10)) console.log("building", b.wallet.slice(0, 6), b.trips, b.days);
