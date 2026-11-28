"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { openDeposit } from "@/components/app/DepositSheet";
import FlatIcon, { type FlatName } from "@/components/v3/FlatIcon";
import { Logo } from "@/components/perps/parts";
import { Info, Sheet } from "@/components/v3/ui";

export type Line = { k: string; sub: string; v: number; href: string; logo?: string; pnl?: number | null; sub2?: string };
export type Account = { id: string; k: string; sub: string; v: number; day: number | null; avail?: number; inUse?: number; help: string; items: Line[]; onRefresh?: () => void };
export type Hist = { id: string; at: number; type: string; amount: string; url: string };
export type Divs = { ready: number; next12: number; yieldPct: number; onCollect: (() => void) | null; coupons: Line[] };

const ACTS: { label: string; ico: FlatName; href?: string; deposit?: boolean; note?: string }[] = [
  { label: "Add", ico: "deposit", deposit: true },
  { label: "Cash out", ico: "withdraw", note: "Withdrawals open soon" },
  { label: "Send", ico: "transfer", note: "Transfers open soon" },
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

/** full page account detail: back, centered title, help and history on the right */
function AccountPage({ a, hide, flip, onBack, onHistory }: { a: Account; hide: boolean; flip: () => void; onBack: () => void; onHistory: () => void }) {
  const [small, setSmall] = useState(false);
  const [q, setQ] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    history.pushState({ acct: a.id }, "");
    const pop = () => onBack();
    addEventListener("popstate", pop);
    document.body.style.overflow = "hidden";
    return () => { removeEventListener("popstate", pop); document.body.style.overflow = ""; };
  }, [a.id, onBack]);
  const $ = (n: number) => (hide ? "••••••" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const items = a.items.filter((l) => (!small || l.v >= 1) && (!q || `${l.k} ${l.sub}`.toLowerCase().includes(q.toLowerCase())));
  const back = () => history.back();
  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-bg" style={{ "--color-lime": "#C8F560", "--color-lime-2": "#DCFF8A" } as React.CSSProperties}>
      <div className="mx-auto max-w-[640px] px-6 pb-16" style={{ paddingTop: "max(14px, env(safe-area-inset-top))" }}>
        <div className="grid grid-cols-[40px_1fr_auto] items-center">
          <button aria-label="Back" onClick={back} className="grid h-9 w-9 place-items-center rounded-full text-ink"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg></button>
          <div className="text-center text-[16px] font-semibold text-ink">{a.k}</div>
          <div className="flex items-center text-dim">
            <button aria-label="Help" onClick={() => setHelp(true)} className="grid h-9 w-9 place-items-center rounded-full hover:text-ink"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.6M12 17h.01" /></svg></button>
            <button aria-label="History" onClick={onHistory} className="grid h-9 w-9 place-items-center rounded-full hover:text-ink"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></svg></button>
          </div>
        </div>

        <button onClick={flip} className="mt-6 flex items-center gap-1.5 text-[12.5px] text-dim">Total <EyeIco hide={hide} /></button>
        <div className="fig mt-1.5 text-[30px] font-semibold leading-none text-ink">{$(a.v)}</div>
        <div className="mt-1.5 text-[12px] text-faint">{a.sub}</div>
        {a.day != null && (
          <div className="mt-5 flex items-center justify-between text-[13px]">
            <span className="text-dim">Today&apos;s P&amp;L</span>
            <span className={`fig font-semibold ${a.day >= 0 ? "text-up" : "text-down"}`}>{hide ? "••••" : `${a.day >= 0 ? "+" : "-"}$${Math.abs(a.day).toFixed(2)}`}</span>
          </div>
        )}
        {a.avail != null && (
          <div className="mt-5 grid grid-cols-2 gap-4">
            <div><div className="text-[12px] text-faint">Available</div><div className="fig mt-1 text-[16px] font-semibold text-ink">{$(a.avail)}</div></div>
            <div><div className="text-[12px] text-faint">In use</div><div className="fig mt-1 text-[16px] font-semibold text-ink">{$(a.inUse ?? 0)}</div></div>
          </div>
        )}

        <div className="mt-6 flex justify-around">
          {ACTS.slice(0, 4).map((x) => {
            const icon = <span className={`grid h-12 w-12 place-items-center rounded-full ${x.deposit ? "bg-lime text-bg" : "border border-white/[0.08] bg-white/[0.05] text-ink"}`}><FlatIcon name={x.ico} size={21} /></span>;
            const cls = "flex w-[64px] flex-col items-center gap-1.5 text-[12px] text-ink active:scale-95";
            if (x.deposit) return <button key={x.label} onClick={openDeposit} className={cls}>{icon}{x.label}</button>;
            if (x.href) return <Link key={x.label} href={x.href} className={cls}>{icon}{x.label}</Link>;
            return <button key={x.label} onClick={() => { setNote(x.note ?? null); setTimeout(() => setNote(null), 2000); }} className={`${cls} text-dim`}>{icon}{x.label}</button>;
          })}
        </div>
        {note && <div className="mt-3 text-center text-[12px] text-dim">{note}</div>}

        <div className="mt-8 flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-ink">Positions</h2>
          <div className="flex items-center text-faint">
            {a.onRefresh && <button aria-label="Refresh" onClick={a.onRefresh} className="grid h-8 w-8 place-items-center rounded-full hover:text-ink"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" /></svg></button>}
            <button aria-label="Search" onClick={() => setQ(q == null ? "" : null)} className="grid h-8 w-8 place-items-center rounded-full hover:text-ink"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg></button>
          </div>
        </div>
        {q != null && <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="mt-2 h-9 w-full rounded-full bg-white/[0.06] px-4 text-[13px] text-ink outline-none placeholder:text-faint" />}
        <label className="mt-2 flex items-center gap-2 text-[12.5px] text-dim"><input type="checkbox" checked={small} onChange={(e) => setSmall(e.target.checked)} className="h-3.5 w-3.5 accent-[#C8F560]" />Hide small balances</label>
        <div className="mt-1">
          {items.length === 0 ? <div className="py-8 text-center text-[13px] text-faint">Nothing here yet</div> : items.map((l) => (
            <Link key={l.k + l.sub} href={l.href} className="flex items-center gap-3 py-3">
              <Logo symbol={l.logo ?? l.k} size={34} />
              <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-semibold text-ink">{l.k}</span><span className="block truncate text-[12px] text-faint">{l.sub}</span></span>
              <span className="text-right">
                <span className="fig block text-[14.5px] font-medium text-ink">{$(l.v)}</span>
                {l.pnl != null ? <span className={`fig block text-[12px] ${l.pnl >= 0 ? "text-up" : "text-down"}`}>{hide ? "••••" : `${l.pnl >= 0 ? "+" : "-"}$${Math.abs(l.pnl).toFixed(2)}`}</span> : l.sub2 && <span className="fig block text-[12px] text-faint">{hide ? "••••" : l.sub2}</span>}
              </span>
            </Link>
          ))}
        </div>
      </div>
      <Sheet open={help} onClose={() => setHelp(false)} title={a.k}><p className="text-[13.5px] leading-6 text-dim">{a.help}</p></Sheet>
    </div>
  );
}

/** Assets: one balance card, then Holdings, Dividends, Accounts; History opens from the icon in the card */
export function AssetsOverview({ address, total, cash, holdings, divs, accounts, history }: {
  address: string | null; total: number; cash: number; holdings: Line[]; divs: Divs; accounts: Account[]; history: Hist[];
}) {
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const [hide, setHide] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [histOpen, setHistOpen] = useState(false);
  const [acct, setAcct] = useState<string | null>(null);
  const [reader, setReader] = useState(false);
  const [small, setSmall] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setHide(localStorage.getItem("coupon.hide") === "1"); }, []);
  const flip = () => { const n = !hide; setHide(n); localStorage.setItem("coupon.hide", n ? "1" : "0"); };
  const $ = (n: number) => (hide ? "••••••" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const on = w.connected && !!address;

  const List = ({ title, rows, empty, children, right }: { title: string; rows: Line[]; empty: string; children?: React.ReactNode; right?: React.ReactNode }) => (
    <section className="mt-8">
      <div className="flex items-center justify-between"><h2 className="text-[16px] font-semibold text-ink">{title}</h2>{right}</div>
      {children}
      <div className="mt-1">
        {rows.length === 0 ? <div className="py-6 text-[13px] text-faint">{empty}</div> : rows.map((l) => (
          <Link key={l.k} href={l.href} className="flex items-center gap-3 py-3">
            <Logo symbol={l.logo ?? l.k} size={34} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-semibold text-ink">{l.k}</span>
              {l.pnl != null ? <span className={`fig block text-[12px] ${l.pnl >= 0 ? "text-up" : "text-down"}`}>{hide ? "••••" : `${l.pnl >= 0 ? "+" : "-"}$${Math.abs(l.pnl).toFixed(2)}`}</span> : <span className="block truncate text-[12px] text-faint">{l.sub}</span>}
            </span>
            <span className="text-right">
              <span className="fig block text-[14.5px] font-medium text-ink">{$(l.v)}</span>
              {l.sub2 && <span className="fig block text-[12px] text-faint">{hide ? "••••" : l.sub2}</span>}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );

  return (
    <div className="mx-auto max-w-[640px] px-3 sm:px-0">
      <section className="rounded-[22px] border border-white/[0.06] p-5" style={{ background: "linear-gradient(150deg, rgba(200,245,96,0.16) 0%, rgba(43,217,160,0.07) 45%, #0b0f13 100%)" }}>
        {on ? (
          <>
            <div className="flex items-center justify-between">
              <button onClick={() => { navigator.clipboard?.writeText(address!); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="fig text-[12.5px] text-dim">{copied ? "Address copied" : short(address!)}</button>
              <button aria-label="History" onClick={() => setHistOpen(true)} className="-mr-1 grid h-8 w-8 place-items-center rounded-full text-dim hover:text-ink">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></svg>
              </button>
            </div>
            <button onClick={flip} className="mt-3 flex items-center gap-1.5 text-[12.5px] text-dim">
              Total balance
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">{hide ? <path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4.4-1" /> : <><path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" /><circle cx="12" cy="12" r="2.6" /></>}</svg>
            </button>
            <div className="fig mt-1.5 text-[32px] font-semibold leading-none text-ink">{$(total)}</div>
            <div className="fig mt-2 text-[12.5px] text-dim">Cash {$(cash)}</div>
          </>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div><div className="text-[12.5px] text-dim">Total balance</div><div className="mt-1 text-[16px] font-semibold text-ink">Connect to see your balance</div></div>
            <button onClick={() => setVisible(true)} className="btn btn-lime h-10 shrink-0 px-5 text-[14px]">Connect wallet</button>
          </div>
        )}
        <div className="mt-5 flex justify-between">
          {ACTS.map((a) => {
            const icon = <span className={`grid h-12 w-12 place-items-center rounded-full ${a.deposit ? "bg-lime text-bg" : "bg-black/40 text-ink"}`}><FlatIcon name={a.ico} size={21} /></span>;
            const cls = "flex w-[58px] flex-col items-center gap-1.5 text-[12px] text-ink active:scale-95";
            if (a.deposit) return <button key={a.label} onClick={openDeposit} className={cls}>{icon}{a.label}</button>;
            if (a.href) return <Link key={a.label} href={a.href} className={cls}>{icon}{a.label}</Link>;
            return <button key={a.label} onClick={() => { setNote(a.note ?? null); setTimeout(() => setNote(null), 2000); }} className={`${cls} text-dim`}>{icon}{a.label}</button>;
          })}
        </div>
        {note && <div className="mt-3 text-center text-[12px] text-dim">{note}</div>}
      </section>

      {on ? (
        <>
          <List title="Holdings" rows={holdings.filter((l) => !small || l.v >= 1)} empty="No coins or xStocks yet" right={
            <div className="flex items-center gap-1 text-dim">
              <button aria-label="Hide small balances" title="Hide small balances" onClick={() => setSmall(!small)} className={`grid h-8 w-8 place-items-center rounded-full hover:text-ink ${small ? "text-lime" : ""}`}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg></button>
              <button onClick={() => setReader(true)} className="flex h-8 items-center gap-1.5 rounded-full px-2 text-[12.5px] font-semibold hover:text-ink"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M4 12h16" /></svg>Reader</button>
            </div>
          } />
          <List title="Dividends" rows={divs.coupons} empty="No coupons yet. Split a stock to get one.">
            <div className="mt-3 grid grid-cols-3 gap-3">
              <div><div className="text-[12px] text-faint">Ready</div><div className="fig mt-0.5 text-[15px] font-semibold text-ink">{$(divs.ready)}</div></div>
              <div><div className="text-[12px] text-faint">Next 12 mo.</div><div className="fig mt-0.5 text-[15px] font-semibold text-lime">{$(divs.next12)}</div></div>
              <div><div className="text-[12px] text-faint">Yield</div><div className="fig mt-0.5 text-[15px] font-semibold text-ink">{divs.yieldPct > 0 ? `${divs.yieldPct.toFixed(2)}%` : "None"}</div></div>
            </div>
            <button disabled={!divs.onCollect} onClick={() => divs.onCollect?.()} className="btn btn-lime mt-4 h-10 w-full text-[14px] disabled:opacity-40">{divs.ready > 0 ? "Collect" : "Nothing to collect yet"}</button>
          </List>
          <section className="mt-8 pb-8">
            <h2 className="text-[16px] font-semibold text-ink">Accounts</h2>
            <div className="mt-1">
              {accounts.map((a) => (
                <button key={a.id} onClick={() => setAcct(a.id)} className="flex w-full items-center justify-between py-3 text-left">
                  <span><span className="block text-[14px] text-dim">{a.k}</span><span className="fig mt-0.5 block text-[17px] font-semibold text-ink">{$(a.v)}</span><span className="block text-[12px] text-faint">{a.sub}</span></span>
                  <span className="text-faint"><Chev /></span>
                </button>
              ))}
            </div>
          </section>
          {acct && accounts.find((a) => a.id === acct) && <AccountPage a={accounts.find((a) => a.id === acct)!} hide={hide} flip={flip} onBack={() => setAcct(null)} onHistory={() => setHistOpen(true)} />}
          <ReaderSheet open={reader} onClose={() => setReader(false)} initial={address} />
          <Sheet open={histOpen} onClose={() => setHistOpen(false)} title="History">
            {history.length === 0 ? <div className="py-8 text-center text-[13px] text-faint">No transactions yet</div> : history.map((h) => (
              <a key={h.id} href={h.url} target="_blank" rel="noreferrer" className="flex items-center justify-between py-3">
                <span><span className="block text-[14px] font-semibold text-ink">{h.type}</span><span className="block text-[12px] text-faint">{new Date(h.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span></span>
                <span className="text-right"><span className="fig block text-[13.5px] text-ink">{h.amount}</span><span className="block text-[11.5px] text-up">Confirmed ›</span></span>
              </a>
            ))}
          </Sheet>
        </>
      ) : (
        <div className="py-12 text-center text-[13px] text-faint">Connect a wallet to see your assets</div>
      )}
    </div>
  );
}
