"use client";
import { AssetsOverview } from "@/components/ui/AssetsOverview";
import { untilText } from "@/lib/dividends";
import { useUniverse } from "@/components/ui/useUniverse";
import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useWallet } from "@solana/wallet-adapter-react";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { GasNote, TokenDot, TxModal } from "@/components/app/ui";
import { Rosette } from "@/components/Guilloche";
import { STOCK_THEMES } from "@/components/app/MarketArtwork";
import { units, usd, short } from "@/lib/format";
import { getJSON } from "@/lib/api";
import { USDC_DECIMALS, X_DECIMALS, fromRaw } from "@/lib/vault/sdk";
import { explorerAddr, explorerTx } from "@/lib/vault/deployment";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { useTrader } from "@/components/predict/TraderProvider";
import { usePerpsAccount, usePerpsState } from "@/components/perps/usePerps";
import { positionView } from "@/components/perps/view";
import { perpsClient } from "@/lib/perps/config";
import { errorText } from "@/lib/perps/sdk";
import { PublicKey } from "@solana/web3.js";
import { explorerTxUrl } from "@/lib/network";
import { solscanTx } from "@/lib/predict/config";
import { PERPS } from "@/lib/perps/config";


export default function Portfolio() {
  const { get } = useMarkets();
  const { assets } = useUniverse();
  const v = useVault();
  const { publicKey } = useWallet();
  const { data: perps } = usePerpsState(4000);
  const pacct = usePerpsAccount(perps?.usdcMint);
  const [closing, setClosing] = useState<string | null>(null);
  const [perpMsg, setPerpMsg] = useState<string | null>(null);
  const { markets: predMarkets } = usePredictMarkets();
  const trader = useTrader();
  const me = trader.owner?.toBase58();
  // real outcome positions: pm-AMM YES/NO balances of the trading wallet, cost basis from its own fills
  const predPositions = (predMarkets ?? []).flatMap((m) =>
    (["YES", "NO"] as const).flatMap((side) => {
      const shares = trader.tokens[side === "YES" ? m.yesMint : m.noMint] ?? 0;
      if (shares < 0.005) return [];
      const buys = m.trades.filter((t) => t.wallet === me && t.kind === "buy" && t.side === side);
      const bought = buys.reduce((a, t) => a + t.shares, 0);
      const paid = buys.reduce((a, t) => a + t.usdc, 0);
      const avg = bought > 0 ? paid / bought : side === "YES" ? m.price : 1 - m.price;
      const mark = m.resolved ? (m.winner === side.toLowerCase() ? 1 : 0) : side === "YES" ? m.price : 1 - m.price;
      return [{ id: `${m.spec.market}-${side}`, marketId: m.spec.market, symbol: m.spec.symbol, title: m.spec.question, side, shares, avgPriceCents: Math.round(avg * 1000) / 10, markCents: Math.round(mark * 1000) / 10, costUsd: shares * avg }];
    }),
  );


  const f = (b: bigint) => fromRaw(b, X_DECIMALS);
  const cash = fromRaw(v.usdc, USDC_DECIMALS);
  const rows = Object.entries(v.positions).filter(([, p]) => p.x > 0n || p.p > 0n || p.d > 0n || p.lp > 0n);

  let total = v.owner ? cash : 0;
  let dVal = 0;
  let proj = 0;
  let claim = 0;

  const val = (x: string) => {
    const m = get(x), cm = v.markets[x], p = v.positions[x];
    if (!m?.xPrice || !cm || !p) return null;
    const xUi = f(p.x) * (cm.multiplier ?? 1);
    const pUi = f(p.p) * (cm.mBase ?? 1);
    const dv = f(p.d) * (cm.poolPrice ?? 0);
    return {
      total: (xUi + pUi) * m.xPrice + dv,
      dv,
      proj: f(p.d) * m.trailingYield * m.xPrice,
      claim: f(p.claimable) * (cm.multiplier ?? 1) * m.xPrice,
    };
  };

  for (const [x] of rows) {
    const r = val(x);
    if (!r) continue;
    total += r.total;
    dVal += r.dv;
    proj += r.proj;
    claim += r.claim;
  }

  // Include active prediction tickets and perpetual margin in valuation
  const predValue = predPositions.reduce((acc, p) => acc + p.shares * (p.markCents / 100), 0);

  const perpRows = perps ? pacct.positions.flatMap((p) => {
    const m = perps.markets.find((x) => x.market === p.market.toBase58());
    const view = m ? positionView(p, m, perps) : null;
    return m && view ? [{ p, m, view }] : [];
  }) : [];
  const perpValue = perpRows.reduce((acc, r) => acc + Math.max(0, r.view.equity), 0) + (pacct.balance ?? 0) + pacct.lp * (perps?.pool?.sharePrice ?? 1);
  const perpAnnualCarry = 0;
  const tradingCash = (pacct.balance ?? 0) + trader.usdc;
  const perpEquity = perpRows.reduce((acc, r) => acc + Math.max(0, r.view.equity), 0);
  const combinedTotal = (v.owner ? total : 0) + predValue + perpValue + trader.usdc;
  const combinedTicketsVal = dVal + predValue;
  const combinedProjected = proj + perpAnnualCarry;
  const hist = v.history;
  const nextPay = assets.filter((a) => a.div?.next && a.div.next.at > Date.now()).sort((a, b) => a.div!.next!.at - b.div!.next!.at)[0];

  const closePerp = async (r: (typeof perpRows)[number]) => {
    if (!perps) return;
    const key = r.p.address.toBase58();
    setClosing(key);
    setPerpMsg(null);
    try {
      const long = r.p.side === 0;
      const exit = long ? (r.m.price - r.m.conf) * 0.99 : (r.m.price + r.m.conf) * 1.01;
      await pacct.send([perpsClient.close(pacct.owner!, r.p.market, new PublicKey(r.m.priceAccount), new PublicKey(perps.usdcMint), pacct.ata!, r.p.side, 0n, BigInt(Math.round(exit * 1e6)))]);
      setPerpMsg(`${r.m.symbol} ${long ? "long" : "short"} closed`);
    } catch (e) {
      setPerpMsg(errorText(e));
    } finally {
      setClosing(null);
    }
  };

  const solPrice = assets.find((a) => a.symbol === "SOL")?.price ?? 0;
  const solVal = (v.sol ?? 0) * solPrice;
  const vaultCash = v.owner ? cash : 0;
  const usdcAll = vaultCash + tradingCash;
  const fundingVal = vaultCash + solVal;
  const unifiedVal = perpValue + predValue + trader.usdc;
  const ch = (x: string) => assets.find((a) => a.symbol === x)?.change24h ?? null;
  const dayPnl = (val: number, c: number | null) => (c == null ? null : val - val / (1 + c));
  const couponBase = rows.reduce((acc, [x, p]) => acc + f(p.d) * (get(x)?.xPrice ?? 0), 0);
  const yieldPct = couponBase > 0 ? (proj / couponBase) * 100 : 0;
  const claimables = rows.filter(([x, p]) => p.claimable > 0n && v.markets[x]);
  const collect = async () => {
    if (!v.vault || !v.owner || !claimables.length) return;
    const vault = v.vault, owner = v.owner;
    const ixs = claimables.flatMap(([x, p]) => {
      const dep = v.markets[x]!.dep;
      const accts = p.dAccounts.filter((a) => a.claimable > 0n);
      return (accts.length ? accts : [{ key: vault.ata(vault.keys(dep).d, owner) }]).flatMap((a, i) => {
        const ix = vault.claim(owner, dep, a.key);
        return i === 0 ? [vault.ensureAta(owner, vault.keys(dep).x, owner), ...ix] : ix;
      });
    });
    await v.run("Collect dividends", ixs, (sig) => ({
      action: "claim", symbol: claimables.map(([x]) => x).join(", "), badge: "d", sig, at: Date.now(), title: "Dividends collected",
      lines: [["Coupons", claimables.map(([x]) => x).join(", ")], ["Value", usd(claim)]],
    }));
  };
  const secs = (t: number) => (t < 1e12 ? t * 1000 : t);
  const history: { id: string; at: number; type: string; amount: string; url: string }[] = [
    ...hist.map((h) => ({ id: h.sig, at: h.at, type: h.title, amount: h.lines[h.lines.length - 1]?.[1] ?? h.symbol, url: explorerTx(h.sig) })),
    ...(perps?.trades ?? []).filter((t) => me && t.wallet === pacct.owner?.toBase58()).map((t) => ({ id: t.sig, at: secs(t.ts), type: `${t.symbol}-PERP ${t.kind} ${t.side}`, amount: `${t.size.toFixed(4)} at $${t.price.toFixed(2)}`, url: explorerTxUrl(t.sig, PERPS.rpc) })),
    ...(predMarkets ?? []).flatMap((m) => m.trades.filter((t) => t.wallet === me).map((t) => ({ id: t.sig, at: secs(t.ts), type: `Predict ${t.kind} ${t.side} · ${m.spec.symbol}`, amount: usd(t.usdc), url: solscanTx(t.sig) }))),
  ].filter((h, i, xs) => xs.findIndex((y) => y.id === h.id) === i).sort((a, b) => b.at - a.at).slice(0, 60);

  return (
    <div className="pb-dock" style={{ "--color-lime": "#C8F560", "--color-lime-2": "#DCFF8A" } as React.CSSProperties}>
      <AssetsOverview
        address={publicKey?.toBase58() ?? null}
        total={combinedTotal + solVal}
        cash={usdcAll}
        holdings={[
          ...(usdcAll > 0.005 ? [{ k: "USDC", logo: "USDC", sub: "USD Coin", v: usdcAll, href: "/app/trade", sub2: `${usdcAll.toFixed(2)} USDC` }] : []),
          ...((v.sol ?? 0) > 0 ? [{ k: "SOL", logo: "SOL", sub: "Solana", v: solVal, pnl: dayPnl(solVal, ch("SOL")), href: "/app/asset/SOL", sub2: `${(v.sol ?? 0).toFixed(4)} SOL` }] : []),
          ...rows.flatMap(([x, p]) => { const r = val(x); if (!r || r.total - r.dv <= 0.005) return []; const sv = r.total - r.dv;
            return [{ k: x, logo: x, sub: get(x)?.name ?? x, v: sv, pnl: dayPnl(sv, ch(x)), href: `/app/asset/${x}`, sub2: `${(f(p.x) + f(p.p)).toFixed(4)} ${x}` }]; }),
        ]}
        divs={{
          ready: claim, next12: proj, yieldPct,
          onCollect: claimables.length ? collect : null,
          coupons: rows.flatMap(([x, p]) => { const r = val(x); if (!r || f(p.d) <= 0) return []; const t = get(x)?.under ?? x; const nx = assets.find((a) => a.symbol === x)?.div?.next;
            return [{ k: `${t} coupon`, logo: x, sub: nx ? `Next payout in ${untilText(nx.at)}` : "Dividend coupon", v: r.dv, href: `/app/asset/${x}`, sub2: `${f(p.d).toFixed(4)} coupons` }]; }),
        }}
        accounts={[
          { id: "trading", k: "Trading", sub: `${perpRows.length} perp position${perpRows.length === 1 ? "" : "s"}`, v: perpValue,
            day: perpRows.length ? perpRows.reduce((acc, r) => acc + r.view.pnl + r.view.funding, 0) : null,
            avail: pacct.balance ?? 0, inUse: perpEquity,
            help: "Your perps margin and open positions. Available is free margin; In use is the equity inside open positions. P&L here is the open P&L of those positions.",
            items: [
              ...((pacct.balance ?? 0) > 0 ? [{ k: "USDC", logo: "USDC", sub: "Margin", v: pacct.balance ?? 0, href: "/app/perps", sub2: `${(pacct.balance ?? 0).toFixed(2)} USDC` }] : []),
              ...perpRows.map((r) => ({ k: `${r.m.symbol}-PERP`, logo: r.m.symbol, sub: `${r.m.name} · ${r.p.side === 0 ? "Long" : "Short"}`, v: Math.max(0, r.view.equity), pnl: r.view.pnl + r.view.funding, href: `/app/perps?m=${r.m.symbol}` })),
              ...(pacct.lp > 0 ? [{ k: "House pool", logo: "USDC", sub: `${pacct.lp.toFixed(2)} shares`, v: pacct.lp * (perps?.pool?.sharePrice ?? 1), href: "/app/perps" }] : []),
            ] },
          { id: "vault", k: "Split & coupon positions", sub: `${rows.length} stock${rows.length === 1 ? "" : "s"} in the vault`, v: v.owner ? total - cash : 0,
            day: rows.length ? rows.reduce((acc, [x]) => { const r = val(x); return acc + (r ? dayPnl(r.total, ch(x)) ?? 0 : 0); }, 0) : null,
            help: "Stocks you split in the vault. Each stock can sit as the xStock itself, as the share part (price only), or as the coupon part (dividends only). Today's P&L uses each stock's 24 hour price change.",
            onRefresh: () => v.refresh(),
            items: rows.flatMap(([x, p]) => { const cm = v.markets[x], m = get(x); if (!cm || !m?.xPrice) return []; const t = m.under ?? x; const out: { k: string; logo: string; sub: string; v: number; href: string; sub2: string }[] = [];
              if (f(p.x) > 0) out.push({ k: x, logo: x, sub: m.name ?? t, v: f(p.x) * (cm.multiplier ?? 1) * m.xPrice, href: `/app/asset/${x}`, sub2: `${f(p.x).toFixed(4)} ${x}` });
              if (f(p.p) > 0) out.push({ k: `${t} share`, logo: x, sub: "Price part", v: f(p.p) * (cm.mBase ?? 1) * m.xPrice, href: `/app/split?x=${x}`, sub2: `${f(p.p).toFixed(4)} shares` });
              if (f(p.d) > 0) out.push({ k: `${t} coupon`, logo: x, sub: "Dividend part", v: f(p.d) * (cm.poolPrice ?? 0), href: `/app/split?x=${x}`, sub2: `${f(p.d).toFixed(4)} coupons` });
              return out; }) },
        ]}
        history={history}
      />
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}
