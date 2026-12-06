"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Stat, KV, usd, amt, ago, DASH, Note, txUrl, marketOf, ActionPanel, PanelTabs } from "@/components/pools/kit";
import { HowItWorks } from "@/components/pools/HowItWorks";
import { TokenDot, TxModal } from "@/components/app/ui";
import { useCouponQuote, useTermActivity, useTermData, useTermWallet, type TermTrade } from "@/components/term/useTerm";
import { TradeSheet, TermAddSheet, TermRemoveSheet } from "@/components/term/TermSheets";
import { fmtApy, fmtDays } from "@/components/term/CouponTerm";
import { solscanAddrUrl } from "@/lib/network";

/** price path from today to the payout date at today's implied yield, against the payouts it converges to */
function Convergence({ face, apy, payoutTs, price }: { face: number; apy: number; payoutTs: number; price: number }) {
  const now = Date.now() / 1000;
  const T = Math.max(1, (payoutTs - now) / 86400);
  const W = 320, H = 120, pad = 8;
  const pts = Array.from({ length: 41 }, (_, i) => { const d = (T * i) / 40; return { d, p: face / Math.pow(1 + apy, (T - d) / 365) }; });
  const lo = Math.min(price, pts[0].p) * 0.995, hi = face * 1.003;
  const X = (d: number) => (d / T) * W, Y = (p: number) => H - pad - ((p - lo) / (hi - lo)) * (H - 2 * pad);
  const path = pts.map((q, i) => `${i ? "L" : "M"}${X(q.d).toFixed(1)},${Y(q.p).toFixed(1)}`).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[120px] w-full" preserveAspectRatio="none" role="img" aria-label="Coupon price converging to its payouts by the payout date">
        <line x1="0" x2={W} y1={Y(face)} y2={Y(face)} stroke="currentColor" strokeDasharray="4 4" className="text-faint" vectorEffect="non-scaling-stroke" />
        <path d={`${path} L${W},${H} L0,${H} Z`} fill="currentColor" className="text-up/10" />
        <path d={path} fill="none" stroke="currentColor" strokeWidth="2" className="text-up" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex justify-between text-[11px] text-faint"><span>Today {usd(price, 4)}</span><span>Payouts {usd(face, 4)} in {Math.ceil(T)}d</span></div>
    </div>
  );
}

function TradeRow({ t, under }: { t: TermTrade; under: string }) {
  const lbl = { sell: "Sell", buy: "Buy", add: "Add", remove: "Remove", income: "Income", terms: "Terms" }[t.kind];
  const tone = t.kind === "buy" || t.kind === "add" ? "text-up" : t.kind === "sell" || t.kind === "remove" ? "text-down" : "text-ink";
  const body = t.kind === "income" ? `${amt(t.x ?? 0, 8)} dividend income` : t.kind === "terms" ? `payouts updated to ${usd(t.usdc, 4)}` : `${amt(t.coupons)} ${under} coupons · ${usd(t.usdc)}${t.apyAfter != null ? ` · ${fmtApy(t.apyAfter)}` : ""}`;
  return (
    <a href={txUrl(t.sig)} target="_blank" rel="noreferrer" className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-2 border-b border-line py-2 text-[12.5px] last:border-0 hover:bg-surface-2/60">
      <span className={`font-semibold ${tone}`}>{lbl}</span><span className="fig truncate text-ink">{body}</span><span className="text-right text-[11.5px] text-faint">{t.ts ? ago(t.ts) : ""} ↗</span>
    </a>
  );
}

export default function CouponPage() {
  const symbol = String(useParams()?.symbol ?? "");
  const { data, reload } = useTermData();
  const q = useCouponQuote(symbol);
  const w = useTermWallet(symbol);
  const acts = useTermActivity(symbol);
  const [sheet, setSheet] = useState<"buy" | "sell" | "add" | "remove" | null>(null);
  const [tab, setTab] = useState<"buy" | "sell" | "add" | "remove">("buy");
  const m = q?.m;
  const s = m?.pool ?? null;
  const done = () => { reload(); w.refresh(); };
  const held = Number(w.coupons) / 1e8;
  const lpShare = s && s.supply > 0 ? Number(w.lp) / 1e8 / s.supply : 0;
  const maturity = useMemo(() => (m?.maturity ? new Date(m.maturity * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null), [m?.maturity]);
  if (!m) return <div className="mx-auto max-w-[1160px] px-3 py-10"><Note>{data ? "No coupon for this market." : "Loading coupon…"} <Link className="font-semibold text-lime" href="/app/coupons">All coupons</Link></Note></div>;
  const under = m.under;
  const couponsCard = (actions: boolean) => (
    <section className="rounded-[14px] border border-line px-3 py-2">
      <div className="flex items-center justify-between"><h2 className="text-[14px] font-semibold text-ink">Your coupons</h2>{!w.v.owner && <span className="text-[11.5px] text-faint">Connect a wallet to see them</span>}</div>
      <div className="divide-y divide-line">
        <KV k="Held" v={amt(held)} />
        <KV k="Value at pool price" v={q.price ? usd(held * q.price) : DASH} />
        <KV k="Expected payouts" v={q.face ? usd(held * q.face) : DASH} accent />
        <KV k="Fixed yield LP" v={s ? `${amt(Number(w.lp) / 1e8, 6)}${lpShare ? ` · ${(lpShare * 100).toFixed(2)}%` : ""}` : DASH} />
      </div>
      {actions && s && (
        <div className="mt-2 grid grid-cols-2 gap-2 pb-1">
          <button onClick={() => setSheet("add")} className="h-11 rounded-full bg-surface-3 text-[14px] font-semibold text-ink">Add liquidity</button>
          <button onClick={() => setSheet("remove")} className="h-11 rounded-full bg-surface-3 text-[14px] font-semibold text-ink">Remove</button>
        </div>
      )}
    </section>
  );
  const payout = () => (
    <section className="rounded-[14px] border border-line px-3 py-2">
      <h2 className="text-[14px] font-semibold text-ink">Payout schedule</h2>
      {m.terms ? (
        <div className="divide-y divide-line">
          {m.terms.payouts.map((p) => (
            <div key={p.at} className="flex items-center justify-between py-2 text-[13px]">
              <span className="text-dim">{new Date(p.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} <span className="text-[11px] text-faint">{p.kind}</span></span>
              <span className="fig text-ink">{usd(p.usd, 4)}</span>
            </div>
          ))}
          <KV k="Projected today" v={usd(m.terms.face, 4)} accent />
          {s && Math.abs(s.face - m.terms.face) > 1e-4 && <p className="py-2 text-[11px] leading-relaxed text-faint">Posted on chain is the payout figure the pool prices against. Projected today is the latest dividend estimate. The keeper reposts on chain when they differ by more than 0.5% or a payout date passes.</p>}
        </div>
      ) : <p className="py-2 text-[12.5px] text-dim">No dividends projected before maturity.</p>}
    </section>
  );
  return (
    <div className="mx-auto w-full max-w-[1160px] pb-dock">
      <div className="flex items-center gap-2 px-3 pt-3">
        <Link href="/app/coupons" aria-label="Back to coupons" className="-ml-2 grid h-11 w-11 place-items-center rounded-full text-dim hover:text-ink"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg></Link>
        <TokenDot m={marketOf(m)} size={30} badge="d" />
        <div className="min-w-0 flex-1">
          <h1 className="whitespace-nowrap text-[16px] font-semibold leading-6 text-ink sm:text-[18px]">{under} coupon</h1>
          <div className="line-clamp-2 text-[12px] leading-4 text-dim">{m.name} dividends{maturity ? ` until ${maturity}` : ""}</div>
        </div>
        <HowItWorks topic="coupons" />
      </div>
      <div className="md:mx-3 md:mt-4 md:grid md:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)] md:items-start md:gap-6">
        <div className="min-w-0">
          <div className="mx-3 mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5 rounded-[14px] bg-surface-2 px-3 py-2.5 md:mx-0 md:mt-0">
            <Stat k="Price" v={usd(q.price, 4)} sub="per coupon" />
            <Stat k="Implied yield" v={fmtApy(q.apy)} tone={q.apy != null ? (q.apy < 0 ? "down" : "up") : undefined} />
            <Stat k="Pays in" v={fmtDays(q.paysInDays)} sub={q.nextInDays != null ? `next in ${q.nextInDays}d` : undefined} />
            <Stat k="Posted on chain" v={usd(q.face, 4)} sub="per coupon" />
            <Stat k="Discount" v={q.price && q.face ? `${(((q.face - q.price) / q.face) * 100).toFixed(2)}%` : DASH} sub="to payouts" />
            <Stat k="Pool liquidity" v={s && q.termPrice ? usd(s.ru + s.rd * q.termPrice, 0) : DASH} />
          </div>
          {s && q.apy != null && q.face && q.price ? (
            <section className="mx-3 mt-3 rounded-[14px] border border-line px-3 py-2 md:mx-0">
              <div className="flex items-center justify-between text-[12px]"><span className="font-semibold text-ink">Price converges to the payouts</span><a className="text-dim hover:text-ink" href={solscanAddrUrl(s.address)} target="_blank" rel="noreferrer">Pool account ↗</a></div>
              <Convergence face={q.face} apy={q.apy} payoutTs={s.payoutTs} price={q.price} />
            </section>
          ) : (
            <div className="mx-3 mt-3 md:mx-0"><Note>{q.paysInDays == null ? `${under} has no dividend projected before this coupon matures, so there is nothing to price.` : "This coupon has no fixed yield pool yet."}</Note></div>
          )}
          {s && (
            <div className="mx-3 mt-3 grid grid-cols-2 gap-2 md:hidden">
              <button onClick={() => setSheet("buy")} className="btn btn-lime h-12 rounded-full text-[14.5px] font-semibold">Buy · lock {fmtApy(q.termApy)}</button>
              <button onClick={() => setSheet("sell")} className="h-12 rounded-full bg-surface-3 text-[14.5px] font-semibold text-ink">Sell early</button>
            </div>
          )}
          <div className="mt-3 grid gap-3 px-3 md:hidden">
            {payout()}
            {couponsCard(true)}
          </div>
          <div className="mx-3 mt-3 hidden md:mx-0 md:block">{payout()}</div>
          {s && (
            <section className="mx-3 mt-3 rounded-[14px] border border-line px-3 py-2 md:mx-0">
              <h2 className="text-[14px] font-semibold text-ink">Pool</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 sm:gap-x-6">
                <KV k="Coupons in pool" v={amt(s.rd, 4)} />
                <KV k="USDC in pool" v={usd(s.ru)} />
                <KV k="Volume (all time)" v={usd(s.volume)} />
                <KV k="Trades" v={String(s.trades)} />
                <KV k="Dividend income held for LPs" v={`${amt(s.incomeX, 8)} ${symbol}`} />
                <KV k="Fee" v="0.30% to LPs" />
              </div>
              {q.cpmmPrice != null && (
                <p className="mt-1 pb-1 text-[11.5px] leading-relaxed text-faint">
                  The constant product {under}-D/USDC pool quotes {usd(q.cpmmPrice, 4)}, an implied yield of {fmtApy(q.cpmmApy)} over the same {fmtDays(q.paysInDays)}. It does not price the wait, so the two can differ. <Link className="font-semibold text-lime" href={`/app/pools/${symbol}-d`}>Open that pool</Link>
                </p>
              )}
            </section>
          )}
          {s && (
            <section className="mx-3 mt-3 md:mx-0">
              <h2 className="text-[14px] font-semibold text-ink">Activity</h2>
              {acts == null ? <p className="mt-1 text-[12.5px] text-dim">Loading…</p> : acts.length ? <div className="mt-1">{acts.map((t, i) => <TradeRow key={`${t.sig}${i}`} t={t} under={under} />)}</div> : <p className="mt-1 text-[12.5px] text-dim">No trades yet.</p>}
            </section>
          )}
        </div>
        {s && (
          <ActionPanel>
            <PanelTabs items={[["buy", "Buy"], ["sell", "Sell early"], ["add", "Add LP"], ["remove", "Remove"]]} value={tab} onChange={(k) => setTab(k as "buy" | "sell" | "add" | "remove")} />
            {tab === "buy" && <TradeSheet symbol={symbol} under={under} s={s} mode="buy" variant="panel" open onClose={() => {}} onDone={done} />}
            {tab === "sell" && <TradeSheet symbol={symbol} under={under} s={s} mode="sell" variant="panel" open onClose={() => {}} onDone={done} />}
            {tab === "add" && <TermAddSheet symbol={symbol} under={under} s={s} variant="panel" open onClose={() => {}} onDone={done} />}
            {tab === "remove" && <TermRemoveSheet symbol={symbol} under={under} s={s} variant="panel" open onClose={() => {}} onDone={done} />}
            {couponsCard(false)}
          </ActionPanel>
        )}
      </div>
      {s && <>
        <TradeSheet symbol={symbol} under={under} s={s} mode="buy" open={sheet === "buy"} onClose={() => setSheet(null)} onDone={done} />
        <TradeSheet symbol={symbol} under={under} s={s} mode="sell" open={sheet === "sell"} onClose={() => setSheet(null)} onDone={done} />
        <TermAddSheet symbol={symbol} under={under} s={s} open={sheet === "add"} onClose={() => setSheet(null)} onDone={done} />
        <TermRemoveSheet symbol={symbol} under={under} s={s} open={sheet === "remove"} onClose={() => setSheet(null)} onDone={done} />
      </>}
      <TxModal tx={w.v.tx} onClose={w.v.closeTx} />
    </div>
  );
}
