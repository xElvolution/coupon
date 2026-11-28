"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Logo from "../Logo";
import WalletButton from "../WalletButton";
import { useTrader } from "../predict/TraderProvider";
import { PERPS } from "@/lib/perps/config";
import { short } from "@/lib/format";
import { useUniverse, type Asset } from "../ui/useUniverse";
import { AssetChip, DivChip, Spark, useWatchlist } from "../ui/kit";
import { assetHref } from "../ui/links";
import { Logo as TokenLogo } from "../perps/parts";

type NavItem = { href: string; label: string; icon: string; match: string[] };

/** exactly five destinations, on every screen size */
const NAV: NavItem[] = [
  { href: "/app", label: "Home", icon: "M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z", match: ["/app"] },
  { href: "/app/markets", label: "Markets", icon: "M4 19V9M10 19V5M16 19v-7M22 19H2", match: ["/app/markets", "/app/asset", "/app/dividends"] },
  { href: "/app/trade", label: "Trade", icon: "M7 7h13l-3-3M17 17H4l3 3", match: ["/app/trade", "/app/split", "/app/perps"] },
  { href: "/app/predictions", label: "Predict", icon: "M12 3a9 9 0 1 0 9 9M12 7v5l3 3M19 3v4M17 5h4", match: ["/app/predictions"] },
  { href: "/app/portfolio", label: "Assets", icon: "M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zM16 14.5h.01", match: ["/app/portfolio", "/app/faucet", "/app/earn", "/app/share", "/app/borrow", "/app/referrals", "/app/replay"] },
];

function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  );
}

export const openSearch = () => window.dispatchEvent(new Event("coupon:search"));
export const openAccount = () => window.dispatchEvent(new Event("coupon:account"));

export function SearchBar({ className = "" }: { className?: string }) {
  return (
    <button onClick={openSearch} className={`flex h-9 min-w-0 items-center gap-2 rounded-full border border-line-2 bg-surface px-3 text-left text-[12.5px] text-faint transition-colors hover:border-lime/40 ${className}`}>
      <Icon d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3" size={15} />
      <span className="min-w-0 flex-1 truncate">Search stocks, crypto, dividends</span>
      <span className="hidden rounded-md border border-line-2 px-1.5 text-[10px] text-dim sm:inline">/</span>
    </button>
  );
}

function Row({ a, onGo }: { a: Asset; onGo: () => void }) {
  const ch = a.change24h;
  return (
    <Link href={assetHref(a)} onClick={onGo} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-surface-2">
      <TokenLogo symbol={a.symbol} size={30} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5"><span className="text-[13px] font-semibold text-ink">{a.ticker}</span><AssetChip kind={a.kind} />{a.div?.payer && <DivChip yieldPct={a.div.yield} />}</span>
        <span className="block truncate text-[11px] text-dim">{a.name}</span>
      </span>
      <Spark data={a.spark} w={56} h={22} />
      <span className="num w-[86px] text-right text-[12.5px]">
        <span className="block text-ink">{a.price ? `$${a.price.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}` : "·"}</span>
        <span className={`text-[11px] ${ch == null ? "text-faint" : ch >= 0 ? "text-up" : "text-down"}`}>{ch == null ? "·" : `${ch >= 0 ? "+" : ""}${(ch * 100).toFixed(2)}%`}</span>
      </span>
    </Link>
  );
}

function SearchSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { assets } = useUniverse();
  const watch = useWatchlist();
  const [q, setQ] = useState("");
  useEffect(() => { if (!open) setQ(""); }, [open]);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return assets.filter((a) => [a.symbol, a.ticker, a.name, a.kind, a.div?.payer ? "dividend" : ""].some((v) => v.toLowerCase().includes(s)));
  }, [q, assets]);
  const trending = [...assets].filter((a) => a.change24h != null).sort((a, b) => Math.abs(b.change24h!) - Math.abs(a.change24h!)).slice(0, 6);
  const top = [...assets].sort((a, b) => Number(watch.has(b.symbol)) - Number(watch.has(a.symbol)) || (b.div?.yield ?? 0) - (a.div?.yield ?? 0)).slice(0, 8);
  return (
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[80] bg-bg/80 backdrop-blur-md" onClick={onClose}>
          <motion.div initial={{ y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -16, opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 36 }} onClick={(e) => e.stopPropagation()} className="mx-auto flex h-full max-w-xl flex-col bg-bg sm:mt-16 sm:h-auto sm:max-h-[78vh] sm:rounded-2xl sm:border sm:border-line-2 sm:bg-surface">
            <div className="flex items-center gap-2 border-b border-line p-3">
              <div className="flex h-10 flex-1 items-center gap-2 rounded-full border border-lime/40 bg-surface-2 px-3">
                <Icon d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3" size={16} />
                <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search stocks, crypto, dividends" className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-faint" />
              </div>
              <button onClick={onClose} className="px-2 text-sm font-semibold text-dim hover:text-ink">Cancel</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {q ? (
                hits.length ? hits.map((a) => <Row key={a.symbol} a={a} onGo={onClose} />) : <div className="py-10 text-center text-sm text-dim">Nothing matches “{q}”.</div>
              ) : (
                <>
                  <div className="mb-3 flex items-center gap-2 rounded-xl border border-dashed border-line-2 px-3 py-2.5 text-[12px] text-dim">
                    <span className="rounded-md bg-lime/12 px-1.5 py-0.5 text-[10px] font-bold text-lime">AI</span>
                    Ask COUPON in plain words, like “stocks paying dividends this month”. Coming soon.
                  </div>
                  <div className="px-2 pb-1 pt-2 text-[11px] font-semibold text-dim">Trending today</div>
                  <div className="flex flex-wrap gap-1.5 px-2 pb-3">
                    {trending.map((a) => (
                      <Link key={a.symbol} href={assetHref(a)} onClick={onClose} className="num inline-flex items-center gap-1.5 rounded-full border border-line-2 px-2.5 py-1 text-[11.5px] text-ink hover:border-lime/40">
                        {a.ticker}<span className={a.change24h! >= 0 ? "text-up" : "text-down"}>{a.change24h! >= 0 ? "+" : ""}{(a.change24h! * 100).toFixed(1)}%</span>
                      </Link>
                    ))}
                  </div>
                  <div className="px-2 pb-1 text-[11px] font-semibold text-dim">Top searched</div>
                  {top.map((a) => <Row key={a.symbol} a={a} onGo={onClose} />)}
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTrader();
  const items: [string, string, string][] = [
    ["/app/portfolio", "Assets and balances", "M3 7h18v12H3zM16 13h.01"],
    ["/app/faucet", "Get test funds", "M12 3c3 4 6 7.2 6 10.5A6 6 0 0 1 6 13.5C6 10.2 9 7 12 3z"],
    ["/app/dividends", "Dividend calendar", "M4 6h16v14H4zM4 10h16M9 3v4M15 3v4"],
    ["/app/referrals", "Invite friends", "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"],
    ["/app/replay", "Dividend replay", "M3 12a9 9 0 1 0 3-6.7M3 4v5h5"],
  ];
  return (
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm" onClick={onClose}>
          <motion.aside initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ type: "spring", stiffness: 380, damping: 38 }} onClick={(e) => e.stopPropagation()} className="flex h-full w-[86%] max-w-[360px] flex-col border-r border-line-2 bg-surface p-4">
            <div className="flex items-center gap-3">
              <div className="grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-lime to-[#5c7a22] text-lg font-black text-bg">{t.owner ? t.owner.toBase58().slice(0, 1) : "C"}</div>
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-ink">My COUPON</div>
                <div className="num truncate text-[11px] text-dim">{t.owner ? short(t.owner.toBase58()) : "No wallet yet"} · {t.mode === "burner" ? "one tap wallet" : "your wallet"}</div>
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-line-2 bg-bg/50 p-3 text-[12px] text-dim">
              <div className="flex items-center justify-between"><span>Network</span><span className="text-ink">Solana devnet</span></div>
              <div className="mt-1.5 flex items-center justify-between"><span>Prices and dividends</span><span className="text-ink">Mainnet feeds</span></div>
              <div className="mt-1.5 flex items-center justify-between"><span>Perps</span><span className="text-ink">{PERPS.cluster === "devnet" ? "Devnet" : "Local"}</span></div>
            </div>
            <div className="mt-3"><WalletButton /></div>
            <p className="mt-2 text-[11px] leading-relaxed text-faint">The COUPON wallet launches later. Until then trades sign with a one tap test wallet, or with your own Solana wallet once connected.</p>
            <nav className="mt-4 space-y-0.5">
              {items.map(([href, label, d]) => (
                <Link key={href} href={href} onClick={onClose} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13.5px] text-ink hover:bg-surface-2">
                  <span className="text-dim"><Icon d={d} size={18} /></span>{label}<span className="ml-auto text-faint">›</span>
                </Link>
              ))}
            </nav>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [search, setSearch] = useState(false);
  const [account, setAccount] = useState(false);
  useEffect(() => {
    const s = () => setSearch(true), a = () => setAccount(true);
    const k = (e: KeyboardEvent) => { if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); setSearch(true); } if (e.key === "Escape") { setSearch(false); setAccount(false); } };
    window.addEventListener("coupon:search", s); window.addEventListener("coupon:account", a); window.addEventListener("keydown", k);
    return () => { window.removeEventListener("coupon:search", s); window.removeEventListener("coupon:account", a); window.removeEventListener("keydown", k); };
  }, []);
  useEffect(() => { setSearch(false); setAccount(false); }, [path]);

  const active = (n: NavItem) => n.href === "/app" ? path === "/app" : n.match.some((m) => path === m || path.startsWith(`${m}/`));

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-50 border-b border-line bg-bg/[0.94] backdrop-blur-[14px]">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-3 sm:px-5">
          <button onClick={() => setAccount(true)} aria-label="Account" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line-2 bg-surface text-dim hover:border-lime/40 hover:text-ink">
            <Icon d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" size={17} />
          </button>
          <div className="hidden md:block"><Logo href="/app" /></div>
          <nav className="ml-2 hidden items-center gap-0.5 md:flex">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={`relative rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-colors ${active(n) ? "text-ink" : "text-dim hover:text-ink"}`}>
                {active(n) && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-surface-3" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                <span className="relative">{n.label}</span>
                {active(n) && <motion.span layoutId="nav-dot" className="absolute -bottom-[9px] left-1/2 h-[3px] w-5 -translate-x-1/2 rounded-full bg-lime" />}
              </Link>
            ))}
          </nav>
          <SearchBar className="flex-1 md:ml-auto md:max-w-[340px]" />
          <div className="hidden md:block"><WalletButton compact /></div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-3 pb-28 pt-4 sm:px-5 sm:pt-5 md:pb-14">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
        <div className="flex h-[60px] items-stretch">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`relative flex flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-medium ${active(n) ? "text-ink" : "text-faint"}`}>
              {active(n) && <motion.span layoutId="dock-bar" className="absolute top-0 h-[2px] w-8 rounded-full bg-lime" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
              <motion.span animate={{ scale: active(n) ? 1.08 : 1 }} className={active(n) ? "text-lime" : ""}><Icon d={n.icon} size={21} /></motion.span>
              {n.label}
            </Link>
          ))}
        </div>
      </nav>

      <SearchSheet open={search} onClose={() => setSearch(false)} />
      <AccountSheet open={account} onClose={() => setAccount(false)} />
    </div>
  );
}
