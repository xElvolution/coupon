import { NextRequest, NextResponse } from "next/server";
import { specBySymbol } from "@/lib/perps/markets";
import { CRYPTO } from "@/lib/crypto-list";
import { MARKETS } from "@/lib/markets";

export const dynamic = "force-dynamic";

/** Real spot candles (xStock or crypto) from the highest volume Solana pool on GeckoTerminal, cached a minute. */
const TF: Record<string, { unit: "minute" | "hour" | "day"; agg: number }> = {
  "15m": { unit: "minute", agg: 15 }, "1h": { unit: "hour", agg: 1 }, "4h": { unit: "hour", agg: 4 }, "1D": { unit: "day", agg: 1 },
};
/** crypto shown before a perp lists it: wrapped on Solana */
const WATCH: Record<string, { symbol: string; mint: string }> = {
  BTC: { symbol: "BTC", mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij" },
  ETH: { symbol: "ETH", mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs" },
};
const pools = new Map<string, string>();
const cache = new Map<string, { at: number; v: unknown }>();

/** GeckoTerminal allows about 30 calls a minute: one retry after a short pause on a throttle */
async function gecko(url: string) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(url, { headers: { accept: "application/json" } });
    if (r.status === 429 && i === 0) { await new Promise((res) => setTimeout(res, 1500)); continue; }
    if (!r.ok) throw new Error(`GeckoTerminal ${r.status}`);
    return r.json();
  }
  throw new Error("GeckoTerminal throttled");
}

export async function GET(req: NextRequest) {
  const sym = req.nextUrl.searchParams.get("symbol") ?? "";
  const tf = req.nextUrl.searchParams.get("tf") ?? "1h";
  const coin = CRYPTO.find((c) => c.symbol === sym);
  const stock = MARKETS.find((m) => m.x === sym);
  const spec = specBySymbol(sym) ?? WATCH[sym] ?? (coin ? { symbol: coin.symbol, mint: coin.mint } : stock ? { symbol: stock.x, mint: stock.mint } : undefined);
  const t = TF[tf];
  if (!spec || !t) return NextResponse.json({ error: "bad params" }, { status: 400 });
  const ck = `${spec.symbol}:${tf}`;
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.at < 60_000) return NextResponse.json(hit.v);
  try {
    let pool = pools.get(spec.mint);
    if (!pool) {
      const j = (await gecko(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${spec.mint}/pools?page=1&sort=h24_volume_usd_desc`)) as { data: { attributes: { address: string } }[] };
      pool = j.data[0]?.attributes.address;
      if (!pool) throw new Error("no pool");
      pools.set(spec.mint, pool);
    }
    const j = (await gecko(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/${t.unit}?aggregate=${t.agg}&limit=120&token=${spec.mint}&currency=usd`)) as { data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } };
    const rows = [...j.data.attributes.ohlcv_list].reverse();
    const v = { symbol: spec.symbol, tf, pool, source: "GeckoTerminal", candles: rows.map(([ts, o, h, l, c, vol]) => ({ ts, open: o, high: h, low: l, close: c, volume: vol })) };
    cache.set(ck, { at: Date.now(), v });
    return NextResponse.json(v);
  } catch (e) {
    if (hit) return NextResponse.json(hit.v);
    // the chart shows its own "no candles right now" state; an empty list is not a server fault
    return NextResponse.json({ symbol: spec.symbol, tf, source: "GeckoTerminal", candles: [], error: String(e).slice(0, 160) }, { headers: { "Cache-Control": "no-store" } });
  }
}
