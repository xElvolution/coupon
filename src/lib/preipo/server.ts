import "server-only";
import { MAINNET_RPC } from "@/lib/markets";
import { PREIPO_CATALOG, PRESTOCKS_FEED } from "./catalog";
import type { PreIpoItem, PreIpoPayload, TransferFee } from "./types";

type FeedRow = { symbol?: string; contract_address?: string; description?: string; image?: string; markPrice?: number | null; markValuation?: number | null; tokenPrice?: number | null; impliedValuation?: number | null };
type ParsedExt = { extension: string; state: Record<string, unknown> };

const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : typeof x === "string" && Number(x) > 0 ? Number(x) : null);

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const r = await fetch(MAINNET_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(8000), cache: "no-store" });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message ?? "rpc error");
  return j.result as T;
}

function fee(x: unknown): TransferFee | null {
  const f = x as { epoch?: number; maximumFee?: number | string; transferFeeBasisPoints?: number } | undefined;
  if (!f || typeof f.transferFeeBasisPoints !== "number") return null;
  return { bps: f.transferFeeBasisPoints, maxRaw: String(f.maximumFee ?? "0"), epoch: Number(f.epoch ?? 0) };
}

/** Current and scheduled transfer fee from a parsed TransferFeeConfig, given the current epoch. */
export function feesAt(state: Record<string, unknown> | undefined, epoch: number | null) {
  if (!state) return { current: null, next: null };
  const older = fee(state.olderTransferFee), newer = fee(state.newerTransferFee);
  if (!newer) return { current: older, next: null };
  if (epoch == null || epoch >= newer.epoch) return { current: newer, next: null };
  return { current: older, next: newer };
}

let memo: { at: number; v: PreIpoPayload } | null = null;
let inflight: Promise<PreIpoPayload> | null = null;

export async function getPreIpo(maxAgeMs = 60_000): Promise<PreIpoPayload> {
  if (memo && Date.now() - memo.at < maxAgeMs) return memo.v;
  if (inflight) return inflight;
  inflight = build().then((v) => { memo = { at: Date.now(), v }; return v; }).finally(() => { inflight = null; });
  return inflight;
}

type MintAcc = { data: { parsed?: { info?: { decimals?: number; extensions?: ParsedExt[] } } } };

async function build(): Promise<PreIpoPayload> {
  const mints = PREIPO_CATALOG.map((d) => d.mint).filter(Boolean);
  const [feed, jup, accs, ep] = await Promise.all([
    fetch(PRESTOCKS_FEED, { cache: "no-store", signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<FeedRow[] | null>,
    fetch(`https://lite-api.jup.ag/price/v3?ids=${mints.join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<Record<string, { usdPrice?: number }> | null>,
    // public RPCs cap getMultipleAccounts at 10 keys, so read in chunks
    Promise.all(Array.from({ length: Math.ceil(mints.length / 10) }, (_, k) =>
      rpc<{ value: (MintAcc | null)[] }>("getMultipleAccounts", [mints.slice(k * 10, k * 10 + 10), { encoding: "jsonParsed" }])))
      .then((parts) => ({ value: parts.flatMap((p) => p.value) })).catch(() => null),
    rpc<{ epoch: number }>("getEpochInfo", []).catch(() => null),
  ]);
  const epoch = ep?.epoch ?? null;
  const rows = Array.isArray(feed) ? feed : [];
  const items: PreIpoItem[] = PREIPO_CATALOG.map((d) => {
    // a feed row only counts when its contract address is the pinned mint
    const f = d.mint ? rows.find((r) => r.contract_address === d.mint) : undefined;
    const i = d.mint ? mints.indexOf(d.mint) : -1;
    const info = i >= 0 ? accs?.value?.[i]?.data?.parsed?.info : undefined;
    const ext = (name: string) => info?.extensions?.find((e) => e.extension === name)?.state;
    const fees = feesAt(ext("transferFeeConfig"), epoch);
    const sc = ext("scaledUiAmountConfig");
    const nowSec = Date.now() / 1000;
    const mult = sc ? (Number(sc.newMultiplierEffectiveTimestamp ?? 0) && nowSec >= Number(sc.newMultiplierEffectiveTimestamp) ? Number(sc.newMultiplier) : Number(sc.multiplier)) : null;
    const refPrice = num(f?.markPrice);
    const marketPrice = d.mint ? num(jup?.[d.mint]?.usdPrice) : null;
    const tokenPrice = num(f?.tokenPrice);
    const live = marketPrice ?? tokenPrice;
    return {
      symbol: d.symbol, name: d.name, slug: d.slug, mint: d.mint, tab: d.tab, status: d.status,
      convertBy: d.convertBy ?? null, event: d.event ?? null,
      description: typeof f?.description === "string" ? f.description : null,
      image: typeof f?.image === "string" && f.image.startsWith("https://") ? f.image : null,
      refPrice, refValuation: num(f?.markValuation), tokenPrice, tokenValuation: num(f?.impliedValuation),
      marketPrice, premium: live != null && refPrice != null ? live / refPrice - 1 : null,
      decimals: typeof info?.decimals === "number" ? info.decimals : null,
      transferFee: fees.current, nextTransferFee: fees.next,
      paused: ext("pausableConfig")?.paused === true,
      multiplier: mult != null && Number.isFinite(mult) && mult > 0 ? mult : null,
    };
  });
  return { at: Date.now(), epoch, source: { feed: PRESTOCKS_FEED, feedOk: rows.length > 0, jupiterOk: !!jup, chainOk: !!accs }, items };
}
