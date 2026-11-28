"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useWallet } from "@solana/wallet-adapter-react";
import { useMarkets } from "@/components/useMarkets";
import { useVault } from "@/components/useVault";
import { GasNote, TokenDot, TxModal } from "@/components/app/ui";
import { Logo as TokenLogo } from "@/components/perps/parts";
import Icon3D, { type Icon3DName } from "@/components/v3/Icon3D";
import { ActionOrb, type Act } from "@/components/v3/Actions";
import { CountUp } from "@/components/v3/Hero";
import { Eye, Fact, Info, Segment, Sheet, money, useHidden } from "@/components/v3/ui";
import { units, usd, short } from "@/lib/format";
import { getJSON } from "@/lib/api";
import { USDC_DECIMALS, X_DECIMALS, fromRaw } from "@/lib/vault/sdk";
import { explorerTx } from "@/lib/vault/deployment";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { useTrader } from "@/components/predict/TraderProvider";
import { usePerpsAccount, usePerpsState } from "@/components/perps/usePerps";
import { positionView } from "@/components/perps/view";
import { perpsClient } from "@/lib/perps/config";
import { errorText } from "@/lib/perps/sdk";
import { PublicKey } from "@solana/web3.js";

interface Holding { x: string; mint: string; baseUnits: number; uiAmount: number }

export default function Portfolio() {
  const { get } = useMarkets();
  const v = useVault();
  const { publicKey } = useWallet();
  const [chain, setChain] = useState<{ state: "idle" | "loading" | "ok" | "err"; h: Holding[] }>({ state: "idle", h: [] });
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

  useEffect(() => {
    if (!publicKey) { setChain({ state: "idle", h: [] }); return; }
    setChain({ state: "loading", h: [] });
    getJSON<{ ok: boolean; holdings: typeof chain.h }>(`/api/holdings?owner=${publicKey.toBase58()}`)
      .then((j) => setChain(j.ok ? { state: "ok", h: j.holdings } : { state: "err", h: [] }))
      .catch(() => setChain({ state: "err", h: [] }));
  }, [publicKey]);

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

  const [tab, setTab] = useState<"holdings" | "perps" | "predict" | "activity">("holdings");
  const [mainnet, setMainnet] = useState(false);
  const { hide, toggle } = useHidden();
  const accounts: [string, number, Icon3DName][] = [
    ["Trading", perpValue, "bolt"],
    ["Predict", predValue + trader.usdc, "orb"],
    ["Vault", v.owner ? total : 0, "ticket"],
  ];
  const yieldPct = combinedTotal > 0 ? combinedProjected / combinedTotal : 0;

  return (
    <div className="mx-auto max-w-[760px]">
      <div className="flex flex-col items-center text-center">
        <Icon3D name="wallet" size={76} mode="auto" float />
        <div className="mt-3 flex items-center gap-1 text-[13px] text-dim">Total assets<Eye hide={hide} onClick={toggle} /></div>
        <div className="fig text-[44px] font-semibold leading-none text-ink sm:text-[54px]"><CountUp v={combinedTotal} hide={hide} /></div>
        <div className="fig mt-2 text-[12.5px] text-faint">Cash {money((v.owner ? cash : 0) + tradingCash, hide)}</div>
        <div className="mt-6 flex items-start justify-center gap-4 sm:gap-6">
          {([{ label: "Deposit", ico: "deposit", href: "/app/faucet" }, { label: "Convert", ico: "swap", href: "/app/trade" }, { label: "Split", ico: "split", href: "/app/split" }, { label: "Send", ico: "share", soon: true }] as Act[]).map((a, i) => <ActionOrb key={a.label} a={a} i={i} />)}
        </div>
      </div>

      <div className="mt-8 grid grid-cols-3 gap-2 sm:gap-3">
        {accounts.map(([k, val, ico]) => (
          <div key={k} className="glass flex flex-col items-center rounded-[22px] px-2 py-4 text-center">
            <Icon3D name={ico} size={34} />
            <div className="mt-1.5 text-[11.5px] text-faint">{k}</div>
            <div className="fig mt-0.5 text-[15px] font-semibold text-ink">{money(val, hide)}</div>
          </div>
        ))}
      </div>

      <div className="glass lime-glow relative mt-4 overflow-hidden rounded-[26px] px-5 py-4">
        <div className="flex items-center justify-center gap-1 text-[12.5px] font-semibold text-lime">
          Dividend income
          <Info title="Dividend income" size={14}><p>Ready is read from your vault on chain. 12 mo. Est. projects each stock&apos;s last year of dividends.</p></Info>
        </div>
        <div className="mt-3 grid grid-cols-3 text-center">
          <div><div className="fig text-[18px] font-semibold text-ink">{money(claim, hide)}</div><div className="text-[11px] text-faint">Ready</div></div>
          <div className="border-x border-dashed border-white/10"><div className="fig text-[18px] font-semibold text-lime">{money(combinedProjected, hide)}</div><div className="text-[11px] text-faint">12 mo. Est.</div></div>
          <div><div className="fig text-[18px] font-semibold text-ink">{(yieldPct * 100).toFixed(2)}%</div><div className="text-[11px] text-faint">Yield</div></div>
        </div>
      </div>
      {v.owner && <div className="mt-3"><GasNote sol={v.sol} /></div>}

      <Segment id="pf-tab" value={tab} onChange={setTab} items={[["holdings", "Holdings"], ["perps", `Perps${perpRows.length ? ` ${perpRows.length}` : ""}`], ["predict", `Predict${predPositions.length ? ` ${predPositions.length}` : ""}`], ["activity", "Activity"]] as const} className="mb-4 mt-8" />

      {tab === "holdings" && (
        <div className="glass rounded-[26px] p-1.5 sm:p-2">
          {rows.length === 0 ? (
            <div className="flex flex-col items-center py-10 text-center">
              <Icon3D name="split" size={56} />
              <div className="mt-2 text-[13.5px] text-dim">No holdings yet</div>
              <div className="mt-4 flex gap-2">
                <Link href="/app/faucet" className="glass inline-flex h-10 items-center rounded-full px-4 text-[12.5px] font-semibold text-ink">Get test funds</Link>
                <Link href="/app/split" className="btn btn-lime h-10 rounded-full px-4 text-[12.5px]">Split a stock</Link>
              </div>
            </div>
          ) : rows.map(([x, p]) => {
            const m = get(x);
            const r = val(x);
            return (
              <div key={x} className="rounded-2xl px-3 py-3 hover:bg-white/[0.03]">
                <div className="flex items-center gap-3">
                  {m && <TokenDot m={m} size={38} />}
                  <div className="min-w-0 flex-1"><div className="text-[14.5px] font-semibold text-ink">{m?.under ?? x}</div><div className="truncate text-[12px] text-faint">{m?.name}</div></div>
                  <div className="fig text-right text-[14.5px] font-semibold text-ink">{money(r?.total ?? null, hide)}</div>
                </div>
                <div className="mt-2.5 flex items-center gap-2 pl-[50px] text-[11.5px]">
                  <span className="fig rounded-full bg-white/[0.05] px-2 py-1 text-dim">Stock {units(f(p.x), 2)}</span>
                  <span className="fig rounded-full bg-white/[0.05] px-2 py-1 text-dim">Share {units(f(p.p), 2)}</span>
                  <span className="fig rounded-full bg-lime/10 px-2 py-1 text-lime">Coupon {units(f(p.d), 2)}</span>
                  <Link href={`/app/trade?x=${x}`} className="ml-auto font-semibold text-lime">Trade</Link>
                </div>
              </div>
            );
          })}
          <button onClick={() => setMainnet(true)} className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-2xl py-3 text-[12px] text-faint hover:text-ink">Mainnet xStocks <span aria-hidden>›</span></button>
        </div>
      )}

      {tab === "perps" && (
        <div className="glass rounded-[26px] p-1.5 sm:p-2">
          {perpMsg && <div className="px-3 py-2 text-center text-[12px] text-dim">{perpMsg}</div>}
          {perpRows.length === 0 ? (
            <div className="flex flex-col items-center py-10 text-center">
              <Icon3D name="bolt" size={56} />
              <div className="mt-2 text-[13.5px] text-dim">No open positions</div>
              <Link href="/app/perps" className="btn btn-lime mt-4 h-10 rounded-full px-5 text-[12.5px]">Open perps</Link>
            </div>
          ) : perpRows.map((r) => {
            const { p, m, view } = r;
            const long = p.side === 0;
            const net = view.pnl + view.funding;
            return (
              <div key={p.address.toBase58()} className="rounded-2xl px-3 py-3">
                <div className="flex items-center gap-3">
                  <TokenLogo symbol={m.symbol} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5"><span className="text-[14.5px] font-semibold text-ink">{m.underlying}</span><span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${long ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>{long ? "Long" : "Short"} {view.lev.toFixed(1)}x</span></div>
                    <div className="fig text-[12px] text-faint">{usd(view.size)} · Liq. ${view.liq.toFixed(2)}</div>
                  </div>
                  <div className="text-right">
                    <div className={`fig text-[14.5px] font-semibold ${net >= 0 ? "text-up" : "text-down"}`}>{net >= 0 ? "+" : ""}{usd(net)}</div>
                    <div className={`fig text-[11.5px] ${view.roe >= 0 ? "text-up" : "text-down"}`}>{view.roe >= 0 ? "+" : ""}{(view.roe * 100).toFixed(2)}%</div>
                  </div>
                </div>
                <div className="mt-2.5 flex items-center justify-between pl-[48px]">
                  <span className="fig text-[11.5px] text-faint">Entry ${view.entry.toFixed(2)} · Mark ${view.mark.toFixed(2)}</span>
                  <button type="button" disabled={closing === p.address.toBase58()} onClick={() => closePerp(r)} className="h-8 rounded-full bg-white/[0.06] px-3.5 text-[11.5px] font-semibold text-ink hover:text-down disabled:opacity-60">{closing === p.address.toBase58() ? "Closing" : "Close"}</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === "predict" && (
        <div className="glass rounded-[26px] p-1.5 sm:p-2">
          {predPositions.length === 0 ? (
            <div className="flex flex-col items-center py-10 text-center">
              <Icon3D name="orb" size={56} />
              <div className="mt-2 text-[13.5px] text-dim">No tickets yet</div>
              <Link href="/app/predictions" className="btn btn-lime mt-4 h-10 rounded-full px-5 text-[12.5px]">Explore</Link>
            </div>
          ) : predPositions.map((pos) => {
            const valNow = pos.shares * (pos.markCents / 100);
            const pnl = valNow - pos.costUsd;
            return (
              <Link key={pos.id} href={`/app/predictions/${pos.marketId}`} className="flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-white/[0.03]">
                <TokenLogo symbol={pos.symbol} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-semibold text-ink">{pos.title}</div>
                  <div className="fig text-[12px] text-faint"><span className={pos.side === "YES" ? "text-up" : "text-down"}>{pos.side}</span> · {units(pos.shares, 1)} @ {pos.avgPriceCents}¢</div>
                </div>
                <div className="text-right">
                  <div className="fig text-[14px] font-semibold text-ink">{usd(valNow)}</div>
                  <div className={`fig text-[11.5px] ${pnl >= 0 ? "text-up" : "text-down"}`}>{pnl >= 0 ? "+" : ""}{usd(pnl)}</div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {tab === "activity" && (
        <div className="glass rounded-[26px] p-1.5 sm:p-2">
          {hist.length === 0 ? <div className="py-10 text-center text-[13px] text-faint">No activity yet</div> : hist.slice(0, 14).map((r) => (
            <a key={r.sig} href={explorerTx(r.sig)} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-white/[0.03]">
              {get(r.symbol) ? <TokenDot m={get(r.symbol)!} size={32} badge={r.badge} /> : <span className="h-8 w-8 rounded-full bg-white/5" />}
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold capitalize text-ink">{r.title ?? r.action}</div>
                <div className="fig truncate text-[12px] text-faint">{r.lines[r.lines.length - 1]?.[1]}</div>
              </div>
              <span className="text-[12px] text-faint">↗</span>
            </a>
          ))}
        </div>
      )}

      <Sheet open={mainnet} onClose={() => setMainnet(false)} title="Mainnet xStocks">
        <div className="text-[13px]">
          {!publicKey && <p className="text-center text-dim">Connect a wallet to read its mainnet xStocks.</p>}
          {chain.state === "loading" && <p className="text-center text-dim">Reading mainnet</p>}
          {chain.state === "err" && <p className="text-center text-dim">Read failed. Try again shortly.</p>}
          {chain.state === "ok" && chain.h.length === 0 && <p className="text-center text-dim">None found at {short(publicKey!.toBase58())}</p>}
          {chain.h.map((h) => <Fact key={h.x} k={h.x} v={units(h.uiAmount, 4)} />)}
          <p className="mt-3 text-center text-[11.5px] text-faint">Read only, from Solana mainnet.</p>
        </div>
      </Sheet>
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}
