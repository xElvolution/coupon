"use client";
import { useEffect, useRef } from "react";

/** A quiet field of lime and mint dust that drifts up and leans toward the pointer. */
export default function Particles({ density = 1, className = "" }: { density?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, raf = 0, run = true;
    const px = { x: 0, y: 0, tx: 0, ty: 0 };
    type P = { x: number; y: number; z: number; r: number; c: string; vy: number; tw: number };
    let ps: P[] = [];
    const cols = ["169,150,255", "122,184,255", "243,241,230"];
    const size = () => {
      dpr = Math.min(2, devicePixelRatio || 1);
      w = c.clientWidth; h = c.clientHeight;
      c.width = w * dpr; c.height = h * dpr;
      const n = Math.round(Math.min(140, (w * h) / 11000) * density);
      ps = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, z: 0.25 + Math.random() * 0.75, r: 0.5 + Math.random() * 1.5, c: cols[Math.random() < 0.55 ? 0 : Math.random() < 0.6 ? 1 : 2], vy: 0.08 + Math.random() * 0.22, tw: Math.random() * 6.28 }));
    };
    const draw = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      px.x += (px.tx - px.x) * 0.04; px.y += (px.ty - px.y) * 0.04;
      for (const p of ps) {
        if (!reduce) { p.y -= p.vy * p.z; if (p.y < -8) { p.y = h + 8; p.x = Math.random() * w; } }
        const x = p.x + px.x * 18 * p.z, y = p.y + px.y * 12 * p.z;
        const a = (0.25 + 0.55 * p.z) * (0.6 + 0.4 * Math.sin(t / 900 + p.tw));
        ctx.beginPath(); ctx.fillStyle = `rgba(${p.c},${a})`; ctx.arc(x, y, p.r * p.z, 0, 6.283); ctx.fill();
        if (p.r > 1.6) { ctx.beginPath(); ctx.fillStyle = `rgba(${p.c},${a * 0.12})`; ctx.arc(x, y, p.r * 4 * p.z, 0, 6.283); ctx.fill(); }
      }
      if (run && !reduce) raf = requestAnimationFrame(draw);
    };
    const mv = (e: PointerEvent) => { px.tx = e.clientX / innerWidth - 0.5; px.ty = e.clientY / innerHeight - 0.5; };
    const vis = () => { run = !document.hidden; cancelAnimationFrame(raf); if (run) raf = requestAnimationFrame(draw); };
    size(); raf = requestAnimationFrame(draw);
    addEventListener("resize", size); addEventListener("pointermove", mv); document.addEventListener("visibilitychange", vis);
    return () => { run = false; cancelAnimationFrame(raf); removeEventListener("resize", size); removeEventListener("pointermove", mv); document.removeEventListener("visibilitychange", vis); };
  }, [density]);
  return <canvas ref={ref} aria-hidden className={`pointer-events-none ${className}`} />;
}
