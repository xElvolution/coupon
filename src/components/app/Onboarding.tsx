"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useTime, useTransform } from "framer-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { upcoming } from "@/components/dividends/parts";
import { Logo, fmtPx } from "@/components/perps/parts";
import { Rosette } from "@/components/Guilloche";
import { useWallet, useWalletModal } from "@/lib/wallet";
import FlatIcon from "@/components/v3/FlatIcon";
import { Mark } from "@/components/v3/Brand";

const KEY = "coupon.onboarded";

const COPY = [
  { chip: null as null | { icon: "convert" | "calendar" | "perps"; label: string }, h: ["Stocks and crypto,", "in one place."], p: "Hold Apple, the S&P 500 or SOL side by side. One USDC balance pays for all of it." },
  { chip: { icon: "calendar" as const, label: "Dividends" }, h: ["Get paid", "just for holding."], p: "Many stocks share their profits. COUPON shows every payout date and pays yours in USDC." },
  { chip: { icon: "convert" as const, label: "Trade" }, h: ["Trade any hour,", "from one balance."], p: "Buy spot, open perps, strip a stock's dividends or predict the next payout. Markets stay open 24/7 on Solana." },
];

function Float({ i, x, y, rot, w, seed, children }: { i: number; x: string; y: number; rot: number; w: number; seed: number; children: ReactNode }) {
  const t = useTime();
  const bob = useTransform(t, (v) => Math.sin(v / 1300 + seed) * 4);
  return (
    <motion.div initial={{ opacity: 0, scale: 0.82, y: y + 34, rotate: rot * 2, filter: "blur(8px)" }} animate={{ opacity: 1, scale: 1, y, rotate: rot, filter: "blur(0px)" }}
      transition={{ type: "spring", stiffness: 170, damping: 18, delay: 0.12 + i * 0.09 }} style={{ position: "absolute", left: x, top: 0, width: w }}>
      <motion.div style={{ y: bob }} className="ob-card rounded-[22px] p-3.5">{children}</motion.div>
    </motion.div>
  );
}

function Blob() {
  const t = useTime();
  const br = useTransform(t, (v) => { const a = (k: number) => 50 + Math.sin(v / 1700 + k) * 9; return `${a(0)}% ${100 - a(1)}% ${a(2)}% ${100 - a(3)}% / ${a(4)}% ${a(5)}% ${100 - a(6)}% ${100 - a(7)}%`; });
  const rot = useTransform(t, (v) => v / 120);
  return <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 120, damping: 16 }} className="absolute left-1/2 top-[70px] -ml-[118px] h-[236px] w-[236px] bg-lime" style={{ borderRadius: br, rotate: rot }} />;
}

function Visual({ n }: { n: number }) {
  const { assets } = useUniverse();
  const by = (s: string) => assets.find((a) => a.symbol === s || a.ticker === s);
  const aapl = by("AAPLx"), sol = by("SOL"), spy = by("SPYx");
  const ups = useMemo(() => upcoming(assets).slice(0, 2), [assets]);
  const px = (a?: { price: number | null }) => (a?.price ? `$${fmtPx(a.price)}` : "");
  const chg = (c?: number | null) => (c == null ? "" : `${c >= 0 ? "+" : "\u2212"}${Math.abs(c * 100).toFixed(2)}%`);
  if (n === 0) return (
    <>
      <Blob />
      <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 160, damping: 16, delay: 0.1 }}
        className="absolute left-1/2 top-[132px] -ml-[62px] grid h-[124px] w-[124px] place-items-center overflow-hidden rounded-full bg-[#161615] shadow-[0_18px_40px_-16px_rgba(0,0,0,0.5)]">
        <Rosette size={190} className="absolute text-lime" opacity={0.45} rings={3} strokeWidth={0.45} spin />
        <svg className="relative" width="52" height="38" viewBox="0 0 56 40" aria-hidden><path d="M6 2h44a4 4 0 0 1 4 4v8a6 6 0 0 0 0 12v8a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4v-8a6 6 0 0 0 0-12V6a4 4 0 0 1 4-4z" fill="#c8f560" /><path d="M25 13.2a7.2 7.2 0 1 0 0 13.6" fill="none" stroke="#111" strokeWidth="4.6" strokeLinecap="round" /><path d="M35 9.5v3.6m0 5.4v3.6m0 5.4v3.6" stroke="#111" strokeWidth="3.6" strokeLinecap="round" /></svg>
      </motion.div>
      <Float i={0} x="2%" y={22} rot={-7} w={152} seed={0}>
        <div className="flex items-center gap-2"><Logo symbol="AAPLx" size={28} /><div className="text-[13.5px] font-bold ob-t">Apple</div></div>
        <div className="num mt-2.5 text-[22px] font-extrabold tracking-[-0.04em] ob-t">{px(aapl) || "AAPLx"}</div>
        <div className={`num text-[12.5px] font-semibold ${(aapl?.change24h ?? 0) >= 0 ? "text-up" : "text-down"}`}>{chg(aapl?.change24h)}</div>
      </Float>
      <Float i={1} x="52%" y={236} rot={6} w={152} seed={2}>
        <div className="flex items-center gap-2"><Logo symbol="SOL" size={28} /><div className="text-[13.5px] font-bold ob-t">Solana</div></div>
        <div className="num mt-2.5 text-[22px] font-extrabold tracking-[-0.04em] ob-t">{px(sol) || "SOL"}</div>
        <div className={`num text-[12.5px] font-semibold ${(sol?.change24h ?? 0) >= 0 ? "text-up" : "text-down"}`}>{chg(sol?.change24h)}</div>
      </Float>
      <Float i={2} x="58%" y={34} rot={5} w={132} seed={4}>
        <div className="text-[12.5px] ob-s">One balance</div>
        <div className="mt-2 flex gap-1">
          <span className="grid h-[26px] flex-1 place-items-center rounded-full ob-seg-on text-[12px] font-semibold">Stocks</span>
          <span className="grid h-[26px] flex-1 place-items-center rounded-full ob-seg-off text-[12px] font-semibold">Crypto</span>
        </div>
      </Float>
    </>
  );
  if (n === 1) {
    const rows = ups.length ? ups.map((u) => ({ sym: u.a.symbol, name: u.a.name, sub: `Next payout ${new Date(u.next.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, y: `${(u.d.yield * 100).toFixed(2)}% a year` })) : [{ sym: "SPYx", name: spy?.name ?? "S&P 500", sub: "Next payout", y: "" }, { sym: "AAPLx", name: aapl?.name ?? "Apple", sub: "Next payout", y: "" }];
    return (
      <>
        <Blob />
        <Float i={0} x="6%" y={46} rot={-5} w={248} seed={0}><PayRow r={rows[0]} /></Float>
        <Float i={1} x="18%" y={136} rot={3} w={248} seed={1.5}><PayRow r={rows[1] ?? rows[0]} /></Float>
        <Float i={2} x="44%" y={232} rot={-4} w={168} seed={3}>
          <div className="flex items-center gap-2 text-[13px] font-bold ob-t"><span className="ob-icon grid h-7 w-7 place-items-center rounded-full"><FlatIcon name="calendar" size={15} /></span>Paid in USDC</div>
          <div className="mt-1.5 text-[12px] ob-s">Straight to your balance</div>
        </Float>
      </>
    );
  }
  return (
    <>
      <Blob />
      <Float i={0} x="6%" y={40} rot={-5} w={178} seed={0}>
        <div className="flex items-center justify-between"><span className="text-[13.5px] font-bold ob-t">Spot</span><span className="num text-[12px] ob-s">{aapl?.ticker ?? "AAPL"}</span></div>
        <div className="mt-2 flex gap-1.5"><span className="grid h-8 flex-1 place-items-center rounded-full bg-lime text-[12.5px] font-bold text-[#121a02]">Buy</span><span className="grid h-8 flex-1 place-items-center rounded-full ob-seg-off text-[12.5px] font-bold">Sell</span></div>
      </Float>
      <Float i={1} x="46%" y={118} rot={5} w={170} seed={2}>
        <div className="text-[13.5px] font-bold ob-t">Perps</div>
        <div className="mt-1 text-[12px] ob-s">Long or short, up to 10x</div>
      </Float>
      <Float i={2} x="8%" y={210} rot={-3} w={176} seed={4}>
        <div className="text-[13.5px] font-bold ob-t">Coupon strips</div>
        <div className="mt-1 text-[12px] ob-s">Sell next year&apos;s dividends today</div>
      </Float>
      <Float i={3} x="50%" y={262} rot={4} w={150} seed={5}>
        <div className="text-[13.5px] font-bold ob-t">Predict</div>
        <div className="mt-1 text-[12px] ob-s">Will the payout rise?</div>
      </Float>
    </>
  );
}

function PayRow({ r }: { r: { sym: string; name: string; sub: string; y: string } }) {
  return (
    <div className="flex items-center gap-2.5">
      <Logo symbol={r.sym} size={36} />
      <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-bold ob-t">{r.name}</div><div className="mt-0.5 text-[12px] ob-s">{r.sub}</div></div>
      <div className="num text-[12.5px] font-bold text-up">{r.y}</div>
    </div>
  );
}

/** true from 1024px up; false on first render so phones never flash the wide layout */
function useDesktop() {
  const [d, setD] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(min-width: 1024px)");
    const f = () => setD(q.matches);
    f();
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, []);
  return d;
}

/** Desktop onboarding: a split screen. Left, the same visual scaled up. Right, copy and controls centred in a max-width column. */
function DesktopOb({ n, go, next, done, login, dir }: { n: number; go: (k: number) => void; next: () => void; done: () => void; login: () => void; dir: number }) {
  const c = COPY[n];
  const [scale, setScale] = useState(1.5);
  useEffect(() => {
    const f = () => setScale(Math.max(1.1, Math.min(1.9, (window.innerWidth / 2 - 80) / 392, (window.innerHeight - 160) / 352)));
    f();
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") { e.preventDefault(); go(n + 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); go(n - 1); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [n, go]);
  return (
    <div className="relative grid h-full w-full grid-cols-2 overflow-hidden bg-bg">
      <div className="ob-panel relative overflow-hidden">
        <div className="absolute left-8 top-7 z-10 flex items-center gap-2.5"><Mark size={30} /><span className="ob-title font-sans text-[16px] font-extrabold tracking-[0.22em]">COUPON</span></div>
        <div className="absolute inset-0 grid place-items-center">
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.div key={n} custom={dir}
              variants={{ enter: (d: number) => ({ x: d * 120, opacity: 0 }), center: { x: 0, opacity: 1 }, exit: (d: number) => ({ x: -d * 120, opacity: 0 }) }}
              initial="enter" animate="center" exit="exit" transition={{ x: { type: "spring", stiffness: 240, damping: 30 }, opacity: { duration: 0.28 } }}
              style={{ width: 392, height: 352, scale }} className="relative">
              <Visual n={n} />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
      <div className="relative flex flex-col">
        <button type="button" onClick={done} className="ob-chip absolute right-8 top-6 z-10 inline-flex h-11 items-center rounded-full px-5 text-[14px] font-semibold">Skip</button>
        <div className="flex flex-1 items-center">
          <div className="mx-auto w-full max-w-[500px] px-10">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={n} initial={{ opacity: 0, y: 16, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}>
                <div className="h-8">
                  {c.chip && <span className="inline-flex h-8 items-center gap-1.5 rounded-full ob-chip pl-2.5 pr-3.5 text-[13.5px] font-semibold"><FlatIcon name={c.chip.icon} size={15} />{c.chip.label}</span>}
                </div>
                <h1 className="mt-4 text-[clamp(44px,4.4vw,64px)] font-extrabold leading-[1.02] tracking-[-0.05em] ob-title">{c.h[0]}<br />{c.h[1]}</h1>
                <p className="mt-5 max-w-[420px] text-[18px] leading-[1.5] ob-muted">{c.p}</p>
              </motion.div>
            </AnimatePresence>
            <div className="mt-9 flex gap-1.5">
              {[0, 1, 2].map((k) => (
                <motion.button key={k} aria-label={`Step ${k + 1}`} aria-current={k === n ? "step" : undefined} onClick={() => go(k)} animate={{ width: k === n ? 26 : 8 }} transition={{ type: "spring", stiffness: 420, damping: 30 }} className="ob-dot h-2 rounded-full" />
              ))}
            </div>
            <motion.button whileTap={{ scale: 0.98 }} transition={{ type: "spring", stiffness: 520, damping: 22 }} onClick={next} className="ob-cta relative mt-6 flex h-[60px] w-full max-w-[360px] items-center justify-center rounded-full text-[16.5px] font-bold">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={n === 2 ? "go" : "next"} initial={{ y: 18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -18, opacity: 0 }}>{n === 2 ? "Get started" : "Continue"}</motion.span>
              </AnimatePresence>
              <span className="absolute right-[7px] top-[7px] grid h-[46px] w-[46px] place-items-center rounded-full ob-cta-arrow">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </span>
            </motion.button>
            <div className="mt-5 text-[14.5px] ob-muted">
              Already have an account? <button onClick={login} className="font-bold ob-strong">Log in</button>
            </div>
            <div className="mt-8 text-[12px] ob-muted">Tip: use the left and right arrow keys to move between steps.</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Three plain screens shown once before first entry. Swipe, tap Continue, or skip with Log in. */
export default function Onboarding() {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(0);
  const dir = useRef(1);
  const { setVisible } = useWalletModal();
  const { authReady: privyReady, authed } = useWallet();
  // if the sign-in service never loads, nobody can be signed in, so treat the visitor as signed out
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => { if (privyReady) return; const t = setTimeout(() => setGaveUp(true), 6000); return () => clearTimeout(t); }, [privyReady]);
  const authReady = privyReady || gaveUp;
  // only signed-out visitors see it; a signed-in user never does, even with storage cleared
  useEffect(() => {
    if (!authReady) return;
    if (authed) { setOpen(false); try { localStorage.setItem(KEY, "1"); } catch { /* storage blocked */ } return; }
    try { if (!localStorage.getItem(KEY) || new URLSearchParams(location.search).get("onboarding") === "1") setOpen(true); } catch { /* storage blocked */ }
  }, [authReady, authed]);
  const done = () => { try { localStorage.setItem(KEY, "1"); } catch { /* storage blocked */ } setOpen(false); };
  const go = (k: number) => { dir.current = k >= n ? 1 : -1; setN(Math.max(0, Math.min(2, k))); };
  const next = () => (n < 2 ? go(n + 1) : done());
  const c = COPY[n];
  const desktop = useDesktop();
  return (
    <AnimatePresence>
      {open && (
        <motion.div key="ob" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, filter: "blur(8px)" }} transition={{ duration: 0.35 }} className="ob-wrap fixed inset-0 z-[200] flex justify-center">
          {desktop ? <DesktopOb n={n} go={go} next={next} done={done} login={() => { done(); setVisible(true); }} dir={dir.current} /> : (
          <div className="relative flex h-full w-full max-w-[440px] flex-col overflow-hidden bg-bg pt-[max(env(safe-area-inset-top),14px)]">
            <div className="relative flex-1 overflow-hidden">
              <AnimatePresence mode="popLayout" initial={false} custom={dir.current}>
                <motion.div key={n} custom={dir.current}
                  variants={{ enter: (d: number) => ({ x: d * 240, opacity: 0 }), center: { x: 0, opacity: 1 }, exit: (d: number) => ({ x: -d * 240, opacity: 0 }) }}
                  initial="enter" animate="center" exit="exit" transition={{ x: { type: "spring", stiffness: 240, damping: 30 }, opacity: { duration: 0.28 } }}
                  drag="x" dragSnapToOrigin dragElastic={0.5} dragConstraints={{ left: 0, right: 0 }} style={{ touchAction: "pan-y" }}
                  onDragEnd={(_, i) => { const d = i.offset.x + i.velocity.x * 0.2; if (d < -70) go(n + 1); else if (d > 70) go(n - 1); }}
                  className="absolute inset-0 flex flex-col px-6">
                  <div className="flex flex-1 items-center"><div className="relative -mx-2 h-[352px] w-full shrink-0"><Visual n={n} /></div></div>
                  <motion.div initial={{ opacity: 0, y: 16, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}>
                    <div className="mt-1 h-8">
                      {c.chip && <span className="inline-flex h-8 items-center gap-1.5 rounded-full ob-chip pl-2.5 pr-3.5 text-[13.5px] font-semibold"><FlatIcon name={c.chip.icon} size={15} />{c.chip.label}</span>}
                    </div>
                    <h1 className="mt-3.5 text-[36px] font-extrabold leading-[1.02] tracking-[-0.05em] ob-title min-[400px]:text-[40px]">{c.h[0]}<br />{c.h[1]}</h1>
                    <p className="mt-3.5 max-w-[330px] text-[16px] leading-[1.45] ob-muted">{c.p}</p>
                  </motion.div>
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="px-5 pb-[max(env(safe-area-inset-bottom),22px)]">
              <div className="mb-5 flex justify-center gap-1.5">
                {[0, 1, 2].map((k) => (
                  <motion.button key={k} aria-label={`Step ${k + 1}`} aria-current={k === n ? "step" : undefined} onClick={() => go(k)} animate={{ width: k === n ? 22 : 7 }} transition={{ type: "spring", stiffness: 420, damping: 30 }} className="ob-dot h-[7px] rounded-full" />
                ))}
              </div>
              <motion.button whileTap={{ scale: 0.97 }} transition={{ type: "spring", stiffness: 520, damping: 22 }} onClick={next} className="ob-cta relative flex h-[60px] w-full items-center justify-center rounded-full text-[16.5px] font-bold">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span key={n === 2 ? "go" : "next"} initial={{ y: 18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -18, opacity: 0 }}>{n === 2 ? "Get started" : "Continue"}</motion.span>
                </AnimatePresence>
                <span className="absolute right-[7px] top-[7px] grid h-[46px] w-[46px] place-items-center rounded-full ob-cta-arrow">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </span>
              </motion.button>
              <div className="mt-4 text-center text-[14px] ob-muted">
                Already have an account? <button onClick={() => { done(); setVisible(true); }} className="font-bold ob-strong">Log in</button>
              </div>
            </div>
          </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
