"use client";
import Link from "next/link";
import { NetGrid } from "@/components/ui/NetGrid";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useWallet } from "@/lib/wallet";
import { saveProfile, useProfile } from "@/lib/profile";
import { NOTE_KINDS, notePrefs } from "@/components/app/Notifications";
import { Sheet } from "@/components/v3/ui";
import FlatIcon from "@/components/v3/FlatIcon";
import { LANGS, useI18n } from "@/lib/i18n";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const mask = (e: string) => { const [u, d = ""] = e.split("@"); return `${u.slice(0, 3)}***@${d ? "****" : ""}`; };
const Chev = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>;
const Check = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#c8f560" strokeWidth="2.4" strokeLinecap="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const TABS = [["info", "My info"], ["security", "Security"], ["pref", "Preference"], ["general", "Support & legal"]] as const;
type Tab = (typeof TABS)[number][0];
const VERSION = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local";

function Row({ label, value, onClick, right, danger }: { label: string; value?: React.ReactNode; onClick?: () => void; right?: React.ReactNode; danger?: boolean }) {
  const inner = (
    <>
      <span className={`flex-1 text-left text-[15px] ${danger ? "text-down" : "text-ink"}`}>{label}</span>
      {value != null && <span className="max-w-[55%] truncate text-[14px] text-dim">{value}</span>}
      {right ?? (onClick && <span className="text-faint"><Chev /></span>)}
    </>
  );
  const cls = "flex min-h-[58px] w-full items-center gap-3 border-b border-white/[0.06] py-3 last:border-b-0";
  return onClick ? <button onClick={onClick} className={cls}>{inner}</button> : <div className={cls}>{inner}</div>;
}
function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-lime" : "bg-white/15"}`}><span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all ${on ? "left-[22px]" : "left-0.5"}`} /></button>;
}
const Opt = ({ on, label, sub, onPick }: { on: boolean; label: string; sub?: string; onPick: () => void }) => (
  <button onClick={onPick} className="flex w-full items-center justify-between py-3.5 text-left"><span><span className={`block text-[15px] ${on ? "font-semibold text-lime" : "text-ink"}`}>{label}</span>{sub && <span className="block text-[12px] text-faint">{sub}</span>}</span>{on && <Check />}</button>
);
const input = "h-12 w-full rounded-2xl border border-white/[0.08] bg-white/[0.04] px-4 text-[15px] text-ink outline-none placeholder:text-faint focus:border-lime/50";

/** square crop of a picked picture: zoom and move it inside the circle, then save a 256px copy on this device */
function CropSheet({ src, onClose }: { src: string | null; onClose: () => void }) {
  const [z, setZ] = useState(1), [x, setX] = useState(50), [y, setY] = useState(50);
  const img = useRef<HTMLImageElement | null>(null);
  const [dim, setDim] = useState<[number, number] | null>(null);
  useEffect(() => { setZ(1); setX(50); setY(50); setDim(null); if (!src) return; const i = new Image(); i.onload = () => { img.current = i; setDim([i.naturalWidth, i.naturalHeight]); }; i.src = src; }, [src]);
  const P = 220;
  const s = dim ? Math.max(P / dim[0], P / dim[1]) * z : 1;
  const save = () => {
    if (!dim || !img.current) return;
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const k = 256 / P, w = dim[0] * s * k, h = dim[1] * s * k;
    c.getContext("2d")!.drawImage(img.current, (256 - w) * (x / 100), (256 - h) * (y / 100), w, h);
    saveProfile({ avatar: c.toDataURL("image/jpeg", 0.88) });
    onClose();
  };
  return (
    <Sheet open={!!src} onClose={onClose} title="Crop picture">
      <div className="flex flex-col items-center">
        <div className="relative overflow-hidden rounded-full border-2 border-lime/60" style={{ width: P, height: P, backgroundImage: src ? `url(${src})` : undefined, backgroundRepeat: "no-repeat", backgroundSize: dim ? `${dim[0] * s}px ${dim[1] * s}px` : "cover", backgroundPosition: `${x}% ${y}%` }} />
        <div className="mt-5 w-full space-y-3 text-[12px] text-dim">
          <label className="flex items-center gap-3"><span className="w-12">Zoom</span><input type="range" min={1} max={3} step={0.01} value={z} onChange={(e) => setZ(+e.target.value)} className="flex-1 accent-[#C8F560]" /></label>
          <label className="flex items-center gap-3"><span className="w-12">Left</span><input type="range" min={0} max={100} value={x} onChange={(e) => setX(+e.target.value)} className="flex-1 accent-[#C8F560]" /></label>
          <label className="flex items-center gap-3"><span className="w-12">Up</span><input type="range" min={0} max={100} value={y} onChange={(e) => setY(+e.target.value)} className="flex-1 accent-[#C8F560]" /></label>
        </div>
        <button onClick={save} className="btn btn-lime mt-5 h-[52px] w-full rounded-full text-[15px]">Save picture</button>
      </div>
    </Sheet>
  );
}

function Glyph({ d }: { d: string }) { return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>; }

export default function Settings() {
  const router = useRouter();
  const w = useWallet();
  const { t, lang, theme, setLang, setTheme } = useI18n();
  const me = useProfile();
  const [tab, setTab] = useState<Tab>("info");
  const [sheet, setSheet] = useState<string | null>(null);
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [nick, setNick] = useState("");
  const [crop, setCrop] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [anti, setAnti] = useState("");
  const [antiIn, setAntiIn] = useState("");
  const [small, setSmall] = useState(false);
  const [notes, setNotes] = useState<Record<string, boolean>>({ dividends: true, perps: true, predict: true });
  const [tip, setTip] = useState(true);
  const [ua, setUa] = useState("This device");
  const file = useRef<HTMLInputElement>(null);
  const acct = w.account;
  const addr = w.publicKey?.toBase58() ?? null;
  const uid = acct?.id ? acct.id.replace("did:privy:", "").slice(0, 10) : addr ? addr.slice(0, 8) : null;

  useEffect(() => {
    setEl(document.body);
    setAnti(localStorage.getItem("coupon.antiphish") ?? "");
    setSmall(localStorage.getItem("coupon.hideSmall") === "1");
    setNotes(notePrefs());
    setTip(localStorage.getItem("coupon.tip.closed") !== "1");
    const u = navigator.userAgent;
    const br = /Edg\//.test(u) ? "Edge" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : /Firefox\//.test(u) ? "Firefox" : "Browser";
    const os = /iPhone|iPad/.test(u) ? "iOS" : /Android/.test(u) ? "Android" : /Mac OS/.test(u) ? "macOS" : /Windows/.test(u) ? "Windows" : /Linux/.test(u) ? "Linux" : "";
    setUa(`${br}${os ? ` on ${os}` : ""}`);
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(null), 2200); };
  const pickFile = (f: File | undefined) => { if (!f) return; const r = new FileReader(); r.onload = () => setCrop(String(r.result)); r.readAsDataURL(f); };
  const methods = [acct?.google, acct?.twitter, acct?.email, acct?.wallets.length ? "w" : null].filter(Boolean).length;
  const setNote = (k: string, v: boolean) => { const n = { ...notes, [k]: v }; setNotes(n); localStorage.setItem("coupon.notes.prefs", JSON.stringify(n)); };
  const clearCache = () => {
    const keep = new Set(["coupon.lastLogin", "coupon.nick", "coupon.avatar"]);
    Object.keys(localStorage).filter((k) => k.startsWith("coupon.") && !keep.has(k)).forEach((k) => localStorage.removeItem(k));
    sessionStorage.clear();
    setSheet(null); flash("Cache cleared");
  };
  const logout = async () => { await w.disconnect().catch(() => {}); router.push("/app"); };
  const method = (k: "google" | "twitter" | "email" | "wallet", label: string, val: string | null) => (
    <Row key={k} label={label} value={val ?? "Not linked"} right={
      !acct ? undefined : val
        ? <button disabled={methods <= 1} onClick={async () => { try { await acct.unlink(k); flash(`${label} unlinked`); } catch { flash("Could not unlink"); } }} className="rounded-full border border-white/15 px-3.5 py-1.5 text-[12.5px] font-semibold text-ink disabled:opacity-35">Unlink</button>
        : <button onClick={() => acct.link(k)} className="rounded-full bg-lime/15 px-3.5 py-1.5 text-[12.5px] font-semibold text-lime">Link</button>
    } />
  );

  if (!el) return null;
  const docs = [["terms", "Terms of use"], ["privacy", "Privacy policy"], ["risk", "Risk disclosure"], ["cookies", "Cookie preferences"]] as const;
  return createPortal(
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-bg" style={{ "--color-lime": "#C8F560", "--color-lime-2": "#DCFF8A" } as React.CSSProperties}>
      <div className="mx-auto max-w-[640px] px-5 pb-16" style={{ paddingTop: "max(14px, env(safe-area-inset-top))" }}>
        <div className="grid grid-cols-[40px_1fr_auto] items-center">
          <button aria-label="Back" onClick={() => (((window as unknown as { __couponNav?: number }).__couponNav ?? 0) > 1 ? router.back() : router.push("/app"))} className="grid h-9 w-9 place-items-center rounded-full text-ink"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 5l-7 7 7 7" /></svg></button>
          <div className="text-center text-[17px] font-semibold text-ink">User Center</div>
          <div className="flex items-center text-dim">
            <button aria-label="Theme" onClick={() => setSheet("theme")} className="grid h-9 w-9 place-items-center rounded-full hover:text-ink"><Glyph d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" /></button>
            <button aria-label="Language" onClick={() => setSheet("lang")} className="grid h-9 w-9 place-items-center rounded-full hover:text-ink"><Glyph d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.600 3.800 5.600 3.800 9S14.500 18.400 12 21c-2.500-2.600-3.800-5.600-3.800-9S9.500 5.600 12 3z" /></button>
          </div>
        </div>

        {tip && (
          <div className="coupon-hero on-dark relative mt-4 flex items-start gap-3 overflow-hidden rounded-[28px] p-5">
            <NetGrid size={240} />
            <span className="relative mt-0.5 text-lime"><FlatIcon name="shield" size={20} /></span>
            <div className="relative flex-1"><div className="text-[15px] font-semibold text-ink">COUPON Protect</div><div className="mt-0.5 text-[12.5px] leading-5 text-dim">COUPON will never ask for your seed phrase or private key. Check the address before you sign.</div></div>
            <button aria-label="Dismiss" onClick={() => { setTip(false); localStorage.setItem("coupon.tip.closed", "1"); }} className="relative text-faint hover:text-ink"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
          </div>
        )}

        <div role="tablist" className="mt-5 flex gap-1.5">
          {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} aria-label={t(l)} className={`relative h-10 min-w-0 flex-auto whitespace-nowrap rounded-full px-2 text-[12px] font-medium transition-colors sm:px-4 sm:text-[14px] ${tab === k ? "bg-ink text-bg" : "bg-surface-3 text-dim"}`}>{t(l)}</button>)}
        </div>

        <div className="mt-4 rounded-[24px] bg-surface px-4">
          {tab === "info" && (
            <>
              <Row label="Profile picture" onClick={() => file.current?.click()} right={<span className="flex items-center gap-2 text-faint">{me.avatar ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={me.avatar} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="grid h-10 w-10 place-items-center rounded-full bg-lime text-[15px] font-bold text-bg">{me.nick ? me.nick.slice(0, 1).toUpperCase() : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0" /></svg>}</span>}<Chev /></span>} />
              <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
              <Row label="Nickname" value={me.nick || "Set a nickname"} onClick={() => { setNick(me.nick); setSheet("nick"); }} />
              <Row label="UID" value={uid ?? "Connect to see"} right={uid ? <button onClick={() => { navigator.clipboard?.writeText(uid).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1400); }} className="text-[12.5px] font-semibold text-lime">{copied ? "Copied" : "Copy"}</button> : undefined} />
              <Row label="Wallet" value={addr ? short(addr) : "Not connected"} right={!addr ? <button onClick={() => w.openConnect()} className="rounded-full bg-lime px-4 py-1.5 text-[12.5px] font-bold text-bg">Connect</button> : undefined} />
              <Row label="Identity verification" value="Not required" onClick={() => setSheet("kyc")} />
            </>
          )}
          {tab === "security" && (
            <>
              <div className="pb-1 pt-3 micro text-faint">Login methods</div>
              {method("google", "Google", acct?.google ? mask(acct.google) : null)}
              {method("email", "Email", acct?.email ? mask(acct.email) : null)}
              {method("twitter", "X", acct?.twitter ? `@${acct.twitter.slice(0, 3)}***` : null)}
              {method("wallet", "Phantom or other wallet", acct?.wallets[0] ? short(acct.wallets[0].address) : null)}
              <div className="pb-1 pt-5 micro text-faint">Protection</div>
              <Row label="Export embedded wallet" value={acct?.embedded ? short(acct.embedded) : "No embedded wallet"} onClick={acct?.embedded ? () => acct.exportKey().catch(() => flash("Export was cancelled")) : undefined} />
              <Row label="Anti-phishing code" value={anti ? "•".repeat(Math.min(anti.length, 8)) : "Not set"} onClick={() => { setAntiIn(anti); setSheet("anti"); }} />
              <Row label="Active devices" value="1 device" onClick={() => setSheet("devices")} />
            </>
          )}
          {tab === "pref" && (
            <>
              <Row label={t("Display currency")} value="USD" onClick={() => setSheet("cur")} />
              <Row label={t("Language")} value={LANGS.find((l) => l.id === lang)?.native ?? "English"} onClick={() => setSheet("lang")} />
              <Row label={t("Theme")} value={t(theme === "light" ? "Light" : theme === "system" ? "System" : "Dark")} onClick={() => setSheet("theme")} />
              <Row label={t("Hide small balances by default")} right={<Toggle on={small} onChange={(v) => { setSmall(v); localStorage.setItem("coupon.hideSmall", v ? "1" : "0"); }} />} />
              <div className="pb-1 pt-5 micro text-faint">Notifications</div>
              {NOTE_KINDS.map(([k, l, sub]) => (
                <div key={k} className="flex min-h-[60px] items-center gap-3 border-b border-white/[0.06] py-3 last:border-b-0"><span className="flex-1"><span className="block text-[15px] text-ink">{l}</span><span className="block text-[12px] text-faint">{sub}</span></span><Toggle on={notes[k]} onChange={(v) => setNote(k, v)} /></div>
              ))}
            </>
          )}
          {tab === "general" && (
            <>
              {docs.map(([k, l]) => <Link key={k} href={`/legal/${k}`} className="flex min-h-[58px] items-center gap-3 border-b border-white/[0.06] py-3"><span className="flex-1 text-[15px] text-ink">{l}</span><span className="text-faint"><Chev /></span></Link>)}
              <Row label="Help and FAQ" onClick={() => setSheet("faq")} />
              <a href="https://github.com/xElvolution/coupon/issues" target="_blank" rel="noreferrer" className="flex min-h-[58px] items-center gap-3 border-b border-white/[0.06] py-3"><span className="flex-1 text-[15px] text-ink">Contact support</span><span className="text-faint"><Chev /></span></a>
              <Row label="About" value={`Version ${VERSION}`} onClick={() => setSheet("about")} />
              <Row label="Clear cache" onClick={() => setSheet("clear")} />
            </>
          )}
        </div>

        {(tab === "info" || tab === "security") && (
          <div className="mt-4 rounded-[24px] bg-surface px-4">
            <Row label={t("Theme")} value={t(theme === "light" ? "Light" : theme === "system" ? "System" : "Dark")} onClick={() => setSheet("theme")} />
            <Row label={t("Language")} value={LANGS.find((l) => l.id === lang)?.native ?? "English"} onClick={() => setSheet("lang")} />
            <Row label="Help and FAQ" onClick={() => setSheet("faq")} />
            <Row label="About" value={`Version ${VERSION}`} onClick={() => setSheet("about")} />
          </div>
        )}

        <button onClick={logout} className="mt-8 h-[54px] w-full rounded-full border border-white/25 text-[16px] font-semibold text-ink active:scale-[0.99]">{t("Log out")}</button>
        {msg && <div className="mt-3 text-center text-[13px] text-lime">{msg}</div>}
      </div>

      <CropSheet src={crop} onClose={() => setCrop(null)} />
      <Sheet open={sheet === "nick"} onClose={() => setSheet(null)} title="Nickname">
        <input value={nick} onChange={(e) => setNick(e.target.value.slice(0, 20))} placeholder="Your nickname" className={input} autoFocus />
        <div className="mt-1 text-right text-[11.5px] text-faint">{nick.length}/20</div>
        <button onClick={() => { saveProfile({ nick: nick.trim() }); setSheet(null); }} className="btn btn-lime mt-4 h-[52px] w-full rounded-full text-[15px]">Save</button>
      </Sheet>
      <Sheet open={sheet === "kyc"} onClose={() => setSheet(null)} title="Identity verification">
        <div className="flex flex-col items-center text-center"><span className="grid h-14 w-14 place-items-center rounded-full border border-lime/30 bg-lime/10 text-lime"><FlatIcon name="shield" size={26} /></span><div className="mt-3 text-[17px] font-semibold text-ink">Not required</div><div className="mt-1 text-[13px] text-dim">You can trade without ID checks today. If that changes, you will be asked here first.</div></div>
        <button onClick={() => setSheet(null)} className="btn btn-lime mt-5 h-[52px] w-full rounded-full text-[15px]">Done</button>
      </Sheet>
      <Sheet open={sheet === "anti"} onClose={() => setSheet(null)} title="Anti-phishing code">
        <input value={antiIn} onChange={(e) => setAntiIn(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 12))} placeholder="4 to 12 letters or numbers" className={input} autoFocus />
        <div className="mt-2 text-[12px] text-faint">Pick a word only you know. Real COUPON screens that show it are genuine.</div>
        <button disabled={antiIn.length > 0 && antiIn.length < 4} onClick={() => { localStorage.setItem("coupon.antiphish", antiIn); setAnti(antiIn); setSheet(null); flash(antiIn ? "Code saved" : "Code removed"); }} className="btn btn-lime mt-4 h-[52px] w-full rounded-full text-[15px] disabled:opacity-40">Save</button>
      </Sheet>
      <Sheet open={sheet === "devices"} onClose={() => setSheet(null)} title="Active devices">
        <div className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4"><span className="grid h-10 w-10 place-items-center rounded-full bg-lime/10 text-lime"><Glyph d="M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2" /></span><span className="flex-1"><span className="block text-[15px] font-semibold text-ink">{ua}</span><span className="block text-[12px] text-up">This device, active now</span></span></div>
        <button onClick={async () => { setSheet(null); await logout(); }} className="mt-4 h-[52px] w-full rounded-full border border-white/25 text-[15px] font-semibold text-ink">Sign out of this device</button>
      </Sheet>
      <Sheet open={sheet === "cur"} onClose={() => setSheet(null)} title="Display currency"><Opt on label="USD" sub="US dollar" onPick={() => setSheet(null)} /><div className="pt-2 text-[12px] text-faint">All balances are priced in US dollars.</div></Sheet>
      <Sheet open={sheet === "lang"} onClose={() => setSheet(null)} title={t("Language")}>
        {LANGS.map((l) => (
          <Opt key={l.id} on={lang === l.id} label={l.native} onPick={() => { setLang(l.id); setSheet(null); }} />
        ))}
      </Sheet>
      <Sheet open={sheet === "theme"} onClose={() => setSheet(null)} title={t("Theme")}>
        <Opt on={theme === "dark"} label={t("Dark")} sub={t("Easy on the eyes, made for charts")} onPick={() => { setTheme("dark"); setSheet(null); }} />
        <Opt on={theme === "light"} label={t("Light")} sub={t("A light, bright look")} onPick={() => { setTheme("light"); setSheet(null); }} />
        <Opt on={theme === "system"} label={t("System")} sub={t("Follows your device")} onPick={() => { setTheme("system"); setSheet(null); }} />
      </Sheet>
      <Sheet open={sheet === "faq"} onClose={() => setSheet(null)} title="Help and FAQ">
        <div className="space-y-5 text-[14px]">
          {[["What is a tokenized stock?", "A token on Solana that tracks a real share. You trade it any time, in any size."], ["What is Split and coupon?", "Split a stock into its price part and its dividend part. Keep one, sell the other."], ["Who holds my funds?", "You do. COUPON is non-custodial and every transaction is signed by your wallet."], ["How do dividends arrive?", "Hold the stock or its coupon and the payout lands in your vault. Collect it from Assets."]].map(([q, a]) => <div key={q}><div className="font-semibold text-ink">{q}</div><div className="mt-1 leading-6 text-dim">{a}</div></div>)}
        </div>
      </Sheet>
      <Sheet open={sheet === "about"} onClose={() => setSheet(null)} title="About COUPON">
        <div className="space-y-3 text-[14px]"><div className="flex justify-between"><span className="text-dim">Version</span><span className="fig text-ink">{VERSION}</span></div><div className="flex justify-between"><span className="text-dim">Network</span><span className="text-ink">Solana</span></div><div className="flex justify-between"><span className="text-dim">Prices</span><span className="text-ink">Pyth and Jupiter</span></div><div className="flex justify-between"><span className="text-dim">Sign in</span><span className="text-ink">Privy</span></div></div>
      </Sheet>
      <Sheet open={sheet === "clear"} onClose={() => setSheet(null)} title="Clear cache">
        <div className="text-center text-[13.5px] text-dim">This resets saved filters and hidden balances on this device. Your nickname and picture stay.</div>
        <button onClick={clearCache} className="btn btn-lime mt-5 h-[52px] w-full rounded-full text-[15px]">Clear cache</button>
      </Sheet>
    </div>,
    el,
  );
}
