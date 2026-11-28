"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import WalletButton from "../WalletButton";
import { useTrader } from "../predict/TraderProvider";
import { short } from "@/lib/format";
import { useUniverse, type Asset } from "../ui/useUniverse";
import { useWatchlist } from "../ui/kit";
import { assetHref } from "../ui/links";
import { Logo as TokenLogo } from "../perps/parts";
import { Brand, Mark } from "../v3/Brand";
import Icon3D, { type Icon3DName } from "../v3/Icon3D";
import Intro from "../v3/Intro";
import Particles from "../v3/Particles";
import { Info, Sheet, pctS } from "../v3/ui";

type NavItem = { href: string; label: string; icon: string; match: string[] };

const NAV: NavItem[] = [
  { href: "/app", label: "Home", icon: "M4 11l8-6.5 8 6.5v8.5a1 1 0 0 1-1 1h-4.5v-5.5h-5V20.5H5a1 1 0 0 1-1-1z", match: ["/app"] },
  { href: "/app/markets", label: "Markets", icon: "M5 19V11M11 19V6M17 19v-5", match: ["/app/markets", "/app/asset", "/app/dividends"] },
  { href: "/app/trade", label: "Trade", icon: "M7 8h12l-3.5-3.5M17 16H5l3.5 3.5", match: ["/app/trade", "/app/split", "/app/perps"] },
  { href: "/app/predictions", label: "Predict", icon: "M12 4a8 8 0 1 0 8 8M12 8v4l2.5 2.5M18 3v4M16 5h4", match: ["/app/predictions"] },
  { href: "/app/portfolio", label: "Assets", icon: "M4 8a2 2 0 0 1 2-2h12v3M4 8v10a2 2 0 0 0 2 2h14V10H6a2 2 0 0 1-2-2zM16.5 15h.01", match: ["/app/portfolio", "/app/faucet", "/app/earn", "/app/share", "/app/borrow", "/app/referrals", "/app/replay"] },
];

function Glyph({ d, size = 20, w = 1.8 }: { d: string; size?: number; w?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}
const SEARCH = "M11 18.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM20.5 20.5l-4-4";

export const openSearch = () => window.dispatchEvent(new Event("coupon:search"));
export const openAccount = () => window.dispatchEvent(new Event("coupon:account"));

function Row({ a, onGo }: { a: Asset; onGo: () => void }) {
  const ch = a.change24h;
  return (
    <Link href={assetHref(a)} onClick={onGo} className="flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors hover:bg-white/[0.04]">
      <TokenLogo symbol={a.symbol} size={32} />
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-ink">{a.ticker}</span>
        <span className="block truncate text-[11.5px] text-faint">{a.name}</span>
      </span>
      <span className="fig text-right text-[13px]">
        <span className="block text-ink">{a.price ? `$${a.price.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}` : "·"}</span>
        <span className={`text-[11.5px] ${ch == null ? "text-faint" : ch >= 0 ? "text-up" : "text-down"}`}>{pctS(ch)}</span>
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
  const trending = [...assets].filter((a) => a.change24h != null).sort((a, b) => Math.abs(b.change24h!) - Math.abs(a.change24h!)).slice(0, 5);
  const top = [...assets].sort((a, b) => Number(watch.has(b.symbol)) - Number(watch.has(a.symbol)) || (b.div?.yield ?? 0) - (a.div?.yield ?? 0)).slice(0, 6);
  return (
    <Sheet open={open} onClose={onClose} wide>
      <div className="flex h-12 items-center gap-2.5 rounded-2xl border border-lime/30 bg-black/30 px-4">
        <span className="text-dim"><Glyph d={SEARCH} size={17} /></span>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint" />
        <span className="rounded-full bg-lime/10 px-2 py-0.5 text-[10px] font-bold text-lime">AI soon</span>
      </div>
      <div className="mt-4 min-h-[300px]">
        {q ? (
          hits.length ? hits.map((a) => <Row key={a.symbol} a={a} onGo={onClose} />) : <div className="py-12 text-center text-[13px] text-faint">No match</div>
        ) : (
          <>
            <div className="flex flex-wrap justify-center gap-2 pb-4">
              {trending.map((a) => (
                <Link key={a.symbol} href={assetHref(a)} onClick={onClose} className="fig glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] text-ink">
                  {a.ticker}<span className={a.change24h! >= 0 ? "text-up" : "text-down"}>{pctS(a.change24h, 1)}</span>
                </Link>
              ))}
            </div>
            {top.map((a) => <Row key={a.symbol} a={a} onGo={onClose} />)}
          </>
        )}
      </div>
    </Sheet>
  );
}

const MENU: [string, string, Icon3DName][] = [
  ["/app/portfolio", "Assets", "wallet"],
  ["/app/faucet", "Test funds", "drop"],
  ["/app/dividends", "Dividends", "calendar"],
  ["/app/referrals", "Rewards", "gift"],
  ["/app/replay", "Replay", "chart"],
];

function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTrader();
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="flex flex-col items-center text-center">
        <div className="grid h-16 w-16 place-items-center rounded-[22px] bg-gradient-to-br from-lime to-[#6f9a1c] shadow-[0_16px_40px_-14px_rgba(200,245,96,0.7)]"><Mark size={34} /></div>
        <div className="mt-3 flex items-center gap-1 text-[16px] font-semibold text-ink">
          My COUPON
          <Info title="Your wallet">
            <p>Trades sign with a one tap test wallet on this device, or with your own Solana wallet once connected.</p>
            <p>Everything runs on Solana devnet. Prices and dividends come from live mainnet feeds.</p>
          </Info>
        </div>
        <div className="fig mt-0.5 text-[12px] text-faint">{t.owner ? short(t.owner.toBase58()) : "No wallet yet"} · Devnet</div>
        <div className="mt-4"><WalletButton /></div>
      </div>
      <div className="mt-6 grid grid-cols-5 gap-1">
        {MENU.map(([href, label, ico]) => (
          <Link key={href} href={href} onClick={onClose} className="group flex flex-col items-center gap-1.5 rounded-2xl py-2 hover:bg-white/[0.04]">
            <Icon3D name={ico} size={40} />
            <span className="text-[11px] text-dim group-hover:text-ink">{label}</span>
          </Link>
        ))}
      </div>
    </Sheet>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [search, setSearch] = useState(false);
  const [account, setAccount] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const s = () => setSearch(true), a = () => setAccount(true);
    const k = (e: KeyboardEvent) => { if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); setSearch(true); } };
    const sc = () => setScrolled(scrollY > 8);
    window.addEventListener("coupon:search", s); window.addEventListener("coupon:account", a); window.addEventListener("keydown", k); window.addEventListener("scroll", sc, { passive: true });
    return () => { window.removeEventListener("coupon:search", s); window.removeEventListener("coupon:account", a); window.removeEventListener("keydown", k); window.removeEventListener("scroll", sc); };
  }, []);
  useEffect(() => { setSearch(false); setAccount(false); }, [path]);

  const active = (n: NavItem) => (n.href === "/app" ? path === "/app" : n.match.some((m) => path === m || path.startsWith(`${m}/`)));

  return (
    <div className="relative min-h-screen">
      <div className="aurora" />
      <div className="grid-fade" />
      <Particles density={0.5} className="fixed inset-0 z-0 h-full w-full" />
      <Intro />

      <header className={`pt-safe sticky top-0 z-50 transition-[background,backdrop-filter] duration-300 ${scrolled ? "bg-bg/70 backdrop-blur-xl" : ""}`}>
        <div className="relative mx-auto flex h-16 max-w-[1240px] items-center justify-between px-4 sm:px-6">
          <button onClick={() => setAccount(true)} aria-label="Account" className="glass grid h-11 w-11 place-items-center rounded-full text-dim transition-colors hover:text-ink md:hidden">
            <Glyph d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0" size={18} />
          </button>
          <div className="absolute left-1/2 -translate-x-1/2 md:static md:translate-x-0"><Brand /></div>

          <nav className="glass absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 rounded-full p-1.5 md:flex">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={`relative rounded-full px-4 py-2 text-[13.5px] font-semibold transition-colors ${active(n) ? "text-bg" : "text-dim hover:text-ink"}`}>
                {active(n) && <motion.span layoutId="nav-cap" className="absolute inset-0 rounded-full bg-lime shadow-[0_8px_24px_-8px_rgba(200,245,96,0.7)]" transition={{ type: "spring", stiffness: 480, damping: 38 }} />}
                <span className="relative">{n.label}</span>
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <button onClick={() => setSearch(true)} aria-label="Search" className="glass grid h-11 w-11 place-items-center rounded-full text-dim transition-colors hover:text-ink"><Glyph d={SEARCH} size={18} /></button>
            <button onClick={() => setAccount(true)} aria-label="Account" className="glass hidden h-11 w-11 place-items-center rounded-full text-dim transition-colors hover:text-ink md:grid">
              <Glyph d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0" size={18} />
            </button>
            <div className="hidden xl:block"><WalletButton compact /></div>
          </div>
        </div>
      </header>

      <main key={path} className="page-in relative z-10 mx-auto max-w-[1240px] px-4 pb-dock pt-6 sm:px-6 md:pt-10">{children}</main>

      <nav className="dock-bottom fixed inset-x-4 z-50 mx-auto max-w-[440px] md:hidden" aria-label="Main">
        <div className="glass-strong flex h-[66px] items-center justify-around rounded-[26px] px-2 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
          {NAV.map((n) => {
            const on = active(n);
            if (n.href === "/app/trade")
              return (
                <Link key={n.href} href={n.href} aria-label="Trade" className="-mt-7 flex flex-col items-center gap-1">
                  <motion.span whileTap={{ scale: 0.9 }} className={`grid h-[56px] w-[56px] place-items-center rounded-full bg-lime text-bg shadow-[0_14px_30px_-8px_rgba(200,245,96,0.75)] ring-4 ring-bg ${on ? "" : "opacity-95"}`}>
                    <Glyph d={n.icon} size={24} w={2.2} />
                  </motion.span>
                  <span className={`text-[10.5px] font-semibold ${on ? "text-lime" : "text-dim"}`}>{n.label}</span>
                </Link>
              );
            return (
              <Link key={n.href} href={n.href} className={`relative flex w-14 flex-col items-center gap-1 py-1 text-[10.5px] font-semibold ${on ? "text-ink" : "text-faint"}`}>
                <span className={on ? "text-lime" : ""}><Glyph d={n.icon} size={22} /></span>
                {n.label}
                {on && <motion.span layoutId="dock-dot" className="absolute -bottom-1.5 h-1 w-1 rounded-full bg-lime" transition={{ type: "spring", stiffness: 480, damping: 36 }} />}
              </Link>
            );
          })}
        </div>
      </nav>

      <SearchSheet open={search} onClose={() => setSearch(false)} />
      <AccountSheet open={account} onClose={() => setAccount(false)} />
    </div>
  );
}
