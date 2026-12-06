import "server-only";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PublicKey, type ParsedTransactionWithMeta, type ConfirmedSignatureInfo } from "@solana/web3.js";
import { perpsConn, registry } from "@/lib/perps/server";
import { MIN_TRIPS, type CopyFill, type LeaderStats, type LeadersPayload, type RoundTrip } from "./types";

/**
 * Indexer of coupon_perps for copy trading. Reads the program's transactions, attributes each fill
 * and cash move to the position owner, and turns them into round trips (flat to flat):
 *   cash out: open (collateral + fee), limit order escrow, added collateral
 *   cash in:  close and TP/SL payouts, liquidation remainder, removed collateral, cancelled escrow
 * So PnL includes fees and funding, and nothing is estimated. Open positions are not counted.
 */
const DAY = 86_400;
const WINDOW = 30 * DAY;
const MAX_PAGES = 12;

type Ix = { programIdIndex?: number; programId?: PublicKey; accounts: (number | PublicKey)[]; data: string };
type Ev =
  | { t: "fill"; f: CopyFill; out: number; inn: number; delta: number; all?: boolean }
  | { t: "cash"; owner: string; key: string; out: number; inn: number; ts: number };

const seen = new Map<string, Ev[]>();
const sigList: ConfirmedSignatureInfo[] = [];
let oldest: string | undefined;
let reachedStart = false;
/** Each scan spends at most this long reading transactions, then resumes on the next call. */
const BUDGET_MS = 12_000;
const CACHE = path.join(os.tmpdir(), "coupon-copy-index.v1.json");
let loaded = false;
function loadCache(program: string) {
  if (loaded) return;
  loaded = true;
  try {
    const j = JSON.parse(fs.readFileSync(CACHE, "utf8"));
    if (j.program !== program) return;
    for (const [k, v] of j.seen as [string, Ev[]][]) seen.set(k, v);
    sigList.push(...(j.sigs as ConfirmedSignatureInfo[]));
    oldest = j.oldest; reachedStart = !!j.reachedStart;
  } catch { /* first run */ }
}
function saveCache(program: string) {
  try { fs.writeFileSync(CACHE, JSON.stringify({ program, seen: [...seen], sigs: sigList, oldest, reachedStart })); } catch { /* read-only fs */ }
}

const bs58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58decode(s: string): Buffer {
  let n = 0n;
  for (const c of s) { const i = bs58.indexOf(c); if (i < 0) return Buffer.alloc(0); n = n * 58n + BigInt(i); }
  const hex = n.toString(16);
  const body = Buffer.from(hex.length % 2 ? `0${hex}` : hex, n === 0n ? "utf8" : "hex");
  let z = 0; while (z < s.length && s[z] === "1") z++;
  return Buffer.concat([Buffer.alloc(z), n === 0n ? Buffer.alloc(0) : body]);
}

function parseTx(sig: string, tx: ParsedTransactionWithMeta, program: string, markets: Map<string, string>, openFeeBps: number): Ev[] {
  const ts = tx.blockTime ?? 0;
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
  const logs = (tx.meta?.logMessages ?? []).map((l) => l.replace(/^Program log: /, ""));
  const num = (l: string, k: string) => Number(l.match(new RegExp(`${k}=(-?\\d+)`))?.[1] ?? 0) / 1e6;
  const ownerOfToken = (k: string) => {
    const i = keys.indexOf(k);
    return tx.meta?.postTokenBalances?.find((b) => b.accountIndex === i)?.owner ?? tx.meta?.preTokenBalances?.find((b) => b.accountIndex === i)?.owner ?? null;
  };
  const out: Ev[] = [];
  const ixs = (tx.transaction.message.instructions as unknown as Ix[]).filter((ix) => (ix.programId?.toBase58?.() ?? keys[ix.programIdIndex ?? -1]) === program);
  const fills = logs.filter((l) => /^(open |close |liquidated |limit filled|take profit filled|stop loss filled)/.test(l));
  let fi = 0;
  for (const ix of ixs) {
    const acc = ix.accounts.map((a) => (typeof a === "number" ? keys[a] : a.toBase58()));
    const data = b58decode(ix.data);
    const tag = data[0];
    const sym = markets.get(acc[2]);
    const fill = (owner: string, kind: CopyFill["kind"], l: string, cashOut: number, cashIn: number, sign: 1 | -1, all = false): Ev => ({
      t: "fill", out: cashOut, inn: cashIn, delta: sign * num(l, "size"), all,
      f: { sig, ts, owner, symbol: sym ?? "?", side: num(l, "side") === 0 ? "long" : "short", kind, size: num(l, "size"), price: num(l, "price") },
    });
    if (tag === 5 && sym) { const l = fills[fi++]; if (l?.startsWith("open ")) out.push(fill(acc[0], "open", l, num(l, "collateral") + num(l, "fee"), 0, 1)); }
    else if (tag === 6 && sym) { const l = fills[fi++]; if (l?.startsWith("close ")) out.push(fill(acc[0], "close", l, 0, num(l, "payout"), -1)); }
    else if (tag === 9 && sym) {
      const l = fills[fi++]; const owner = ownerOfToken(acc[9]);
      if (l?.startsWith("liquidated ") && owner) out.push(fill(owner, "liquidation", l, 0, num(l, "owner"), -1, true));
    } else if (tag === 12 && sym) {
      const l = fills[fi++];
      if (l?.startsWith("limit filled")) out.push(fill(acc[10], "limit", l, 0, 0, 1));
      else if (l && /filled/.test(l)) out.push(fill(acc[10], l.startsWith("take profit") ? "take profit" : "stop loss", l, 0, num(l, "payout"), -1));
    } else if (tag === 10 && data.length >= 35) {
      // place_order: nonce u64, kind u8, side u8, trigger u64, size u64, collateral u64; limit opens escrow collateral + open fee
      if (data[9] === 0) {
        const size = Number(data.readBigUInt64LE(19)) / 1e6, coll = Number(data.readBigUInt64LE(27)) / 1e6;
        out.push({ t: "cash", owner: acc[0], key: `${acc[3]}`, out: coll + (size * openFeeBps) / 10_000, inn: 0, ts });
      }
    } else if (tag === 11) {
      out.push({ t: "cash", owner: acc[0], key: `cancel:${acc[3]}`, out: 0, inn: 0, ts });
    } else if ((tag === 7 || tag === 8) && sym && data.length >= 9) {
      const amt = Number(data.readBigUInt64LE(1)) / 1e6;
      const owner = acc[0];
      // collateral moves belong to a position; key them by market so they join the right round trip
      out.push({ t: "cash", owner, key: `coll:${sym}`, out: tag === 7 ? amt : 0, inn: tag === 8 ? amt : 0, ts });
    }
  }
  return out;
}

async function scan(): Promise<number> {
  const reg = registry();
  const conn = perpsConn();
  const program = new PublicKey(reg.programId);
  const markets = new Map(reg.markets.map((m) => [m.market, m.symbol]));
  loadCache(program.toBase58());
  const openFeeBps = Number(process.env.PERPS_OPEN_FEE_BPS || 0) || (await import("@/lib/perps/server").then((m) => m.perpsState()).then((s) => s.params?.openFeeBps ?? 0).catch(() => 0));
  // newest first: new signatures since the last scan, then walk back until the program's start or MAX_PAGES
  const head = await conn.getSignaturesForAddress(program, { limit: 1000 }, "confirmed").catch(() => [] as ConfirmedSignatureInfo[]);
  const known = new Set(sigList.map((s) => s.signature));
  const fresh = head.filter((s) => !known.has(s.signature));
  sigList.unshift(...fresh);
  if (!oldest && head.length) oldest = head[head.length - 1].signature;
  if (head.length < 1000 && !oldest) reachedStart = true;
  for (let p = 0; p < MAX_PAGES && !reachedStart && oldest; p++) {
    const page = await conn.getSignaturesForAddress(program, { limit: 1000, before: oldest }, "confirmed").catch(() => [] as ConfirmedSignatureInfo[]);
    if (!page.length) { reachedStart = true; break; }
    sigList.push(...page.filter((s) => !known.has(s.signature)));
    oldest = page[page.length - 1].signature;
    if (page.length < 1000) reachedStart = true;
    if ((page[page.length - 1].blockTime ?? 0) < Date.now() / 1000 - 400 * DAY) reachedStart = true;
  }
  const todo = sigList.filter((s) => !s.err && !seen.has(s.signature)).slice(0, 400);
  // public RPCs rate limit batch reads: one at a time inside a time budget, resume on the next call
  const start = Date.now();
  let misses = 0;
  for (const sg of todo) {
    if (Date.now() - start > BUDGET_MS || misses >= 4) break;
    const tx = await conn.getParsedTransaction(sg.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => undefined);
    if (tx === undefined) { misses++; await new Promise((r) => setTimeout(r, 800 * misses)); continue; }
    seen.set(sg.signature, tx ? parseTx(sg.signature, tx, program.toBase58(), markets, openFeeBps) : []);
    await new Promise((r) => setTimeout(r, 120));
  }
  saveCache(program.toBase58());
  return seen.size;
}

/** Replays events oldest first into round trips per owner, market and side. */
export function roundTrips(evs: Ev[]): { trips: RoundTrip[]; fills: CopyFill[]; open: Map<string, number> } {
  const sorted = [...evs].sort((a, b) => ((a.t === "fill" ? a.f.ts : a.ts) - (b.t === "fill" ? b.f.ts : b.ts)));
  const pos = new Map<string, { size: number; out: number; inn: number; margin: number; peak: number; openedAt: number }>();
  const escrow = new Map<string, number>();
  const trips: RoundTrip[] = [];
  const fills: CopyFill[] = [];
  const pendingCash = new Map<string, number>(); // owner -> unattributed escrow paid for limit opens
  for (const e of sorted) {
    if (e.t === "cash") {
      if (e.key.startsWith("cancel:")) {
        const k = e.key.slice(7); const amt = escrow.get(k) ?? 0; escrow.delete(k);
        pendingCash.set(e.owner, (pendingCash.get(e.owner) ?? 0) - amt);
      } else if (e.key.startsWith("coll:")) {
        // attach to whichever open position of this owner exists in that market
        const sym = e.key.slice(5);
        const k = [...pos.keys()].find((x) => x.startsWith(`${e.owner}|${sym}|`));
        const p = k ? pos.get(k) : undefined;
        if (p) { p.out += e.out; p.inn += e.inn; p.margin += e.out; }
      } else { escrow.set(e.key, e.out); pendingCash.set(e.owner, (pendingCash.get(e.owner) ?? 0) + e.out); }
      continue;
    }
    const f = e.f;
    fills.push(f);
    const k = `${f.owner}|${f.symbol}|${f.side}`;
    let p = pos.get(k);
    if (!p) { p = { size: 0, out: 0, inn: 0, margin: 0, peak: 0, openedAt: f.ts }; pos.set(k, p); }
    let out = e.out;
    if (f.kind === "limit") { const pend = pendingCash.get(f.owner) ?? 0; out = Math.max(0, pend); pendingCash.set(f.owner, 0); }
    p.out += out; p.inn += e.inn;
    if (e.delta > 0) p.margin += out;
    p.size = e.all ? 0 : Math.max(0, p.size + e.delta);
    p.peak = Math.max(p.peak, p.size);
    if (p.size <= 1e-9 && e.delta < 0) {
      trips.push({ owner: f.owner, symbol: f.symbol, side: f.side, openedAt: p.openedAt, closedAt: f.ts, pnl: p.inn - p.out, margin: p.margin, peakSize: p.peak, liquidated: f.kind === "liquidation" });
      pos.delete(k);
    }
  }
  const open = new Map<string, number>();
  for (const [k, p] of pos) if (p.size > 0) { const o = k.split("|")[0]; open.set(o, (open.get(o) ?? 0) + 1); }
  return { trips, fills, open };
}

export function statsFor(wallet: string, trips: RoundTrip[], fills: CopyFill[], openCount: number, now: number): LeaderStats {
  const mine = trips.filter((x) => x.owner === wallet).sort((a, b) => a.closedAt - b.closedAt);
  const win = mine.filter((x) => x.closedAt >= now - WINDOW);
  const myFills = fills.filter((x) => x.owner === wallet).sort((a, b) => b.ts - a.ts);
  const pnl30 = win.reduce((s, x) => s + x.pnl, 0);
  const margin = win.reduce((s, x) => s + x.margin, 0);
  let cum = 0, peak = 0, mdd = 0;
  const curve: number[] = [];
  const peakMargin = Math.max(0, ...win.map((x) => x.margin));
  for (const x of win) {
    cum += x.pnl; curve.push(cum);
    peak = Math.max(peak, cum);
    const base = peakMargin + peak;
    if (base > 0) mdd = Math.max(mdd, (peak - cum) / base);
  }
  const first = myFills.length ? myFills[myFills.length - 1].ts : now;
  return {
    wallet, pnl30, roi30: margin > 0 ? pnl30 / margin : null, maxDrawdown30: win.length ? mdd : null,
    trips30: win.length, winRate30: win.length ? win.filter((x) => x.pnl > 0).length / win.length : null,
    days: Math.max(1, Math.ceil((now - first) / DAY)), lastTradeAt: myFills[0]?.ts ?? 0, openPositions: openCount,
    markets: [...new Set(myFills.map((x) => x.symbol))], curve, tripList: win, recent: myFills.slice(0, 20),
  };
}

let memo: { at: number; v: LeadersPayload } | null = null;
let inflight: Promise<LeadersPayload> | null = null;

export async function getLeaders(maxAgeMs = 60_000): Promise<LeadersPayload> {
  if (memo && Date.now() - memo.at < maxAgeMs) return memo.v;
  if (inflight) return memo?.v ?? inflight;
  inflight = (async () => {
    const reg = registry();
    let error: string | undefined;
    try { await scan(); } catch (e) { error = e instanceof Error ? e.message : String(e); }
    const now = Math.floor(Date.now() / 1000);
    const { trips, fills, open } = roundTrips([...seen.values()].flat());
    const wallets = [...new Set(fills.map((f) => f.owner))];
    const all = wallets.map((w) => statsFor(w, trips, fills, open.get(w) ?? 0, now));
    const leaders = all.filter((s) => s.trips30 >= MIN_TRIPS).sort((a, b) => b.pnl30 - a.pnl30);
    const building = all.filter((s) => s.trips30 < MIN_TRIPS).map((s) => ({ wallet: s.wallet, trips: s.trips30, days: s.days }));
    const since = sigList.length ? sigList[sigList.length - 1].blockTime ?? 0 : 0;
    const pending = sigList.filter((x) => !x.err && !seen.has(x.signature)).length;
    const v: LeadersPayload = { at: Date.now(), programId: reg.programId, cluster: reg.cluster, scannedTxs: seen.size, pendingTxs: pending, since, leaders, building, error };
    memo = { at: Date.now(), v };
    return v;
  })().finally(() => { inflight = null; });
  return memo?.v ?? inflight;
}

export async function getLeader(wallet: string): Promise<{ stats: LeaderStats | null; payload: LeadersPayload }> {
  const payload = await getLeaders();
  const { trips, fills, open } = roundTrips([...seen.values()].flat());
  const has = fills.some((f) => f.owner === wallet);
  return { stats: has ? statsFor(wallet, trips, fills, open.get(wallet) ?? 0, Math.floor(Date.now() / 1000)) : null, payload };
}
