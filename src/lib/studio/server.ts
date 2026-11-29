import "server-only";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { getSnapshotFast } from "@/lib/cache";
import { buildSnapshot, fetchJupiter, fetchScaled, cached } from "@/lib/server-data";
import { dividendInfo } from "@/lib/dividends";
import { liquidationAllowed, usSession } from "@/lib/hours";
import { bandOf, priceStatus } from "./band";
import { mixForTarget } from "./math";
import { PREIPO } from "./preipo";
import type { StudioHolder, StudioPayload, StudioPredict, StudioPreIpo, StudioProof } from "./types";
import { perpsState } from "@/lib/perps/server";
import { perpsTx, PERPS } from "@/lib/perps/config";
import { liveMarkets } from "@/lib/predict/activity";
import registry from "@/lib/predict/registry.devnet.json";
import type { MarketSpec } from "@/lib/predict/spec";
import { DEPLOYMENT, explorerTx, explorerAddr, RPC_URL } from "@/lib/vault/deployment";
import { getChainMarketsFast } from "@/lib/vault-cache";
import { TOKEN_2022, USDC_DECIMALS, fromRaw } from "@/lib/vault/sdk";
import type { MarketSnapshot } from "@/lib/types";

const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

function soft<T>(p: Promise<T>, fallback: T, ms = 4000): Promise<T> {
  return Promise.race([
    p.catch(() => fallback),
    new Promise<T>((r) => setTimeout(() => r(fallback), ms)),
  ]);
}

async function tokenAmount(conn: Connection, ata: PublicKey): Promise<number | null> {
  const a = await conn.getAccountInfo(ata, "confirmed");
  if (!a || a.data.length < 72) return null;
  return fromRaw(a.data.readBigUInt64LE(64), USDC_DECIMALS);
}

async function largestHolders(): Promise<StudioHolder[]> {
  if (!DEPLOYMENT) return [];
  const conn = new Connection(process.env.DEVNET_RPC || RPC_URL, "confirmed");
  const by = new Map<string, StudioHolder>();
  const add = (wallet: string, x: string, coupons: number, shares: number) => {
    const cur = by.get(wallet) ?? { wallet, couponsUsd: 0, sharesUsd: 0, symbols: [] };
    const row = cur.symbols.find((s) => s.x === x);
    if (row) { row.coupons += coupons; row.shares += shares; }
    else cur.symbols.push({ x, coupons, shares });
    by.set(wallet, cur);
  };
  const markets = DEPLOYMENT.markets.filter((m) => !m.testOnly).slice(0, 4);
  for (const m of markets) {
    for (const [mint, kind] of [[m.dMint, "coupon"], [m.pMint, "share"]] as const) {
      try {
        const r = await conn.getTokenLargestAccounts(new PublicKey(mint), "confirmed");
        const addrs = r.value.filter((row) => row.address && row.uiAmount).slice(0, 5);
        if (!addrs.length) continue;
        const infos = await conn.getMultipleAccountsInfo(addrs.map((row) => row.address), "confirmed");
        infos.forEach((info, i) => {
          if (!info || info.data.length < 64) return;
          const owner = new PublicKey(info.data.subarray(32, 64)).toBase58();
          const qty = addrs[i].uiAmount ?? 0;
          if (kind === "coupon") add(owner, m.symbol, qty, 0);
          else add(owner, m.symbol, 0, qty);
        });
      } catch { /* public RPC may reject some mints */ }
    }
  }
  return [...by.values()].sort((a, b) => {
    const av = a.symbols.reduce((s, x) => s + x.coupons + x.shares, 0);
    const bv = b.symbols.reduce((s, x) => s + x.coupons + x.shares, 0);
    return bv - av;
  }).slice(0, 12);
}

async function vaultProofs(): Promise<StudioProof[]> {
  if (!DEPLOYMENT) return [];
  const conn = new Connection(process.env.DEVNET_RPC || RPC_URL, "confirmed");
  const out: StudioProof[] = [];
  try {
    const sigs = await conn.getSignaturesForAddress(new PublicKey(DEPLOYMENT.programs.vault), { limit: 20 });
    for (const s of sigs) {
      const memo = (s.memo || s.err) ? String(s.memo ?? "") : "";
      const kind: StudioProof["kind"] = /claim/i.test(memo) ? "claim" : /split/i.test(memo) ? "split" : "exercise";
      out.push({
        kind,
        label: memo && !s.err ? memo : "Vault transaction",
        sig: s.signature,
        ts: (s.blockTime ?? 0) * 1000,
        href: explorerTx(s.signature),
      });
    }
  } catch { /* ignore */ }
  return out;
}

export async function buildStudio(): Promise<StudioPayload> {
  const snap = await soft((async () => (await getSnapshotFast(4000)) ?? await buildSnapshot())(), null, 6000);
  const marketsSnap: MarketSnapshot[] = snap?.markets ?? [];
  const sess = usSession();
  const guard = liquidationAllowed("xstock");

  const [chain, perps, predict, holders, vproofs, prePrices, preScaled] = await Promise.all([
    soft(getChainMarketsFast(2500), null, 3000),
    soft(perpsState(), null, 4000),
    soft(liveMarkets(4_000), [], 5000),
    soft(cached("studio-holders", 60_000, largestHolders), [], 5000),
    soft(cached("studio-vproofs", 30_000, vaultProofs), [], 4000),
    soft(fetchJupiter(PREIPO.map((p) => p.mint)), {} as Record<string, { price: number; at: number }>, 4000),
    soft(fetchScaled(PREIPO.map((p) => p.mint)), {} as Record<string, { multiplier: number }>, 5000),
  ]);

  const markets = marketsSnap.map((m) => {
    const info = dividendInfo(m);
    const conf = m.pythXConf ?? m.xConf ?? null;
    const pub = m.pythXPublish ?? m.xPublish ?? null;
    const px = m.pythX ?? m.xPrice ?? null;
    const ch = chain?.[m.x];
    const evs = info.events;
    return {
      x: m.x,
      under: m.under,
      name: m.name,
      mint: m.mint,
      price: px,
      conf,
      publish: pub,
      band: bandOf(px, conf),
      status: priceStatus(px, conf, pub, "stock"),
      yield: info.yield,
      perYearUsd: info.perYearUsd,
      nextAt: info.next?.at ?? null,
      nextKind: info.next?.kind ?? null,
      lastPct: evs.length ? evs[evs.length - 1].pct : null,
      priorPct: evs.length > 1 ? evs[evs.length - 2].pct : null,
      fair: m.fair,
      bid: m.bid,
      ask: m.ask,
      maturity: ch?.maturity ?? null,
      poolPrice: ch?.poolPrice ?? null,
      reserveUsdc: ch ? fromRaw(ch.reserveUsdc, USDC_DECIMALS) : null,
      hasPool: !!ch?.hasPool,
    };
  });

  const preipo: StudioPreIpo[] = PREIPO.map((p) => {
    const sc = preScaled[p.mint];
    const yieldPct = sc && sc.multiplier > 1 ? sc.multiplier - 1 : null;
    return {
      symbol: p.symbol,
      name: p.name,
      mint: p.mint,
      sector: p.sector,
      price: prePrices[p.mint]?.price ?? null,
      multiplier: sc?.multiplier ?? null,
      yield: yieldPct,
    };
  });

  const proofs: StudioProof[] = [];
  if (perps?.trades) {
    for (const t of perps.trades.slice(0, 30)) {
      proofs.push({
        kind: t.kind === "liquidation" ? "liquidation" : "trade",
        label: `${t.kind} ${t.side} ${t.symbol}`,
        sig: t.sig,
        ts: t.ts,
        href: perpsTx(t.sig),
        symbol: t.symbol,
      });
    }
  }
  for (const m of predict) {
    for (const t of (m.trades ?? []).slice(0, 8)) {
      proofs.push({
        kind: t.kind === "resolve" ? "resolve" : "trade",
        label: `${t.kind} · ${m.spec.symbol}`,
        sig: t.sig,
        ts: t.ts,
        href: explorerTx(t.sig),
        symbol: m.spec.symbol,
      });
    }
    if (m.spec.resolution?.sig) {
      proofs.push({
        kind: "resolve",
        label: `Settled ${m.spec.question}`,
        sig: m.spec.resolution.sig,
        ts: +new Date(m.spec.resolution.at),
        href: explorerTx(m.spec.resolution.sig),
        symbol: m.spec.symbol,
      });
    }
  }
  proofs.push(...vproofs);
  proofs.sort((a, b) => b.ts - a.ts);
  const uniq: StudioProof[] = [];
  const seen = new Set<string>();
  for (const p of proofs) {
    if (!p.sig || seen.has(p.sig)) continue;
    seen.add(p.sig);
    uniq.push(p);
  }

  const dividendMarkets: StudioPredict[] = predict
    .filter((m) => m.spec.kind === "dividend")
    .map((m) => ({
      market: m.spec.market,
      question: m.spec.question,
      symbol: m.spec.symbol,
      kind: /raise/i.test(m.spec.question) ? "raise" : "dividend",
      yes: m.price,
      endTs: m.endTs,
      resolved: m.resolved,
      winner: m.winner,
      volume: m.volume,
      href: `/app/predictions/${m.spec.market}`,
    }));
  if (!dividendMarkets.length) {
    for (const s of registry as MarketSpec[]) {
      if (s.kind !== "dividend" || s.hidden) continue;
      dividendMarkets.push({
        market: s.market,
        question: s.question,
        symbol: s.symbol,
        kind: /raise/i.test(s.question) ? "raise" : "dividend",
        yes: s.resolution ? (s.resolution.side === "yes" ? 1 : 0) : null,
        endTs: s.endTs,
        resolved: !!s.resolution,
        winner: s.resolution?.side ?? null,
        volume: 0,
        href: `/app/predictions/${s.market}`,
      });
    }
  }

  const predictorsMap = new Map<string, { wallet: string; resolved: number; correct: number; pnl: number }>();
  for (const m of predict) {
    if (!m.resolved || !m.winner) continue;
    const byW = new Map<string, number>();
    for (const t of m.trades ?? []) {
      if (t.kind !== "buy" && t.kind !== "sell") continue;
      const signed = (t.side === "YES" ? 1 : -1) * (t.kind === "buy" ? 1 : -1) * t.shares;
      byW.set(t.wallet, (byW.get(t.wallet) ?? 0) + signed);
    }
    for (const [w, net] of byW) {
      const row = predictorsMap.get(w) ?? { wallet: w, resolved: 0, correct: 0, pnl: 0 };
      row.resolved += 1;
      const yesWon = m.winner === "yes";
      const wasYes = net > 0;
      if (yesWon === wasYes) row.correct += 1;
      row.pnl += (yesWon ? 1 : 0) * net - Math.abs(net) * 0; // shares * $1 if correct side held; conservative 0 if we lack cost basis
      predictorsMap.set(w, row);
    }
  }

  let floorAddress: string | null = null;
  let floorBal: number | null = null;
  if (DEPLOYMENT) {
    try {
      const conn = new Connection(process.env.DEVNET_RPC || RPC_URL, "confirmed");
      const owner = new PublicKey(DEPLOYMENT.admin);
      const mint = new PublicKey(DEPLOYMENT.usdcMint);
      let ata = getAssociatedTokenAddressSync(mint, owner, true, TOKEN_2022);
      let bal = await tokenAmount(conn, ata);
      if (bal == null) {
        ata = getAssociatedTokenAddressSync(mint, owner, true, TOKEN_PROGRAM);
        bal = await tokenAmount(conn, ata);
      }
      floorAddress = ata.toBase58();
      floorBal = bal;
    } catch { /* leave null */ }
  }

  let reservesUsdc = 0;
  if (chain) for (const c of Object.values(chain)) reservesUsdc += fromRaw(c.reserveUsdc, USDC_DECIMALS) + fromRaw(c.reservePUsdc, USDC_DECIMALS);

  // Reprice holder notionals with live coupon/share mid if we have it
  const pricedHolders: StudioHolder[] = holders.map((h) => {
    let couponsUsd = 0, sharesUsd = 0;
    const symbols = h.symbols.map((s) => {
      const mk = markets.find((x) => x.x === s.x);
      const cpx = mk?.poolPrice ?? mk?.ask ?? mk?.fair ?? 0;
      const spx = chain?.[s.x]?.pPoolPrice ?? (mk?.price != null && mk.fair != null ? Math.max(0, mk.price - mk.fair) : 0);
      couponsUsd += s.coupons * cpx;
      sharesUsd += s.shares * spx;
      return s;
    });
    return { ...h, couponsUsd, sharesUsd, symbols };
  }).sort((a, b) => (b.couponsUsd + b.sharesUsd) - (a.couponsUsd + a.sharesUsd));

  const mixPreview = mixForTarget(200, marketsSnap);

  return {
    at: Date.now(),
    session: sess.session,
    sessionLabel: sess.label,
    nextChange: sess.nextChange,
    guard: { allowed: guard.allowed, label: guard.label },
    markets,
    preipo,
    proofs: uniq.slice(0, 40),
    holders: pricedHolders,
    predictors: [...predictorsMap.values()].sort((a, b) => b.correct - a.correct || b.resolved - a.resolved).slice(0, 12),
    dividendMarkets,
    floor: { address: floorAddress, reservesUsdc: floorBal, href: floorAddress ? explorerAddr(floorAddress) : null },
    vault: { program: DEPLOYMENT?.programs.vault ?? null, reservesUsdc, markets: markets.filter((m) => m.hasPool).length },
    perps: {
      live: !!perps?.live,
      poolNav: perps?.pool?.nav ?? null,
      liquidations: perps?.trades.filter((t) => t.kind === "liquidation").length ?? 0,
      program: PERPS.programId.toBase58(),
    },
    mixPreview: { monthly: 200, result: mixPreview },
  };
}
