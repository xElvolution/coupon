"use client";
import { useEffect, useRef, useState } from "react";

export type Icon3DName = "ticket" | "coin" | "coins" | "split" | "chart" | "bolt" | "orb" | "calendar" | "wallet" | "gift" | "seed" | "shield" | "swap" | "deposit" | "drop" | "spark" | "share";
const FRAMES = 16;
const REST = 3;

/**
 * A tiny pre-rendered glass object. Sprites are 16 frame turntables made by scripts/icons/render.cjs.
 * hover: spins once on pointer enter (or when `spin` changes). auto: turns slowly forever.
 */
export default function Icon3D({ name, size = 40, mode = "hover", spin = 0, className = "", float = false, delay = 0 }: { name: Icon3DName; size?: number; mode?: "hover" | "auto" | "still"; spin?: number; className?: string; float?: boolean; delay?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [frame, setFrame] = useState(REST);
  const [seen, setSeen] = useState(false);
  const anim = useRef<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const play = () => {
    if (anim.current != null || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 900);
      const e = 1 - Math.pow(1 - p, 3);
      setFrame((REST + Math.round(e * FRAMES)) % FRAMES);
      if (p < 1) anim.current = requestAnimationFrame(step);
      else anim.current = null;
    };
    anim.current = requestAnimationFrame(step);
  };

  useEffect(() => { if (spin) play(); }, [spin]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (mode !== "auto" || !seen || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let f = REST;
    const id = setInterval(() => { f = (f + 1) % FRAMES; setFrame(f); }, 110);
    return () => clearInterval(id);
  }, [mode, seen]);

  useEffect(() => () => { if (anim.current != null) cancelAnimationFrame(anim.current); }, []);

  return (
    <span
      ref={ref}
      aria-hidden
      onPointerEnter={mode === "hover" ? play : undefined}
      className={`inline-block shrink-0 bg-no-repeat ${float ? "float-y" : ""} ${className}`}
      style={{
        width: size, height: size,
        backgroundImage: seen ? `url(/icons/${name}.webp)` : undefined,
        backgroundSize: `${size * FRAMES}px ${size}px`,
        backgroundPosition: `${-frame * size}px 0`,
        animationDelay: float ? `${delay}s` : undefined,
      }}
    />
  );
}
