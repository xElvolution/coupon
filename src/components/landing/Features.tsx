"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { Logo } from "@/components/perps/parts";
import { CRYPTO } from "@/lib/crypto-list";
import FlatIcon from "@/components/v3/FlatIcon";
import { fmtPrice } from "@/components/ui/MarketList";
import { LEGAL } from "@/lib/legal";

const rise = { initial: { opacity: 0, y: 28 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "0px 0px -12% 0px" }, transition: { duration: 0.8, ease: [0.16, 1, 0.3, 1] as const } };
const pct = (v: number | null) => (v == null ? "" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(2)}%`);
const Chip = ({ children }: { children: React.ReactNode }) => <span className="rounded-full border border-lime/30 bg-lime/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-lime">{children}</span>;

function Card({ title, line, tag, className = "", children, delay = 0 }: { title: string; line: string; tag?: string; className?: string; children: React.ReactNode; delay?: number }) {
  return (
    <motion.article {...rise} transition={{ ...rise.transition, delay }} whileHover={{ y: -4 }} className={`group relative flex flex-col overflow-hidden rounded-[28px] border border-white/[0.08] bg-[linear-gradient(160deg,rgba(24,30,24,0.9),rgba(11,14,18,0.95))] p-6 sm:p-7 ${className}`}>
      <div className="pointer-events-none absolute -right-16 -top-16 h-44 w-44 rounded-full bg-lime/10 blur-3xl transition-opacity duration-500 group-hover:opacity-100 sm:opacity-60" />
      <div className="relative flex items-center gap-2"><h3 className="display text-[26px] leading-none">{title}</h3>{tag && <Chip>{tag}</Chip>}</div>
      <p className="relative mt-2 max-w-sm text-[14.5px] leading-6 text-dim">{line}</p>
      <div className="relative mt-6 flex-1">{children}</div>
    </motion.article>
  );
}

function Spark({ up = true, w = 220, h = 70 }: { up?: boolean; w?: number; h?: number }) {
  const pts = up ? [52, 48, 50, 42, 44, 36, 38, 30, 33, 24, 26, 16, 18, 10] : [10, 14, 12, 20, 18, 28, 26, 34, 32, 42, 40, 50, 48, 56];
  const d = pts.map((y, i) => `${i ? "L" : "M"}${(i / (pts.length - 1)) * w},${(y / 60) * h}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-full w-full" fill="none"><defs><linearGradient id={`g${up}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#c8f560" stopOpacity=".35" /><stop offset="1" stopColor="#c8f560" stopOpacity="0" /></linearGradient></defs>
      <path d={`${d} L${w},${h} L0,${h}Z`} fill={`url(#g${up})`} /><motion.path d={d} stroke="#c8f560" strokeWidth="2.2" strokeLinecap="round" initial={{ pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 1.6, ease: "easeOut" }} /></svg>
  );
}

function MiniRow({ sym, name, price, ch }: { sym: string; name: string; price: number | null; ch: number | null }) {
  return (
    <div className="flex items-center gap-3 py-2.5">
      <Logo symbol={sym} size={32} />
      <div className="min-w-0 flex-1"><div className="text-[14px] font-semibold text-ink">{sym.replace(/x$/, "")}</div><div className="truncate text-[11.5px] text-faint">{name}</div></div>
      <div className="text-right"><div className="fig text-[14px] text-ink">{price != null ? fmtPrice(price) : <span className="inline-block h-4 w-16 animate-pulse rounded bg-white/10" />}</div><div className={`fig text-[11.5px] ${ch == null ? "text-faint" : ch >= 0 ? "text-up" : "text-down"}`}>{pct(ch)}</div></div>
    </div>
  );
}

export function FeatureGrid() {
  const { assets } = useUniverse();
  const stocks = assets.filter((a) => a.kind === "stock").slice(0, 3);
  return (
    <section id="features" className="relative mx-auto max-w-7xl px-5 py-24 sm:px-8 sm:py-32">
      <motion.div {...rise} className="max-w-3xl">
        <div className="micro !text-[10px] text-lime">Everything in one app</div>
        <h2 className="display mt-4 text-[clamp(2.4rem,5.5vw,4.6rem)] leading-[0.98]">Stocks, crypto, perps and the income <em className="text-lime">stripped out of them.</em></h2>
        <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-dim">One wallet, one balance. Trade it, split it, earn on it, predict with it.</p>
      </motion.div>

      <div className="mt-14 grid gap-5 lg:grid-cols-6">
        <Card className="lg:col-span-3" title="Tokenized stocks" line="Buy real shares as tokens in any size, around the clock. Prices from Pyth, settled on Solana.">
          <div className="divide-y divide-white/[0.06]">{stocks.length ? stocks.map((a) => <MiniRow key={a.symbol} sym={a.symbol} name={a.name} price={a.price} ch={a.change24h} />) : [0, 1, 2].map((i) => <div key={i} className="h-[56px] animate-pulse rounded-xl bg-white/[0.04]" />)}</div>
        </Card>
        <Card className="lg:col-span-3" title="22 Solana coins" line="SOL, BTC, ETH, USDC, JUP, BONK, WIF and more. Live prices, one tap to trade.">
          <div className="relative -mx-6 overflow-hidden sm:-mx-7">
            {[0, 1].map((row) => (
              <div key={row} className="mb-3 flex gap-3" style={{ animation: `marq${row} ${34 + row * 8}s linear infinite`, width: "max-content" }}>
                {[...CRYPTO, ...CRYPTO, ...CRYPTO].map((c, i) => (
                  <span key={i} className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.04] py-1.5 pl-1.5 pr-4 text-[13px] font-medium text-ink"><Logo symbol={c.symbol} size={26} />{c.symbol}</span>
                ))}
              </div>
            ))}
            <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-[#0d1116] to-transparent" /><div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-[#0d1116] to-transparent" />
          </div>
          <style>{`@keyframes marq0{to{transform:translateX(-33.333%)}}@keyframes marq1{from{transform:translateX(-33.333%)}to{transform:none}}`}</style>
        </Card>

        <Card className="lg:col-span-2" title="Perps" line="Long or short stocks and crypto with leverage. Funding and open interest in plain view.">
          <div className="rounded-2xl border border-white/[0.07] bg-black/30 p-4">
            <div className="flex items-center justify-between text-[12px]"><span className="flex items-center gap-2 font-semibold text-ink"><Logo symbol="SOL" size={22} />SOL-PERP</span><span className="rounded bg-white/[0.07] px-1.5 text-[10px] font-semibold text-dim">10x</span></div>
            <div className="mt-3 h-[84px]"><Spark /></div>
            <div className="mt-3 grid grid-cols-2 gap-2"><span className="grid h-10 place-items-center rounded-xl bg-up text-[13px] font-bold text-bg">Long</span><span className="grid h-10 place-items-center rounded-xl bg-down text-[13px] font-bold text-white">Short</span></div>
          </div>
        </Card>
        <Card className="lg:col-span-2" title="Split and coupon" line="Cut a stock into its price and its dividend. Keep one, sell the other, recombine any time.">
          <div className="flex items-center justify-center gap-2.5 py-2">
            <div className="grid h-[88px] w-[74px] place-items-center rounded-2xl border border-white/10 bg-white/[0.05]"><div className="text-center"><Logo symbol="SPYx" size={30} /><div className="mt-1 text-[11px] font-semibold text-ink">SPY</div></div></div>
            <motion.svg initial={{ opacity: 0, x: -6 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: 0.5 }} width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#c8f560" strokeWidth="2" strokeLinecap="round"><path d="M5 12h14M13 6l6 6-6 6" /></motion.svg>
            <div className="space-y-2"><div className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-[12px] font-semibold text-ink">Share <span className="text-faint">price</span></div><div className="rounded-xl border border-lime/40 bg-lime/10 px-3 py-2 text-[12px] font-semibold text-lime">Coupon <span className="text-lime/60">income</span></div></div>
          </div>
        </Card>
        <Card className="lg:col-span-2" title="Dividends" line="A calendar of every payout, a replay of what you would have earned, and one tap to collect.">
          <div className="rounded-2xl border border-white/[0.07] bg-black/30 p-4">
            <div className="grid grid-cols-7 gap-1.5 text-center text-[10.5px] text-faint">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}{Array.from({ length: 21 }).map((_, i) => <span key={i} className={`grid h-7 place-items-center rounded-lg text-[11px] ${[4, 11, 16].includes(i) ? "bg-lime font-bold text-bg" : "bg-white/[0.04] text-dim"}`}>{i + 1}</span>)}</div>
          </div>
        </Card>

        <Card className="lg:col-span-2" title="Predict" line="Trade outcomes on real events. Buy Yes or No, cash out when it settles.">
          <div className="rounded-2xl border border-white/[0.07] bg-black/30 p-4">
            <div className="text-[13.5px] font-semibold leading-5 text-ink">Will NVDA close above its record this month?</div>
            <div className="mt-4 space-y-2.5">
              <div><div className="mb-1 flex justify-between text-[12px]"><span className="text-up">Yes</span><span className="fig text-ink">62¢</span></div><div className="h-2 rounded-full bg-white/[0.07]"><motion.div initial={{ width: 0 }} whileInView={{ width: "62%" }} viewport={{ once: true }} transition={{ duration: 1.1 }} className="h-2 rounded-full bg-up" /></div></div>
              <div><div className="mb-1 flex justify-between text-[12px]"><span className="text-down">No</span><span className="fig text-ink">38¢</span></div><div className="h-2 rounded-full bg-white/[0.07]"><motion.div initial={{ width: 0 }} whileInView={{ width: "38%" }} viewport={{ once: true }} transition={{ duration: 1.1 }} className="h-2 rounded-full bg-down" /></div></div>
            </div>
          </div>
        </Card>
        <Card className="lg:col-span-2" title="Yield" tag="Soon" line="Put idle cash to work without leaving the app. Earn on the dollars you are not trading.">
          <div className="grid h-[150px] place-items-center rounded-2xl border border-dashed border-lime/25 bg-lime/[0.04]"><span className="grid h-14 w-14 place-items-center rounded-full border border-lime/30 bg-lime/10 text-lime"><FlatIcon name="earn" size={26} /></span></div>
        </Card>
        <Card className="lg:col-span-2" title="One wallet" line="Sign in with Google, email, X or Phantom. A wallet is created for you in seconds.">
          <div className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-black/30 p-4">
            {[["Google", "G"], ["Email", "@"], ["X", "X"], ["Phantom", "P"]].map(([l, g], i) => (
              <motion.div key={l} initial={{ opacity: 0, x: 12 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: 0.15 * i }} className={`flex h-11 items-center gap-3 rounded-xl border px-3.5 text-[13.5px] ${i === 0 ? "border-lime/40 bg-lime/10 font-semibold text-ink" : "border-white/[0.08] text-dim"}`}><span className="grid h-6 w-6 place-items-center rounded-md bg-white/10 text-[11px] font-bold text-ink">{g}</span>{l}</motion.div>
            ))}
          </div>
        </Card>
      </div>
    </section>
  );
}

export function LiveMarkets() {
  const { assets } = useUniverse();
  const live = assets.filter((a) => a.price != null);
  const rows = [...live.filter((a) => a.kind === "stock").slice(0, 4), ...live.filter((a) => a.kind !== "stock").sort((a, b) => (b.change24h ?? 0) - (a.change24h ?? 0)).slice(0, 4)];
  return (
    <section id="markets" className="relative mx-auto max-w-7xl px-5 pb-24 sm:px-8 sm:pb-32">
      <div className="grid items-center gap-12 lg:grid-cols-[0.9fr_1.1fr]">
        <motion.div {...rise}>
          <div className="micro !text-[10px] text-lime">Live markets</div>
          <h2 className="display mt-4 text-[clamp(2.2rem,4.6vw,3.8rem)] leading-[1]">Prices that never sleep.</h2>
          <p className="mt-5 max-w-md text-[17px] leading-relaxed text-dim">Powered by Pyth, the oracle behind much of Solana. Stocks follow the market, crypto trades 24/7.</p>
          <Link href="/app/markets" className="btn btn-lime mt-8 h-[52px] px-7 text-[15px]">Browse markets <span className="arr">→</span></Link>
        </motion.div>
        <motion.div {...rise} className="rounded-[28px] border border-white/[0.08] bg-[linear-gradient(160deg,rgba(24,30,24,0.9),rgba(11,14,18,0.95))] p-4 sm:p-6">
          <div className="mb-2 flex gap-2 text-[12px]">{["All", "Stocks", "Crypto", "Gainers"].map((t, i) => <span key={t} className={`rounded-full px-3.5 py-1.5 font-semibold ${i === 0 ? "bg-ink text-bg" : "bg-white/[0.06] text-dim"}`}>{t}</span>)}</div>
          <div className="divide-y divide-white/[0.06]">{rows.length ? rows.map((a) => <MiniRow key={a.symbol} sym={a.symbol} name={a.name} price={a.price} ch={a.change24h} />) : Array.from({ length: 6 }).map((_, i) => <div key={i} className="my-2 h-[44px] animate-pulse rounded-xl bg-white/[0.04]" />)}</div>
        </motion.div>
      </div>
    </section>
  );
}

export function HowItWorks() {
  const steps = [["Sign in", "Google, email, X or Phantom. Your wallet is ready in seconds.", "shield"], ["Add funds", "Deposit USDC to your account. It shows up right away.", "deposit"], ["Trade and earn", "Buy stocks and crypto, open perps, split for income or predict an outcome.", "convert"]] as const;
  return (
    <section id="how" className="relative mx-auto max-w-7xl px-5 pb-24 sm:px-8 sm:pb-32">
      <motion.div {...rise} className="max-w-2xl"><div className="micro !text-[10px] text-lime">How it works</div><h2 className="display mt-4 text-[clamp(2.2rem,4.6vw,3.8rem)] leading-[1]">Up and running in a minute.</h2></motion.div>
      <div className="relative mt-12 grid gap-5 md:grid-cols-3">
        <div className="pointer-events-none absolute left-[16%] right-[16%] top-[34px] hidden h-px border-t border-dashed border-lime/30 md:block" />
        {steps.map(([t, l, ico], i) => (
          <motion.div key={t} {...rise} transition={{ ...rise.transition, delay: i * 0.12 }} className="relative rounded-[24px] border border-white/[0.08] bg-white/[0.025] p-6">
            <span className="relative grid h-[68px] w-[68px] place-items-center rounded-full border border-lime/30 bg-[#0d1116] text-lime shadow-[0_0_40px_-10px_rgba(200,245,96,0.6)]"><FlatIcon name={ico} size={28} /><span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-lime text-[12px] font-bold text-bg">{i + 1}</span></span>
            <h3 className="mt-5 text-[20px] font-semibold text-ink">{t}</h3><p className="mt-1.5 text-[14.5px] leading-6 text-dim">{l}</p>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

export function Security() {
  const items = [["Your keys, your funds", "COUPON never holds your money. Every transaction is signed by you."], ["Prices you can check", "Pyth oracle prices with Jupiter as a cross check. Every market links to its onchain source."], ["Open on Solana", "Programs and tokens are public. Look any of it up on Solscan."], ["Safer sign in", "Privy handles login and embedded wallets. Set an anti-phishing code and export your wallet any time."]];
  return (
    <section id="security" className="relative mx-auto max-w-7xl px-5 pb-24 sm:px-8 sm:pb-32">
      <div className="relative overflow-hidden rounded-[32px] border border-lime/15 bg-[radial-gradient(120%_140%_at_0%_0%,rgba(200,245,96,0.12),transparent_55%),#0b0e12] p-7 sm:p-12">
        <motion.div {...rise} className="max-w-2xl"><div className="micro !text-[10px] text-lime">Security and trust</div><h2 className="display mt-4 text-[clamp(2.2rem,4.6vw,3.8rem)] leading-[1]">Built so you stay in control.</h2></motion.div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {items.map(([t, l], i) => (
            <motion.div key={t} {...rise} transition={{ ...rise.transition, delay: i * 0.08 }} className="flex gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-5"><span className="mt-0.5 text-lime"><FlatIcon name="shield" size={22} /></span><div><div className="text-[16px] font-semibold text-ink">{t}</div><div className="mt-1 text-[14px] leading-6 text-dim">{l}</div></div></motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function SiteFooterLinks() {
  return (
    <div className="mx-auto mt-10 flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-line px-6 pt-6 text-[13px] text-dim">
      <div className="flex flex-wrap gap-x-6 gap-y-2">{Object.entries(LEGAL).map(([k, v]) => <Link key={k} href={`/legal/${k}`} className="hover:text-ink">{v.title}</Link>)}</div>
      <span className="text-faint">Trading involves risk. You can lose what you put in.</span>
    </div>
  );
}

/** asks once; the answer is kept on this device */
export function CookieBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(!localStorage.getItem("coupon.cookie")); }, []);
  if (!show) return null;
  const set = (v: string) => { localStorage.setItem("coupon.cookie", v); setShow(false); };
  return (
    <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 1.2, duration: 0.6 }} className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-[560px] rounded-3xl border border-white/10 bg-[#0d1116]/95 p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl">
      <div className="text-[15px] font-semibold text-ink">We use a few cookies</div>
      <p className="mt-1 text-[13px] leading-5 text-dim">Essential ones keep you signed in. Optional ones remember your choices. No ads. <Link href="/legal/cookies" className="text-lime underline-offset-2 hover:underline">Learn more</Link></p>
      <div className="mt-4 flex gap-2.5"><button onClick={() => set("essential")} className="btn btn-line h-11 flex-1 text-[14px]">Essential only</button><button onClick={() => set("all")} className="btn btn-lime h-11 flex-1 text-[14px]">Accept all</button></div>
    </motion.div>
  );
}
