import { NextRequest, NextResponse } from "next/server";
import { MARKETS } from "@/lib/markets";
import { CRYPTO } from "@/lib/crypto-list";
import { PERP_SPECS } from "@/lib/perps/markets";
import { PREIPO } from "@/lib/studio/preipo";

export const dynamic = "force-dynamic";

/** Asset facts for the pair page: CoinGecko (market data, supply, ATH/ATL, about) plus GeckoTerminal (holders). Cached 10 minutes. */
const WATCH: Record<string, string> = { BTC: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", ETH: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs" };
function mintOf(sym: string): string | null {
  const s = sym.toLowerCase();
  return MARKETS.find((m) => m.x.toLowerCase() === s)?.mint
    ?? CRYPTO.find((c) => c.symbol.toLowerCase() === s)?.mint
    ?? PERP_SPECS.find((p) => p.symbol.toLowerCase() === s)?.mint
    ?? PREIPO.find((p) => p.symbol.toLowerCase() === s)?.mint
    ?? WATCH[sym.toUpperCase()] ?? null;
}
const cache = new Map<string, { at: number; v: unknown }>();
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x !== "" && Number.isFinite(Number(x)) ? Number(x) : null);

async function j(url: string) {
  const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r.json();
}

export async function GET(req: NextRequest) {
  const sym = req.nextUrl.searchParams.get("symbol") ?? "";
  const mint = mintOf(sym);
  if (!mint) return NextResponse.json({ error: "unknown symbol" }, { status: 400 });
  const hit = cache.get(mint);
  if (hit && Date.now() - hit.at < 600_000) return NextResponse.json(hit.v);
  const [cg, gt] = await Promise.allSettled([
    j(`https://api.coingecko.com/api/v3/coins/solana/contract/${mint}`),
    j(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/info`),
  ]);
  const c = cg.status === "fulfilled" ? cg.value : null;
  const g = gt.status === "fulfilled" ? gt.value?.data?.attributes : null;
  const md = c?.market_data ?? {};
  const usd = (o: unknown) => num((o as Record<string, unknown> | undefined)?.usd);
  const date = (o: unknown) => ((o as Record<string, unknown> | undefined)?.usd as string | undefined) ?? null;
  const desc = (c?.description?.en as string | undefined)?.replace(/<[^>]+>/g, "").trim() || (g?.description as string | undefined)?.trim() || null;
  const v = {
    symbol: sym, mint,
    source: [c ? "CoinGecko" : null, g ? "GeckoTerminal" : null].filter(Boolean).join(" + ") || null,
    marketCap: usd(md.market_cap) || null,
    fdv: usd(md.fully_diluted_valuation) || null,
    volume24h: usd(md.total_volume),
    high24h: usd(md.high_24h), low24h: usd(md.low_24h),
    circulating: num(md.circulating_supply) || null, total: num(md.total_supply) || null, max: num(md.max_supply) || null,
    ath: usd(md.ath), athDate: date(md.ath_date), atl: usd(md.atl), atlDate: date(md.atl_date),
    holders: num(g?.holders?.count) ?? null,
    about: desc ? desc.slice(0, 900) : null,
    website: (c?.links?.homepage as string[] | undefined)?.find((x) => !!x) ?? (g?.websites as string[] | undefined)?.[0] ?? null,
    x: (c?.links?.twitter_screen_name as string | undefined) || (g?.twitter_handle as string | undefined) || null,
  };
  if (c || g) cache.set(mint, { at: Date.now(), v });
  else if (hit) return NextResponse.json(hit.v);
  return NextResponse.json(v, { headers: { "Cache-Control": "s-maxage=300, stale-while-revalidate=600" } });
}
