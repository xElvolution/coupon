"use client";
import { AssetsOverview, type Hist, type Line } from "@/components/ui/AssetsOverview";
import { useSettled } from "@/components/ui/shell";
import { useWalletTokens } from "@/lib/useWalletTokens";
import { useUniverse } from "@/components/ui/useUniverse";
import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useWallet } from "@/lib/wallet";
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
import { PERP_SPECS } from "@/lib/perps/markets";
import { useEarnLines } from "@/components/pools/useEarnLines";
import { useCouponQuotes } from "@/components/term/useTerm";
import { termText } from "@/components/term/CouponTerm";


export default function Portfolio() {
  const { get } = useMarkets();
  const { assets } = useUniverse();
  const tokens = useWalletTokens();
  const v = useVault();
  const couponQ = useCouponQuotes().quotes;
  const { publicKey } = useWallet();
  const { data: perps } = usePerpsState(4000);
  const pacct = usePerpsAccount(perps?.usdcMint);
  const [closing, setClosing] = useState<string | null>(null);
  const [perpMsg, setPerpMsg] = useState<string | null>(null);
  const { markets: predMarkets } = usePredictMarkets();
  const trader = useTrader();
  const ready = useSettled(v.loaded && predMarkets != null && perps != null && trader.status !== "loading");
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
  const ch = (x: string) => assets.find((a) => a.symbol === x)?.change24h ?? null;
  const dayPnl = (val: number, c: number | null) => (c == null ? null : val - val / (1 + c));
  const secs = (t: number) => (t < 1e12 ? t * 1000 : t);
  const bal4 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  const vaultHist = (h: (typeof hist)[number]): Hist => {
    const last = h.lines[h.lines.length - 1]?.[1] ?? h.symbol;
    const base = { id: h.sig, at: h.at, acct: "holdings" as const, asset: h.symbol, amount: last, url: explorerTx(h.sig) };
    if (h.action === "faucet") return { ...base, title: `Deposit ${h.symbol}`, kind: "Deposit", cat: "deposit", sign: 1 };
    if (h.action === "claim") return { ...base, title: `Dividend ${h.symbol}`, kind: "Dividend", cat: "dividend", sign: 1 };
    if (h.action === "sell") return { ...base, title: `Sell ${h.symbol}`, kind: "Trade", cat: "trade", sign: 1 };
    if (h.action === "buy") return { ...base, title: `Buy ${h.symbol}`, kind: "Trade", cat: "trade", sign: -1 };
    return { ...base, title: `${h.title} ${h.symbol}`, kind: "Trade", cat: "trade", sign: 0 };
  };
  const history: Hist[] = [
    ...hist.map(vaultHist),
    ...(perps?.trades ?? []).filter((t) => me && t.wallet === pacct.owner?.toBase58()).map((t): Hist => ({ id: t.sig, at: secs(t.ts), acct: "trading", asset: t.symbol, title: `${t.symbol}-PERP ${t.kind} ${t.side}`, kind: "Trade", cat: "trade", sign: 0, amount: `${bal4(t.size)} at $${t.price.toFixed(2)}`, url: explorerTxUrl(t.sig, PERPS.rpc) })),
    ...(predMarkets ?? []).flatMap((m) => m.trades.filter((t) => t.wallet === me).map((t): Hist => ({ id: t.sig, at: secs(t.ts), acct: "trading", asset: m.spec.symbol, title: `Predict ${t.kind} ${t.side} ${m.spec.symbol}`, kind: "Trade", cat: "trade", sign: t.kind === "buy" ? -1 : 1, amount: usd(t.usdc), url: solscanTx(t.sig) }))),
  ].filter((h, i, xs) => xs.findIndex((y) => y.id === h.id) === i).sort((a, b) => b.at - a.at).slice(0, 60);

  const earn = useEarnLines();
  // every supported asset is listed, held ones by value first, then the rest A to Z
  const order = (xs: Line[]) => [...xs].sort((a, b) => ((b.v > 0.005 ? 1 : 0) - (a.v > 0.005 ? 1 : 0)) || (a.v > 0.005 && b.v > 0.005 ? b.v - a.v : a.k.localeCompare(b.k)));
  const stocks = assets.filter((a) => a.kind === "stock");
  const cryptos = assets.filter((a) => a.kind === "crypto");
  const heldX = (x: string) => { const r = val(x), p = v.positions[x]; return r && p ? { v: r.total - r.dv, bal: f(p.x) + f(p.p) } : { v: 0, bal: 0 }; };
  const holdingItems: Line[] = order([
    ...cryptos.map((c): Line => {
      if (c.symbol === "USDC") return { k: "USDC", logo: "USDC", sub: "USD Coin", v: usdcAll, href: "/app/trade", sub2: `${bal4(usdcAll)} USDC` };
      if (c.symbol === "SOL") return { k: "SOL", logo: "SOL", sub: "Solana", v: solVal, pnl: solVal > 0.005 ? dayPnl(solVal, ch("SOL")) : null, href: "/app/asset/SOL", sub2: `${bal4(v.sol ?? 0)} SOL` };
      const b = tokens[c.symbol] ?? 0;
      return { k: c.symbol, logo: c.symbol, sub: c.name, v: b * (c.price ?? 0), pnl: b > 0 ? dayPnl(b * (c.price ?? 0), c.change24h) : null, href: `/app/asset/${c.symbol}`, sub2: `${bal4(b)} ${c.symbol}` };
    }),
    ...stocks.map((s2): Line => { const h = heldX(s2.symbol); return { k: s2.symbol, logo: s2.symbol, sub: s2.name, v: h.v > 0.005 ? h.v : 0, pnl: h.v > 0.005 ? dayPnl(h.v, ch(s2.symbol)) : null, href: `/app/asset/${s2.symbol}`, sub2: `${bal4(h.bal)} ${s2.symbol}` }; }),
  ]);
  const heldCount = holdingItems.filter((l) => l.v > 0.005).length;

  const perpPos = new Set(perpRows.map((r) => r.m.symbol));
  const tradingItems: Line[] = order([
    { k: "USDC", logo: "USDC", sub: "USD Coin", v: tradingCash, href: "/app/perps", sub2: `${bal4(tradingCash)} USDC` },
    ...perpRows.map((r): Line => ({ k: `${r.m.symbol}-PERP`, logo: r.m.symbol, sub: `${r.m.name} · ${r.p.side === 0 ? "Long" : "Short"}`, v: Math.max(0, r.view.equity), pnl: r.view.pnl + r.view.funding, href: `/app/perps?m=${r.m.symbol}` })),
    ...PERP_SPECS.filter((m) => !perpPos.has(m.symbol)).map((m): Line => ({ k: `${m.symbol}-PERP`, logo: m.symbol, sub: m.name, v: 0, href: `/app/perps?m=${m.symbol}`, sub2: "No position" })),
    ...(pacct.lp > 0 ? [{ k: "House pool", logo: "USDC", sub: `${pacct.lp.toFixed(2)} shares`, v: pacct.lp * (perps?.pool?.sharePrice ?? 1), href: "/app/perps" } as Line] : []),
  ]);

  const vaultItems: Line[] = order(stocks.flatMap((s2): Line[] => {
    const x = s2.symbol, t = s2.ticker, p = v.positions[x], cm = v.markets[x], m = get(x);
    const px = m?.xPrice ?? 0;
    const bx = p ? f(p.x) : 0, bp = p ? f(p.p) : 0, bd = p ? f(p.d) : 0;
    const out: Line[] = [];
    if (bx > 0) out.push({ k: x, logo: x, sub: s2.name, v: bx * (cm?.multiplier ?? 1) * px, href: `/app/asset/${x}`, sub2: `${bal4(bx)} ${x}` });
    out.push({ k: `${t} share`, logo: x, sub: "Price part", v: bp * (cm?.mBase ?? 1) * px, href: `/app/split?x=${x}`, sub2: `${bal4(bp)} shares` });
    out.push({ k: `${t} coupon`, logo: x, sub: termText(couponQ.find((q) => q.m.symbol === x) ?? null) ?? "Dividend part", v: bd * (cm?.poolPrice ?? 0), href: `/app/split?x=${x}`, sub2: `${bal4(bd)} coupons` });
    return out;
  }));

  return (
    <div className="pb-dock" style={{ "--color-lime": "#C8F560", "--color-lime-2": "#DCFF8A" } as React.CSSProperties}>
      <AssetsOverview
        ready={ready}
        address={publicKey?.toBase58() ?? null}
        total={combinedTotal + solVal + earn.total}
        cash={usdcAll}
        accounts={[
          { id: "holdings", k: "Holdings",
            sub: `${heldCount} asset${heldCount === 1 ? "" : "s"}`,
            v: usdcAll + solVal + rows.reduce((acc, [x]) => { const r = val(x); return acc + (r && r.total - r.dv > 0.005 ? r.total - r.dv : 0); }, 0),
            day: rows.reduce((acc, [x]) => { const r = val(x); return acc + (r && r.total - r.dv > 0.005 ? dayPnl(r.total - r.dv, ch(x)) ?? 0 : 0); }, 0) + (dayPnl(solVal, ch("SOL")) ?? 0) || null,
            help: "Coins and xStocks in this wallet. Open the Reader to look up Token-2022 xStock balances on mainnet for any address.",
            reader: true, listTitle: "Assets",
            items: holdingItems },
          { id: "trading", k: "Trading", sub: `${perpRows.length} perp position${perpRows.length === 1 ? "" : "s"}`, v: perpValue,
            day: perpRows.length ? perpRows.reduce((acc, r) => acc + r.view.pnl + r.view.funding, 0) : null,
            avail: pacct.balance ?? 0, inUse: perpEquity,
            help: "Your perps margin and open positions. Available is free margin; In use is the equity inside open positions. P&L here is the open P&L of those positions.",
            items: tradingItems },
          { id: "vault", k: "Split & coupon positions", sub: `${rows.length} stock${rows.length === 1 ? "" : "s"} in the vault`, v: v.owner ? total - cash : 0,
            day: rows.length ? rows.reduce((acc, [x]) => { const r = val(x); return acc + (r ? dayPnl(r.total, ch(x)) ?? 0 : 0); }, 0) : null,
            help: "Stocks you split in the vault. Each stock can sit as the xStock itself, as the share part (price only), or as the coupon part (dividends only). Today's P&L uses each stock's 24 hour price change.",
            onRefresh: () => v.refresh(),
            items: vaultItems },
          { id: "earn", k: "Liquidity & Earn", sub: `${earn.lines.length} position${earn.lines.length === 1 ? "" : "s"}`, v: earn.total, day: null,
            help: "LP tokens you hold, LP staked in Farms (with USDC rewards pending) and Earn vault shares, valued at each pool's reserves.",
            items: earn.lines.length ? earn.lines : [{ k: "Pools", logo: "USDC", sub: "Provide liquidity and earn fees", v: 0, href: "/app/pools", sub2: "No position" }] },
        ]}
        history={history}
      />
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}
