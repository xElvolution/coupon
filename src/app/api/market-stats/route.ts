import { NextResponse } from "next/server";
import { PERP_SPECS } from "@/lib/perps/markets";
import { CRYPTO } from "@/lib/crypto-list";

export const dynamic = "force-dynamic";

/**
 * 24h trading volume and token age for the Home tabs (Hot, New), from GeckoTerminal's batched token endpoint
 * (up to 30 mints per call). "Created" is the creation time of each token's deepest pool, the same listing signal
 * GeckoTerminal's own New Pairs uses. Cached 10 minutes; the last good answer is served if the upstream is down.
 */
const WRAPPED = [
  { symbol: "BTC", mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij" },
  { symbol: "ETH", mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs" },
];
const TTL = 600_000;
type Stat = { vol24: number; created: number | null };
let cache: { at: number; stats: Record<string, Stat> } | null = null;
let inflight: Promise<void> | null = null;

async function refresh() {
  const all = [...PERP_SPECS.map((s) => ({ symbol: s.symbol, mint: s.mint })), ...CRYPTO.map((c) => ({ symbol: c.symbol, mint: c.mint })), ...WRAPPED];
  const bySym = new Map<string, string[]>();
  for (const x of all) bySym.set(x.mint, [...(bySym.get(x.mint) ?? []), x.symbol]);
  const mints = [...bySym.keys()];
  const stats = { ...(cache?.stats ?? {}) };
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/${chunk.join(",")}?include=top_pools`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) continue;
    const j = (await r.json()) as { data?: { attributes: { address: string; volume_usd?: { h24?: string } }; relationships?: { top_pools?: { data?: { id: string }[] } } }[]; included?: { id: string; attributes?: { pool_created_at?: string } }[] };
    const pools = new Map((j.included ?? []).map((p) => [p.id, p.attributes?.pool_created_at ?? null]));
    for (const t of j.data ?? []) {
      const vol = Number(t.attributes.volume_usd?.h24 ?? 0);
      const pid = t.relationships?.top_pools?.data?.[0]?.id;
      const made = pid ? pools.get(pid) : null;
      const created = made ? Date.parse(made) : NaN;
      for (const s of bySym.get(t.attributes.address) ?? []) stats[s] = { vol24: Number.isFinite(vol) ? vol : 0, created: Number.isFinite(created) ? created : null };
    }
  }
  if (Object.keys(stats).length) cache = { at: Date.now(), stats };
}

export async function GET() {
  if (!cache || Date.now() - cache.at > TTL) {
    inflight ??= refresh().catch(() => {}).finally(() => { inflight = null; });
    await inflight;
  }
  return NextResponse.json({ at: cache?.at ?? 0, source: "GeckoTerminal", stats: cache?.stats ?? {} }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
