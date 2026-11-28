"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Particles from "./Particles";

const WORD = "COUPON";
const GLYPHS = "$%#0123456789ABCDEFX";

/** Plays once per session: two ticket halves meet, the perforation draws, the name decodes, curtains part. */
export default function Intro() {
  const [show, setShow] = useState(true);
  const [txt, setTxt] = useState("      ");
  useEffect(() => {
    if (document.documentElement.classList.contains("intro-seen")) { setShow(false); return; }
    sessionStorage.setItem("coupon.intro", "1");
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const e = t - t0 - 900;
      setTxt(WORD.split("").map((c, i) => (e > i * 90 + 260 ? c : e > i * 90 ? GLYPHS[Math.floor(Math.random() * GLYPHS.length)] : " ")).join(""));
      if (e < 1000) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const done = setTimeout(() => setShow(false), 2900);
    return () => { cancelAnimationFrame(raf); clearTimeout(done); };
  }, []);

  const ease = [0.16, 1, 0.3, 1] as const;
  return (
    <AnimatePresence>
      {show && (
        <motion.div key="intro" className="intro-root fixed inset-0 z-[200] cursor-pointer overflow-hidden" onClick={() => setShow(false)} exit={{ pointerEvents: "none" }}>
          <motion.div className="absolute inset-x-0 top-0 h-1/2 bg-[#05070a]" exit={{ y: "-100%" }} transition={{ duration: 0.8, ease }} />
          <motion.div className="absolute inset-x-0 bottom-0 h-1/2 bg-[#05070a]" exit={{ y: "100%" }} transition={{ duration: 0.8, ease }} />
          <motion.div className="absolute inset-0" exit={{ opacity: 0, scale: 1.08 }} transition={{ duration: 0.5 }}>
            <Particles density={1.4} className="absolute inset-0 h-full w-full" />
            <div className="absolute left-1/2 top-1/2 h-[60vmin] w-[60vmin] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(200,245,96,0.18),transparent_65%)]" />
            <div className="absolute inset-0 grid place-items-center [perspective:900px]">
              <div className="flex flex-col items-center">
                <div className="relative h-[150px] w-[200px] sm:h-[180px] sm:w-[240px]">
                  <svg viewBox="-2 -2 44 34" className="absolute inset-0 h-full w-full overflow-visible">
                    <defs>
                      <linearGradient id="ia" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ecffb4" /><stop offset="1" stopColor="#97cf22" /></linearGradient>
                      <linearGradient id="ib" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#c9cdbd" /></linearGradient>
                    </defs>
                    <motion.g initial={{ x: -40, opacity: 0, rotate: -14 }} animate={{ x: 0, opacity: 1, rotate: 0 }} transition={{ duration: 0.9, ease, delay: 0.1 }} style={{ transformOrigin: "14px 15px" }}>
                      <path d="M4 1h22v8.5a5.5 5.5 0 0 0 0 11V29H4a3 3 0 0 1-3-3v-6a5 5 0 0 0 0-10V4a3 3 0 0 1 3-3z" fill="url(#ia)" />
                      <motion.path d="M17.6 10.3a6 6 0 1 0 0 9.4" stroke="#07090c" strokeWidth="3" fill="none" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.6, delay: 0.95, ease }} />
                    </motion.g>
                    <motion.g initial={{ x: 40, opacity: 0, rotate: 14 }} animate={{ x: 0, opacity: 1, rotate: 0 }} transition={{ duration: 0.9, ease, delay: 0.18 }} style={{ transformOrigin: "33px 15px" }}>
                      <path d="M28 1h8a3 3 0 0 1 3 3v6a5 5 0 0 0 0 10v6a3 3 0 0 1-3 3h-8v-8.5a5.5 5.5 0 0 1 0-11z" fill="url(#ib)" />
                    </motion.g>
                    <motion.circle cx="27" cy="15" r="9" fill="none" stroke="#c8f560" strokeWidth="0.6" initial={{ scale: 0.2, opacity: 0 }} animate={{ scale: [0.2, 2.6], opacity: [0, 0.9, 0] }} transition={{ duration: 0.9, delay: 0.85, ease: "easeOut" }} style={{ transformOrigin: "27px 15px" }} />
                  </svg>
                  <motion.div className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
                    <motion.div className="absolute inset-y-0 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/60 to-transparent mix-blend-overlay" initial={{ x: "-150%" }} animate={{ x: "400%" }} transition={{ duration: 0.9, delay: 1.3, ease }} />
                  </motion.div>
                </div>
                <div className="mt-8 h-9 font-[family-name:var(--font-inter)] text-[30px] font-extrabold tracking-[0.42em] text-ink sm:text-[36px]" style={{ paddingLeft: "0.42em" }}>{txt}</div>
                <div className="mt-3 flex gap-1.5 overflow-hidden text-[13px] text-dim">
                  {["Own", "the", "dividend."].map((w, i) => (
                    <motion.span key={w} initial={{ y: "110%" }} animate={{ y: 0 }} transition={{ duration: 0.6, ease, delay: 1.7 + i * 0.09 }} className="inline-block">{w}</motion.span>
                  ))}
                </div>
              </div>
            </div>
            <button onClick={() => setShow(false)} className="absolute right-5 top-[max(20px,env(safe-area-inset-top))] rounded-full px-3 py-1.5 text-[12px] font-semibold text-faint hover:text-ink">Skip</button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
