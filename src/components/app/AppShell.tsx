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
import { Brand } from "../v3/Brand";
import { BellButton, NotesSheet, useNotes, useUnread } from "./Notifications";
import { Sheet, pctS, money } from "../v3/ui";
import { EmptyArt } from "../ui/EmptyArt";
import DepositSheet, { openDeposit } from "./DepositSheet";
import { useWallet } from "@/lib/wallet";
import ThemeToggle from "@/components/ui/ThemeToggle";
import { useWalletModal } from "@/lib/wallet";
import { useTotals } from "../ui/useTotals";
import { SkelBar } from "../ui/shell";
import { useI18n } from "@/lib/i18n";
import Onboarding from "./Onboarding";
import ProfileSetup from "../profile/ProfileSetup";
import { Avatar, MyAvatar } from "../profile/Avatar";
import { initialOf, useProfile } from "@/lib/profile";

type NavItem = { href: string; label: string; icon: string; match: string[] };

const NAV: NavItem[] = [
  { href: "/app", label: "Home", icon: "M4 11l8-6.5 8 6.5v8.5a1 1 0 0 1-1 1h-4.5v-5.5h-5V20.5H5a1 1 0 0 1-1-1z", match: ["/app"] },
  { href: "/app/markets", label: "Markets", icon: "M5 19V11M11 19V6M17 19v-5", match: ["/app/markets", "/app/asset", "/app/dividends", "/app/strips", "/app/preipo"] },
  { href: "/app/trade", label: "Trade", icon: "M7 8h12l-3.5-3.5M17 16H5l3.5 3.5", match: ["/app/trade", "/app/split", "/app/perps", "/app/strategies", "/app/leverage"] },
  { href: "/app/predictions", label: "Predict", icon: "M12 4a8 8 0 1 0 8 8M12 8v4l2.5 2.5M18 3v4M16 5h4", match: ["/app/predictions", "/app/div-predict"] },
  { href: "/app/portfolio", label: "Assets", icon: "M4 8a2 2 0 0 1 2-2h12v3M4 8v10a2 2 0 0 0 2 2h14V10H6a2 2 0 0 1-2-2zM16.5 15h.01", match: ["/app/portfolio", "/app/earn", "/app/share", "/app/borrow", "/app/referrals", "/app/products", "/app/floor", "/app/proof", "/app/autopilot", "/app/copy", "/app/margin", "/app/copilot", "/app/leaderboard"] },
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
        <span className="block text-ink">{a.price ? `$${a.price.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}` : ""}</span>
        {ch != null && <span className={`text-[11.5px] ${ch >= 0 ? "text-up" : "text-down"}`}>{pctS(ch)}</span>}
      </span>
    </Link>
  );
}

function SearchSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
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
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search")} className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint" />
              </div>
      <div className="mt-4 min-h-[300px]">
        {q ? (
          hits.length ? hits.map((a) => <Row key={a.symbol} a={a} onGo={onClose} />) : <EmptyArt title="No match" line="Check the spelling or try a ticker." />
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

const MENU: [string, string, string][] = [
  ["/app/portfolio", "Assets", "M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zM16 14.5h.01"],
  ["/app/dividends", "Dividend calendar", "M4 6h16v14H4zM4 10h16M9 3v4M15 3v4"],
  ["/app/referrals", "Invite friends", "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6"],
  ["/app/products", "Products", "M4 5h6v6H4zM14 5h6v6h-6zM4 13h6v6H4zM14 13h6v6h-6z"],
  ["/app/settings", "Settings", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.400 15a1.700 1.700 0 0 0 .3 1.800l.1.1a2 2 0 1 1-2.800 2.800l-.1-.1a1.700 1.700 0 0 0-1.800-.3 1.700 1.700 0 0 0-1 1.500V21a2 2 0 1 1-4 0v-.1a1.700 1.700 0 0 0-1.100-1.500 1.700 1.700 0 0 0-1.800.3l-.1.1a2 2 0 1 1-2.800-2.800l.1-.1a1.700 1.700 0 0 0 .3-1.800 1.700 1.700 0 0 0-1.500-1H3a2 2 0 1 1 0-4h.1a1.700 1.700 0 0 0 1.500-1.100 1.700 1.700 0 0 0-.3-1.800l-.1-.1a2 2 0 1 1 2.800-2.800l.1.1a1.700 1.700 0 0 0 1.800.3H9a1.700 1.700 0 0 0 1-1.500V3a2 2 0 1 1 4 0v.1a1.700 1.700 0 0 0 1 1.500 1.700 1.700 0 0 0 1.800-.3l.1-.1a2 2 0 1 1 2.800 2.800l-.1.1a1.700 1.700 0 0 0-.3 1.800V9a1.700 1.700 0 0 0 1.500 1H21a2 2 0 1 1 0 4h-.1a1.700 1.700 0 0 0-1.500 1z"],
];

/** wallet style account sheet: identity, balance, one primary action, then menu rows */
function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTrader();
  const totals = useTotals();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const [copied, setCopied] = useState(false);
  const [hide, setHide] = useState(false);
  const me = useProfile();
  const addr = w.publicKey?.toBase58() ?? t.owner?.toBase58() ?? null;
  const copy = () => { if (!addr) return; navigator.clipboard?.writeText(addr).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1400); };
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="flex items-center gap-3 pr-10">
        {me.avatarSrc || me.name || addr ? <Avatar src={me.avatar?.startsWith("preset:") ? me.avatar : me.avatarSrc} letter={initialOf(me, addr ?? "C")} size={48} className="shadow-[0_12px_30px_-12px_rgba(153,69,255,0.8)]" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-lime text-white"><Glyph d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0" size={20} /></span>}
        <div className="min-w-0">
          <div className="truncate text-[16px] font-semibold text-ink">{me.name || (me.username ? `@${me.username}` : "My account")}</div>
          {addr ? (
            <button onClick={copy} className="fig mt-0.5 inline-flex items-center gap-1.5 text-[12.5px] text-dim hover:text-ink">
              {short(addr)}
              <span className="text-faint">{copied ? <Glyph d="M5 12.5l4.5 4.5L19 7.5" size={13} w={2.2} /> : <Glyph d="M9 9h10v10H9zM5 15V5h10" size={13} />}</span>
            </button>
          ) : <div className="mt-0.5 text-[12.5px] text-dim">Not connected</div>}
        </div>
      </div>

      <div className="mt-5 rounded-[22px] border border-lime/20 p-4" style={{ background: "radial-gradient(120% 140% at 100% 0%, rgba(153,69,255,0.22), transparent 55%), rgba(255,255,255,0.02)" }}>
        <button onClick={() => setHide((h) => !h)} className="flex items-center gap-1.5 text-[12px] text-dim">
          Total balance
          <Glyph d={hide ? "M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4.4-1" : "M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6zM12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z"} size={14} />
        </button>
        {totals.ready || !w.connected ? <div className="display tab-num mt-1 text-[30px] leading-none text-ink">{money(totals.total, hide)}</div> : <SkelBar w={150} h={30} className="mt-1 rounded-xl" />}
        <div className="mt-4 grid grid-cols-2 gap-2">
          {w.connected ? (
            <>
              <button onClick={() => { onClose(); openDeposit(); }} className="btn btn-lime h-12 text-[14px]">Deposit</button>
              <Link href="/app/portfolio" onClick={onClose} className="btn btn-line h-12 text-[14px]">View assets</Link>
            </>
          ) : (
            <>
              <button onClick={() => { onClose(); setVisible(true); }} className="btn btn-lime h-12 text-[14px]">Connect wallet</button>
              <button onClick={() => { onClose(); openDeposit(); }} className="btn btn-line h-12 text-[14px]">Deposit</button>
            </>
          )}
        </div>
      </div>

      <nav className="mt-4 overflow-hidden rounded-[22px] border border-white/[0.07]">
        {MENU.map(([href, label, d]) => (
          <Link key={href} href={href} onClick={onClose} className="flex min-h-[56px] items-center gap-3 border-b border-white/[0.06] px-4 last:border-b-0 hover:bg-white/[0.03]">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-surface-3 text-ink"><Glyph d={d} size={18} /></span>
            <span className="flex-1 text-[14px] font-medium text-ink">{label}</span>
            <span className="text-faint"><Glyph d="M9 6l6 6-6 6" size={16} /></span>
          </Link>
        ))}
        {w.connected && (
          <button onClick={() => { w.disconnect().catch(() => {}); onClose(); }} className="flex min-h-[56px] w-full items-center gap-3 px-4 text-left hover:bg-white/[0.03]">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/[0.05] text-dim"><Glyph d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" size={18} /></span>
            <span className="flex-1 text-[14px] font-medium text-dim">Disconnect</span>
          </button>
        )}
      </nav>
    </Sheet>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const path = usePathname();
  const [search, setSearch] = useState(false);
  const [account, setAccount] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [deposit, setDeposit] = useState(false);
  // count in-app page views so Back can fall back to a parent route on a deep link
  useEffect(() => { const w = window as unknown as { __couponNav?: number }; w.__couponNav = (w.__couponNav ?? 0) + 1; }, [path]);
  useEffect(() => {
    const d = () => setDeposit(true);
    window.addEventListener("coupon:deposit", d);
    if (new URLSearchParams(window.location.search).get("deposit") === "1") setDeposit(true);
    return () => window.removeEventListener("coupon:deposit", d);
  }, []);
  useEffect(() => {
    const s = () => setSearch(true), a = () => setAccount(true);
    const k = (e: KeyboardEvent) => { if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); setSearch(true); } };
    const sc = () => setScrolled(scrollY > 8);
    window.addEventListener("coupon:search", s); window.addEventListener("coupon:account", a); window.addEventListener("keydown", k); window.addEventListener("scroll", sc, { passive: true });
    return () => { window.removeEventListener("coupon:search", s); window.removeEventListener("coupon:account", a); window.removeEventListener("keydown", k); window.removeEventListener("scroll", sc); };
  }, []);
  useEffect(() => { setSearch(false); setAccount(false); }, [path]);

  const notes = useNotes();
  const { unread, markAll } = useUnread(notes);
  const [notesOpen, setNotesOpen] = useState(false);
  const openN = () => { setNotesOpen(true); markAll(); };
  useEffect(() => { const h = () => openN(); window.addEventListener("coupon:notes", h); return () => window.removeEventListener("coupon:notes", h); });

  // pair pages (asset, perps) carry their own compact back + pair header on phones, like Bybit, so the global bar steps aside
  const pairPage = path.startsWith("/app/asset/") || path === "/app/perps";

  const active = (n: NavItem) => (n.href === "/app" ? path === "/app" : n.match.some((m) => path === m || path.startsWith(`${m}/`)));

  return (
    <div className="app-dense relative min-h-screen">
      <div className="aurora" />
      <div className="grid-fade" />
      {/* the landing's light-mode paper grain, shown only in light mode */}
      <div aria-hidden className="app-grain lp-grain pointer-events-none fixed inset-[-50%] z-[45]" />

      <header className={`pt-safe sticky top-0 z-50 transition-[background,backdrop-filter] duration-300 ${pairPage ? "max-md:hidden" : ""} ${scrolled ? "bg-bg/80 backdrop-blur-xl" : ""}`}>
        {/* phones: avatar, search pill, bell */}
        <div className="flex h-16 items-center gap-2.5 px-3 md:hidden">
          <button onClick={() => setAccount(true)} aria-label="Account" className="hdr-btn grid h-11 w-11 shrink-0 place-items-center rounded-full">
            <MyAvatar size={32} fallback={<Glyph d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0" size={18} />} />
          </button>
          <button onClick={() => setSearch(true)} aria-label="Search" className="srch-pill flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-white/[0.06] px-4 text-left text-[14px] text-dim">
            <Glyph d={SEARCH} size={16} /><span className="truncate">{t("Search stocks, coupons")}</span>
          </button>
          <ThemeToggle className="hdr-btn text-dim hover:text-ink" />
          <BellButton unread={unread} onClick={openN} className="hdr-btn" />
        </div>
        {/* desktop: brand, nav capsule, actions */}
        <div className="relative mx-auto hidden h-16 max-w-[1200px] items-center justify-between px-5 md:flex">
          <Brand />
          <nav className="glass absolute left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full p-1.5">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={`relative rounded-full px-4 py-2 text-[13.5px] font-semibold transition-colors ${active(n) ? "text-[#110a26]" : "text-dim hover:text-ink"}`}>
                {active(n) && <motion.span layoutId="nav-cap" className="absolute inset-0 rounded-full bg-lime shadow-[0_8px_24px_-8px_rgba(153,69,255,0.7)]" transition={{ type: "spring", stiffness: 480, damping: 38 }} />}
                <span className="relative">{t(n.label)}</span>
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <button onClick={() => setSearch(true)} aria-label="Search" className="glass grid h-10 w-10 place-items-center rounded-full text-dim transition-colors hover:text-ink"><Glyph d={SEARCH} size={18} /></button>
            <ThemeToggle className="glass grid h-10 w-10 text-dim hover:text-ink" />
            <BellButton unread={unread} onClick={openN} className="glass" />
            <button onClick={() => setAccount(true)} aria-label="Account" className="glass grid h-10 w-10 place-items-center rounded-full text-dim transition-colors hover:text-ink">
              <MyAvatar size={32} fallback={<Glyph d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0" size={18} />} />
            </button>
            <div className="hidden xl:block"><WalletButton compact /></div>
          </div>
        </div>
      </header>

      <main className={`app-main relative z-10 mx-auto max-w-[1200px] px-3 pb-dock sm:px-5 md:pt-8 ${pairPage ? "app-pair pt-2" : "pt-4"}`}>{children}</main>

      <div aria-hidden className="dock-fade pointer-events-none fixed inset-x-0 bottom-0 z-40 h-[132px] md:hidden" />

      <nav className="dock-bottom fixed inset-x-4 z-50 mx-auto max-w-[440px] md:hidden" aria-label="Main">
        <div className="nav-pill grid h-[68px] grid-cols-5 items-stretch rounded-[34px] px-1.5">
          {NAV.map((n) => {
            const on = active(n);
            const trade = n.href === "/app/trade";
            return (
              <Link key={n.href} href={n.href} aria-label={t(n.label)} aria-current={on ? "page" : undefined} className="nav-item relative flex min-h-[44px] flex-col items-center justify-center gap-[5px]">
                {on && !trade && <motion.span layoutId="dock-hl" className="nav-hl absolute inset-x-1 inset-y-[7px] rounded-[26px]" transition={{ type: "spring", stiffness: 480, damping: 38 }} />}
                {trade ? (
                  <motion.span whileTap={{ scale: 0.92 }} className="nav-trade relative grid h-[28px] w-[46px] place-items-center rounded-full">
                    <Glyph d={n.icon} size={18} w={2.3} />
                  </motion.span>
                ) : (
                  <span className="nav-ico relative grid h-[28px] w-[28px] place-items-center"><Glyph d={n.icon} size={22} /></span>
                )}
                <span className="relative text-[10.5px] font-semibold leading-[11px]">{t(n.label)}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <Onboarding />
      <ProfileSetup />
      <SearchSheet open={search} onClose={() => setSearch(false)} />
      <AccountSheet open={account} onClose={() => setAccount(false)} />
      <DepositSheet open={deposit} onClose={() => setDeposit(false)} />
      <NotesSheet open={notesOpen} onClose={() => setNotesOpen(false)} notes={notes} />
    </div>
  );
}
