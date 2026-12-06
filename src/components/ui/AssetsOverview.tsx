"use client";
import { StoqGlyph, StoqWordmark } from "@/components/brand/Stoq";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLoginHint, useWallet } from "@/lib/wallet";
import { openDeposit } from "@/components/app/DepositSheet";
import FlatIcon, { type FlatName } from "@/components/v3/FlatIcon";
import { Logo } from "@/components/perps/parts";
import { Info, Sheet } from "@/components/v3/ui";
import { EmptyArt } from "@/components/ui/EmptyArt";
import { NetGrid } from "@/components/ui/NetGrid";
import { HeroCard } from "@/components/ui/HeroCard";
import { AccountCard, ListCard, ListRow, ScrollCards, SectionHeader, SkelBar } from "@/components/ui/shell";
import { useUniverse } from "@/components/ui/useUniverse";
import { Donut } from "@/components/ui/Donut";
import { usd } from "@/components/studio/ui";

export type Line = { k: string; sub: string; v: number; href: string; logo?: string; pnl?: number | null; sub2?: string };
export type Account = { id: string; k: string; sub: string; v: number; day: number | null; avail?: number; inUse?: number; help: string; items: Line[]; onRefresh?: () => void; reader?: boolean; listTitle?: string };
export type HistCat = "deposit" | "withdraw" | "transfer" | "trade" | "dividend";
export type Hist = { id: string; at: number; title: string; kind: string; cat: HistCat; acct: "holdings" | "trading"; asset: string; amount: string; sign: 1 | -1 | 0; url: string };

const ACTS: { label: string; ico: FlatName; href?: string; deposit?: boolean; note?: string }[] = [
  { label: "Add", ico: "deposit", deposit: true },
  { label: "Cash out", ico: "withdraw", note: "Withdrawals open soon" },
  { label: "Transfer", ico: "transfer", note: "Transfers open soon" },
  { label: "Swap", ico: "convert", href: "/app/trade" },
  { label: "Yield", ico: "earn", note: "Earn opens soon" },
];

const Chev = ({ down = false }: { down?: boolean }) => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ transform: down ? "rotate(90deg)" : undefined, transition: "transform .2s" }}><path d="M9 6l6 6-6 6" /></svg>;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

type Held = { x: string; mint: string; baseUnits: number; uiAmount: number };

/** read only: Token-2022 xStock balances and live multipliers of any mainnet address (/api/holdings) */
function ReaderSheet({ open, onClose, initial }: { open: boolean; onClose: () => void; initial: string | null }) {
  const [addr, setAddr] = useState(initial ?? "");
  const [st, setSt] = useState<{ state: "idle" | "loading" | "ok" | "err"; h: Held[]; for?: string }>({ state: "idle", h: [] });
  useEffect(() => { if (open && !addr && initial) setAddr(initial); }, [open, initial, addr]);
  const valid = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr.trim());
  const read = () => {
    if (!valid) return;
    const a = addr.trim();
    setSt({ state: "loading", h: [], for: a });
    fetch(`/api/holdings?owner=${a}`, { cache: "no-store" }).then((r) => r.json())
      .then((j) => setSt(j.ok ? { state: "ok", h: j.holdings, for: a } : { state: "err", h: [], for: a }))
      .catch(() => setSt({ state: "err", h: [], for: a }));
  };
  const paste = async () => { try { const t = await navigator.clipboard.readText(); if (t) setAddr(t.trim()); } catch { /* clipboard blocked */ } };
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-[17px] font-semibold text-ink">xStock Reader</span>
          <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[10.5px] font-semibold text-dim">Mainnet · read only</span>
        </div>
        <Info title="xStock Reader" size={15}><p>Reads Token-2022 xStock balances and live multipliers for any Solana mainnet address. Nothing is signed or sent.</p></Info>
      </div>
      <div className="mt-4 flex h-11 items-center gap-2 rounded-2xl bg-white/[0.06] pl-4 pr-1.5">
        <input value={addr} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === "Enter" && read()} placeholder="Wallet address" spellCheck={false} className="fig min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-faint" />
        <button onClick={paste} className="h-8 shrink-0 rounded-xl bg-white/[0.07] px-3 text-[12px] font-semibold text-dim hover:text-ink">Paste</button>
      </div>
      <button onClick={read} disabled={!valid || st.state === "loading"} className="btn btn-lime mt-3 h-11 w-full text-[14px] disabled:opacity-40">{st.state === "loading" ? "Reading" : "Read"}</button>
      <div className="mt-4 min-h-[120px]">
        {st.state === "loading" && [0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 py-3"><span className="h-8 w-8 animate-pulse rounded-full bg-white/[0.07]" /><span className="h-3 flex-1 animate-pulse rounded bg-white/[0.07]" /><span className="h-3 w-16 animate-pulse rounded bg-white/[0.07]" /></div>
        ))}
        {st.state === "idle" && <div className="py-8 text-center text-[13px] text-faint">Enter an address to read</div>}
        {st.state === "err" && <div className="py-8 text-center text-[13px] text-faint">Could not read mainnet. Try again.</div>}
        {st.state === "ok" && st.h.length === 0 && <div className="py-8 text-center text-[13px] text-faint">No xStocks at {short(st.for ?? "")}</div>}
        {st.state === "ok" && st.h.map((h) => (
          <div key={h.x} className="flex items-center gap-3 py-3">
            <Logo symbol={h.x} size={32} />
            <span className="min-w-0 flex-1 text-[14.5px] font-semibold text-ink">{h.x}</span>
            <span className="text-right">
              <span className="fig block text-[14px] text-ink">{h.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 6 })}</span>
              <span className="fig block text-[11.5px] text-faint">×{(h.baseUnits > 0 ? h.uiAmount / h.baseUnits : 1).toFixed(6)}</span>
            </span>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

const EyeIco = ({ hide }: { hide: boolean }) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">{hide ? <path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4.4-1" /> : <><path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><circle cx="12" cy="12" r="2.6" /></>}</svg>;


const ACC_ACTS: { label: "Deposit" | "Withdraw" | "Transfer" | "Swap"; ico: FlatName }[] = [
  { label: "Deposit", ico: "deposit" }, { label: "Withdraw", ico: "withdraw" }, { label: "Transfer", ico: "transfer" }, { label: "Swap", ico: "convert" },
];
type AccAct = (typeof ACC_ACTS)[number]["label"];

/** Deposit, Withdraw, Transfer and Swap for one account: a slide up sheet with a lime accent */
function ActionSheet({ kind, a, hide, onClose, onDeposit }: { kind: AccAct | null; a: Account; hide: boolean; onClose: () => void; onDeposit: () => void }) {
  const [amt, setAmt] = useState("");
  const [to, setTo] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setAmt(""); setTo(""); setMsg(null); }, [kind]);
  const k = kind ?? "Deposit";
  const ico = ACC_ACTS.find((x) => x.label === k)!.ico;
  const avail = a.avail ?? a.v;
  const $ = (n: number) => (hide ? "••••••" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const line = k === "Deposit" ? `Add funds to ${a.k}` : k === "Withdraw" ? `Take funds out of ${a.k}` : k === "Transfer" ? `Send from ${a.k} to another wallet` : `Swap assets from ${a.k}`;
  const input = "fig h-12 w-full rounded-2xl border border-white/[0.08] bg-white/[0.04] px-4 text-[15px] text-ink outline-none placeholder:text-faint focus:border-lime/50";
  const row = "flex items-center justify-between rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3.5 text-[14px]";
  return (
    <Sheet open={kind != null} onClose={onClose}>
      <div className="flex flex-col items-center text-center">
        <span className="grid h-14 w-14 place-items-center rounded-full border border-lime/30 bg-lime/10 text-lime shadow-[0_0_40px_-10px_rgba(153,69,255,0.6)]"><FlatIcon name={ico} size={26} /></span>
        <div className="mt-3 text-[19px] font-semibold text-ink">{k}</div>
        <div className="mt-0.5 text-[13px] text-dim">{line}</div>
      </div>
      <div className="mt-5 space-y-3">
        {k === "Deposit" && (
          <>
            <div className={row}><span className="text-dim">To</span><span className="font-semibold text-ink">{a.k}</span></div>
            <div className={row}><span className="text-dim">From</span><span className="font-semibold text-ink">Connected wallet</span></div>
            <button onClick={onDeposit} className="btn btn-lime h-[52px] w-full rounded-full text-[15px]">Continue</button>
          </>
        )}
        {k === "Withdraw" && (
          <>
            <div className="flex items-center justify-between text-[13px]"><span className="text-dim">Available</span><span className="fig font-semibold text-ink">{$(avail)}</span></div>
            <div className="relative"><input value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="Amount" className={input} /><button onClick={() => setAmt(avail.toFixed(2))} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-lime/15 px-3 py-1 text-[12px] font-semibold text-lime">Max</button></div>
            <button onClick={() => setMsg("Withdrawals open with the Stoq wallet.")} className="btn btn-lime h-[52px] w-full rounded-full text-[15px]">Withdraw</button>
          </>
        )}
        {k === "Transfer" && (
          <>
            <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="Recipient address" spellCheck={false} className={input} />
            <input value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="Amount" className={input} />
            <button onClick={() => setMsg("Transfers open soon.")} className="btn btn-lime h-[52px] w-full rounded-full text-[15px]">Transfer</button>
          </>
        )}
        {k === "Swap" && (
          <>
            <div className={row}><span className="text-dim">From</span><span className="flex items-center gap-2 font-semibold text-ink"><Logo symbol="USDC" size={22} />USDC</span></div>
            <div className={row}><span className="text-dim">To</span><span className="font-semibold text-ink">Any stock or crypto</span></div>
            <Link href="/app/trade" className="btn btn-lime flex h-[52px] w-full items-center justify-center rounded-full text-[15px]">Open Swap</Link>
          </>
        )}
        {msg && <div className="text-center text-[12.5px] text-lime">{msg}</div>}
      </div>
    </Sheet>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const HCATS: [HistCat | "all", string][] = [["all", "All"], ["deposit", "Deposit"], ["withdraw", "Withdrawal"], ["transfer", "Transfer"], ["trade", "Trade"], ["dividend", "Dividend"]];
const HRANGES: [number, string][] = [[0, "All time"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]];
const Caret = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>;

function HistOpt({ on, label, onPick }: { on: boolean; label: string; onPick: () => void }) {
  return (
    <button onClick={onPick} className="flex w-full items-center justify-between py-3.5 text-left text-[15px]"><span className={on ? "font-semibold text-lime" : "text-ink"}>{label}</span>{on && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#9945ff" strokeWidth="2.4" strokeLinecap="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}</button>
  );
}

/** History: account switch, three filters that open slide up lists, and records with time, type and signed amount */
function HistoryPage({ open, onClose, rows, initialAcct, onDeposit }: { open: boolean; onClose: () => void; rows: Hist[]; initialAcct: "holdings" | "trading"; onDeposit: () => void }) {
  const [acct, setAcct] = useState(initialAcct);
  const [asset, setAsset] = useState("All Assets");
  const [cat, setCat] = useState<HistCat | "all">("all");
  const [days, setDays] = useState(0);
  const [pick, setPick] = useState<null | "asset" | "cat" | "date">(null);
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.body), []);
  useEffect(() => { if (open) { setAcct(initialAcct); setAsset("All Assets"); setCat("all"); setDays(0); } }, [open, initialAcct]);
  if (!el || !open) return null;
  const mine = rows.filter((r) => r.acct === acct);
  const assets = ["All Assets", ...Array.from(new Set(mine.map((r) => r.asset))).sort()];
  const now = Date.now();
  const list = mine.filter((r) => (asset === "All Assets" || r.asset === asset) && (cat === "all" || r.cat === cat) && (!days || now - r.at <= days * 864e5));
  const filtered = asset !== "All Assets" || cat !== "all" || days > 0;
  const chip = "flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[13px] font-medium text-ink";
  return createPortal(
    <div className="fixed inset-0 z-[110] overflow-y-auto bg-bg" style={{ "--color-lime": "#9945FF", "--color-lime-2": "#B57CFF" } as React.CSSProperties}>
      <div className="mx-auto max-w-[640px] px-5 pb-16" style={{ paddingTop: "max(14px, env(safe-area-inset-top))" }}>
        <div className="grid grid-cols-[40px_1fr_40px] items-center">
          <button aria-label="Back" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-ink"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 5l-7 7 7 7" /></svg></button>
          <div className="mx-auto flex rounded-full bg-white/[0.06] p-1">
            {(["holdings", "trading"] as const).map((k) => <button key={k} onClick={() => { setAcct(k); setAsset("All Assets"); }} className={`h-8 rounded-full px-5 text-[13.5px] font-semibold capitalize ${acct === k ? "bg-ink text-bg" : "text-dim"}`}>{k}</button>)}
          </div>
          <div />
        </div>
        <div className="no-scrollbar mt-5 flex gap-2 overflow-x-auto">
          <button onClick={() => setPick("asset")} className={chip}>{asset}<Caret /></button>
          <button onClick={() => setPick("cat")} className={chip}>{HCATS.find((c) => c[0] === cat)![1]}<Caret /></button>
          <button onClick={() => setPick("date")} className={chip}>{days ? HRANGES.find((r) => r[0] === days)![1] : "Date"}<Caret /></button>
        </div>
        {list.length === 0 ? (
          <EmptyArt title={filtered ? "No records for these filters" : "No records yet"} line={filtered ? "Change the asset, type or date to see more." : "Deposits, trades and dividends will show up here."} cta={filtered ? "Clear filters" : "Deposit"} onCta={() => { if (filtered) { setAsset("All Assets"); setCat("all"); setDays(0); } else { onClose(); onDeposit(); } }} />
        ) : (
          <div className="mt-2">
            {list.map((h) => (
              <a key={h.id} href={h.url} target="_blank" rel="noreferrer" className="flex items-start justify-between gap-3 border-b border-white/[0.07] py-4">
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-bold text-ink">{h.title}</span>
                  <span className="fig mt-1 block text-[12px] text-faint">{stamp(h.at)}</span>
                  <span className="mt-0.5 block text-[12px] text-faint">Type <span className="text-dim">{h.kind}</span></span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={`fig block text-[15px] font-semibold ${h.sign > 0 ? "text-up" : h.sign < 0 ? "text-down" : "text-ink"}`}>{h.sign > 0 ? "+" : h.sign < 0 ? "-" : ""}{h.amount}</span>
                  <span className="mt-1 block text-[12px] text-up">Confirmed ›</span>
                </span>
              </a>
            ))}
          </div>
        )}
      </div>
      <Sheet open={pick === "asset"} onClose={() => setPick(null)} title="Asset">{assets.map((x) => <HistOpt key={x} on={asset === x} label={x} onPick={() => { setAsset(x); setPick(null); }} />)}</Sheet>
      <Sheet open={pick === "cat"} onClose={() => setPick(null)} title="Type">{HCATS.map(([k, l]) => <HistOpt key={k} on={cat === k} label={l} onPick={() => { setCat(k); setPick(null); }} />)}</Sheet>
      <Sheet open={pick === "date"} onClose={() => setPick(null)} title="Date">{HRANGES.map(([k, l]) => <HistOpt key={k} on={days === k} label={l} onPick={() => { setDays(k); setPick(null); }} />)}</Sheet>
    </div>,
    el,
  );
}

/** full page account detail: back, centered title, help and history on the right */
function AccountPage({ a, hide, flip, onBack, onHistory, onDeposit, onReader }: { a: Account; hide: boolean; flip: () => void; onBack: () => void; onHistory: (id: string) => void; onDeposit: () => void; onReader?: () => void }) {
  const [small, setSmall] = useState(false);
  useEffect(() => setSmall(localStorage.getItem("coupon.hideSmall") === "1"), []);
  const [q, setQ] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [sheet, setSheet] = useState<AccAct | null>(null);
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.body), []);
  useEffect(() => {
    history.pushState({ acct: a.id }, "");
    const pop = () => onBack();
    addEventListener("popstate", pop);
    document.body.style.overflow = "hidden";
    return () => { removeEventListener("popstate", pop); document.body.style.overflow = ""; };
  }, [a.id, onBack]);
  if (!el) return null;
  const $ = (n: number) => (hide ? "••••••" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const items = a.items.filter((l) => (!small || l.v >= 1) && (!q || `${l.k} ${l.sub}`.toLowerCase().includes(q.toLowerCase())));
  const back = () => history.back();
  return createPortal(
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-bg" style={{ "--color-lime": "#9945FF", "--color-lime-2": "#B57CFF" } as React.CSSProperties}>
      <div className="mx-auto max-w-[640px] px-6 pb-16" style={{ paddingTop: "max(14px, env(safe-area-inset-top))" }}>
        <div className="grid grid-cols-[40px_1fr_40px] items-center">
          <button aria-label="Back" onClick={back} className="grid h-9 w-9 place-items-center rounded-full text-ink"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg></button>
          <div className="text-center text-[16px] font-semibold text-ink">{a.k}</div>
          <div />
        </div>

        <section className="on-dark hero-slab relative mt-6 overflow-hidden rounded-[28px] border border-white/[0.06] p-5" style={{ background: "linear-gradient(150deg, rgba(153,69,255,0.16) 0%, rgba(212,187,255,0.07) 45%, #0d0618 100%)" }}>
          <NetGrid />
          <div className="relative">
          <div className="flex items-center justify-end"><Wordmark /></div>
        <button onClick={flip} className="flex items-center gap-1.5 text-[12.5px] text-dim">Total <EyeIco hide={hide} /></button>
        <div className="display tab-num mt-3 text-[44px] leading-none text-ink">{$(a.v)}</div>
        <div className="mt-1.5 text-[12px] text-faint">{a.sub}</div>
        {a.day != null && (
          <div className="mt-4 flex items-center justify-between text-[13px]">
            <span className="text-dim">Today&apos;s P&amp;L</span>
            <span className={`fig font-semibold ${a.day >= 0 ? "text-up" : "text-down"}`}>{hide ? "••••" : `${a.day >= 0 ? "+" : "-"}$${Math.abs(a.day).toFixed(2)}`}</span>
          </div>
        )}
        {a.avail != null && (
          <div className="mt-4 grid grid-cols-2 gap-4">
            <div><div className="text-[12px] text-faint">Available</div><div className="fig mt-1 text-[16px] font-semibold text-ink">{$(a.avail)}</div></div>
            <div><div className="text-[12px] text-faint">In use</div><div className="fig mt-1 text-[16px] font-semibold text-ink">{$(a.inUse ?? 0)}</div></div>
          </div>
        )}

        <div className="mt-5 flex justify-around">
          {ACC_ACTS.map((x) => (
            <button key={x.label} onClick={() => setSheet(x.label)} className="flex w-[64px] flex-col items-center gap-1.5 text-[12px] text-ink active:scale-95">
              <span className={`grid h-12 w-12 place-items-center rounded-full ${x.label === "Deposit" ? "bg-lime text-white" : "bg-black/40 text-ink"}`}><FlatIcon name={x.ico} size={21} /></span>
              {x.label}
            </button>
          ))}
        </div>
          </div>
        </section>

        <div className="mt-8 flex items-center justify-between">
          <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">{a.listTitle ?? "Positions"}</h2>
          <div className="flex items-center text-dim">
            {onReader && <button onClick={onReader} className="flex h-8 items-center gap-1 rounded-full px-2 text-[12.5px] font-semibold hover:text-ink"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M4 12h16" /></svg>Reader</button>}
            <button aria-label="Help" onClick={() => setHelp(true)} className="grid h-8 w-8 place-items-center rounded-full hover:text-ink"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.6M12 17h.01" /></svg></button>
            <button aria-label="History" onClick={() => onHistory(a.id)} className="grid h-8 w-8 place-items-center rounded-full hover:text-ink"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></svg></button>
            {a.onRefresh && <button aria-label="Refresh" onClick={a.onRefresh} className="grid h-8 w-8 place-items-center rounded-full hover:text-ink"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" /></svg></button>}
            <button aria-label="Search" onClick={() => setQ(q == null ? "" : null)} className="grid h-8 w-8 place-items-center rounded-full hover:text-ink"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg></button>
          </div>
        </div>
        {q != null && <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="mt-2 h-9 w-full rounded-full bg-white/[0.06] px-4 text-[13px] text-ink outline-none placeholder:text-faint" />}
        <label className="mt-2 flex items-center gap-2 text-[12.5px] text-dim"><input type="checkbox" checked={small} onChange={(e) => setSmall(e.target.checked)} className="h-3.5 w-3.5 accent-[#9945FF]" />Hide small balances</label>
        <div className="q-group mt-3 overflow-hidden rounded-[24px] bg-surface">
          {items.length === 0 ? <EmptyArt title={q ? "No matches" : "Nothing above $1"} line={q ? "Try another name or symbol." : "Turn off Hide small balances to see every asset."} /> : items.map((l) => (
            <Link key={l.k + l.sub} href={l.href} className="q-row flex items-center gap-3 px-4 py-3">
              <Logo symbol={l.logo ?? l.k} size={40} />
              <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold tracking-[-0.015em] text-ink">{l.k}</span><span className="mt-0.5 block truncate text-[13px] text-dim">{l.sub}</span></span>
              <span className="text-right">
                <span className="fig block text-[15px] font-medium text-ink">{$(l.v)}</span>
                {l.pnl != null ? <span className={`fig block text-[12px] ${l.pnl >= 0 ? "text-up" : "text-down"}`}>{hide ? "••••" : `${l.pnl >= 0 ? "+" : "-"}$${Math.abs(l.pnl).toFixed(2)}`}</span> : l.sub2 && <span className="fig block text-[12px] text-faint">{hide ? "••••" : l.sub2}</span>}
              </span>
            </Link>
          ))}
        </div>
      </div>
      <ActionSheet kind={sheet} a={a} hide={hide} onClose={() => setSheet(null)} onDeposit={() => { setSheet(null); onBack(); setTimeout(onDeposit, 120); }} />
      <Sheet open={help} onClose={() => setHelp(false)} title={a.k}><p className="text-[13.5px] leading-6 text-dim">{a.help}</p></Sheet>
    </div>,
    el,
  );
}

/** Wordmark on the balance card */
const Wordmark = () => <StoqWordmark height={22} className="text-[#f3ecff]" />;

/** Assets: one balance card, then Accounts; History opens from the icon in the card */

const PAPER_RING = ["#9945FF", "#110a26", "#8471A4", "#53456C", "#BEB0D2"];

function Allocation({ accounts, hide }: { accounts: Account[]; hide: boolean }) {
  const segs = accounts.filter((a) => a.v > 0.005).map((a, i) => ({ label: a.k, value: a.v, color: PAPER_RING[i % PAPER_RING.length] }));
  const sum = segs.reduce((n, s) => n + s.value, 0);
  if (sum < 0.01) return null;
  const $ = (n: number) => (hide ? "••••" : usd(n, 0));
  return (
    <section className="mt-8">
      <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">Allocation</h2>
      <div className="mt-3 flex items-center gap-5 rounded-[22px] bg-surface p-4">
        <div className="relative h-[120px] w-[120px] shrink-0">
          <Donut size={120} stroke={14} total={sum} segments={segs} track="#E7DEF4" delay={0.1} />
          <div className="absolute inset-0 grid place-items-center text-center">
            <div className="fig text-[13px] font-semibold text-ink">{$(sum)}</div>
          </div>
        </div>
        <ul className="min-w-0 flex-1 space-y-2.5">
          {segs.map((s) => (
            <li key={s.label}>
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className="flex min-w-0 items-center gap-2 text-dim">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                  <span className="truncate">{s.label}</span>
                </span>
                <span className="fig shrink-0 font-semibold text-ink">{$(s.value)}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
                <span className="block h-full rounded-full" style={{ width: `${(s.value / sum) * 100}%`, background: s.color }} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function AssetsOverview({ ready = true, address, total, cash, accounts, history }: {
  ready?: boolean; address: string | null; total: number; cash: number; accounts: Account[]; history: Hist[];
}) {
  const w = useWallet();
  const hint = useLoginHint();
  const [hide, setHide] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [histOpen, setHistOpen] = useState(false);
  const [histAcct, setHistAcct] = useState<"holdings" | "trading">("holdings");
  const [acct, setAcct] = useState<string | null>(null);
  const [reader, setReader] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setHide(localStorage.getItem("coupon.hide") === "1"); }, []);
  const flip = () => { const n = !hide; setHide(n); localStorage.setItem("coupon.hide", n ? "1" : "0"); };
  const $ = (n: number) => (hide ? "••••••" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const on = w.connected && !!address;

  if (!on) {
    const returning = !!hint;
    return (
      <div className="relative mx-auto flex max-w-[640px] flex-col items-center gap-5 px-5 pb-4 pt-4 text-center">
        {/* warm lime glow at the top of the screen */}
        <div className="welcome-glow pointer-events-none fixed inset-x-0 top-0 -z-0 h-[460px]" style={{ background: "radial-gradient(ellipse 85% 100% at 50% 0%, rgba(153,69,255,0.34) 0%, rgba(112,50,175,0.16) 38%, rgba(11,5,22,0) 72%)" }} />
        <div className="relative z-10 w-full">
          <HeroCard className="w-full" pad="px-6 pb-8 pt-7" net="bottom">
          <div className="flex flex-col items-center">
          <div className="text-[14px] font-medium text-white/60">{returning ? "Welcome back" : "Welcome to"}</div>
          {returning ? (
            <>
              <span className="mt-6 grid h-[104px] w-[104px] place-items-center rounded-full border border-white/25 shadow-[0_18px_50px_-18px_rgba(153,69,255,0.5)]" style={{ background: "radial-gradient(circle at 32% 24%, rgba(255,255,255,0.75), rgba(182,165,205,0.38) 38%, rgba(56,47,73,0.55) 72%, rgba(18,8,34,0.9) 100%)" }}>
                <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="rgba(11,5,22,0.55)" strokeWidth="1.6" strokeLinecap="round"><circle cx="12" cy="8.5" r="3.6" fill="rgba(255,255,255,0.35)" /><path d="M4.5 20c1-4 4-6 7.500-6s6.500 2 7.500 6" fill="rgba(255,255,255,0.25)" /></svg>
              </span>
              <div className="fig mt-6 text-[30px] font-semibold leading-tight tracking-[-0.03em] text-white">{hint!.label}</div>
            </>
          ) : (
            <>
            <span className="mt-5 flex items-center gap-3 text-[#f3ecff]" role="img" aria-label="Stoq Finance"><StoqGlyph size={64} /><StoqWordmark height={62} /></span>
            </>
          )}
          <div className="mt-4 max-w-[260px] text-[14px] leading-snug text-white/55">Stocks, crypto and dividends from one USDC balance on Solana.</div>
          </div>
          </HeroCard>
        </div>
        <div className="relative z-10 w-full">
          <button onClick={() => (returning ? w.openConnect(hint!.method) : w.openConnect())} className="btn btn-lime h-[56px] w-full rounded-full text-[16px] font-semibold">{returning ? "Quick login" : "Connect wallet"}</button>
          {returning && <button onClick={() => w.openConnect()} className="mt-5 text-[14px] font-medium text-dim hover:text-ink">Use other account</button>}
        </div>
        <HoldChips />
        {!returning && (
          <div className="relative z-10 w-full text-left">
            <SectionHeader title="One balance for" />
            <ListCard>
              <ListRow href="/app/split" logo="SPYx" title="Stocks and their income" sub="Split a stock into the share and its coupon" hint="›" />
              <ListRow href="/app/trade" logo="SOL" title="Crypto, around the clock" sub="Buy and sell any time" hint="›" />
              <ListRow href="/app/predictions" logo="QQQx" title="Predictions" sub="Yes or No on dividends and prices" hint="›" />
            </ListCard>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[640px] px-3 sm:px-0">
      <section className="on-dark hero-slab relative overflow-hidden rounded-[28px] border border-white/[0.06] p-5" style={{ background: "linear-gradient(150deg, rgba(153,69,255,0.16) 0%, rgba(212,187,255,0.07) 45%, #0d0618 100%)" }}>
        <NetGrid />
        <div className="relative">
        <>
            <div className="flex items-center justify-between">
              <button onClick={flip} className="flex items-center gap-1.5 text-[14px] text-dim">
              Total balance
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">{hide ? <path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4.4-1" /> : <><path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><circle cx="12" cy="12" r="2.6" /></>}</svg>
              </button>
              <div className="flex items-center gap-2">
                <Wordmark />
                <button aria-label="History" onClick={() => { setHistAcct("holdings"); setHistOpen(true); }} className="-mr-1 grid h-8 w-8 place-items-center rounded-full text-dim hover:text-ink">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></svg>
              </button>
              </div>
            </div>
            {ready ? (
              <>
                <div className="display tab-num mt-3 text-[48px] leading-none text-ink">{$(total)}</div>
                <div className="fig mt-2.5 text-[14px] text-dim">Cash {$(cash)}</div>
              </>
            ) : (
              <div aria-label="Loading balance" className="mt-3">
                <SkelBar tone="dark" w={190} h={46} className="rounded-2xl" />
                <SkelBar tone="dark" w={110} h={13} className="mt-3.5" />
              </div>
            )}
          </>
        <div className="mt-5 flex justify-between">
          {ACTS.map((a) => {
            const icon = <span className={`grid h-12 w-12 place-items-center rounded-full ${a.deposit ? "bg-lime text-white" : "bg-black/40 text-ink"}`}><FlatIcon name={a.ico} size={21} /></span>;
            const cls = "flex w-[58px] flex-col items-center gap-1.5 text-[12px] text-ink active:scale-95";
            if (a.deposit) return <button key={a.label} onClick={openDeposit} className={cls}>{icon}{a.label}</button>;
            if (a.href) return <Link key={a.label} href={a.href} className={cls}>{icon}{a.label}</Link>;
            return <button key={a.label} onClick={() => { setNote(a.note ?? null); setTimeout(() => setNote(null), 2000); }} className={`${cls} text-dim`}>{icon}{a.label}</button>;
          })}
        </div>
        {note && <div className="mt-3 text-center text-[12px] text-dim">{note}</div>}
        </div>
      </section>

      <>
          <Allocation accounts={accounts} hide={hide} />
          <section className="mt-8 pb-8">
<h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">Accounts</h2>
            <div className="q-group mt-3 overflow-hidden rounded-[24px] bg-surface">
              {accounts.map((a) => (
                <button key={a.id} onClick={() => setAcct(a.id)} className="q-row flex w-full items-center justify-between px-4 py-3.5 text-left">
                  <span><span className="block text-[14px] text-dim">{a.k}</span><span className="fig mt-0.5 block text-[17px] font-semibold text-ink">{$(a.v)}</span><span className="block text-[12px] text-faint">{a.sub}</span></span>
                  <span className="text-faint"><Chev /></span>
                </button>
              ))}
            </div>
          </section>
          {acct && accounts.find((a) => a.id === acct) && <AccountPage a={accounts.find((a) => a.id === acct)!} hide={hide} flip={flip} onBack={() => setAcct(null)} onHistory={(id) => { setHistAcct(id === "trading" ? "trading" : "holdings"); setHistOpen(true); }} onDeposit={openDeposit} onReader={accounts.find((a) => a.id === acct)?.reader ? () => setReader(true) : undefined} />}
          <ReaderSheet open={reader} onClose={() => setReader(false)} initial={address} />
          <HistoryPage open={histOpen} onClose={() => setHistOpen(false)} rows={history} initialAcct={histAcct} onDeposit={openDeposit} />
        </>
    </div>
  );
}

/** signed out: live prices of what one balance can hold */
function HoldChips() {
  const { assets } = useUniverse();
  const pick = ["SPYx", "NVDAx", "AAPLx", "SOL", "BTC", "ETH"].map((s) => assets.find((a) => a.symbol === s)).filter((a): a is NonNullable<typeof a> => !!a && a.price != null);
  if (!pick.length) return null;
  return (
    <div className="relative z-10 w-full text-left">
      <SectionHeader title="What you can hold" href="/app/markets" link="See all" />
      <ScrollCards label="What you can hold">
        {pick.map((a) => (
          <AccountCard
            key={a.symbol}
            href={`/app/asset/${a.symbol}`}
            logo={a.symbol}
            name={a.ticker}
            amount={`$${a.price! >= 1000 ? a.price!.toLocaleString("en-US", { maximumFractionDigits: 0 }) : a.price!.toFixed(2)}`}
            change={a.change24h != null ? <span className={a.change24h >= 0 ? "text-up" : "text-down"}>{`${a.change24h >= 0 ? "\u25B2\u2009" : ""}${(a.change24h * 100).toFixed(2)}% today`}</span> : undefined}
            action={a.div && a.div.yield > 0 ? `${(a.div.yield * 100).toFixed(2)}% yield` : a.kind === "crypto" ? "Trades 24/7" : undefined}
          />
        ))}
      </ScrollCards>
    </div>
  );
}
