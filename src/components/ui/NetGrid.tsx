"use client";
import { useMemo } from "react";
import { motion, useTime, useTransform } from "framer-motion";
import { useReducedMotion } from "@/lib/reduced-motion";

function gcd(a: number, b: number): number { return b ? gcd(b, a % b) : a; }
function rosette(c: number, R: number, r: number, d: number, steps = 700) {
  let p = "";
  const k = (R - r) / r;
  const turns = r / gcd(Math.round(R), Math.round(r));
  const total = Math.PI * 2 * turns;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * total;
    const x = c + (R - r) * Math.cos(t) + d * Math.cos(k * t);
    const y = c + (R - r) * Math.sin(t) - d * Math.sin(k * t);
    p += `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return p;
}

/** Stoq's mesh: hairline hypotrochoid curves around a dark core. Two counter-rotating layers and a slow breath. */
export function Mesh({ size = 320, opacity = 0.16, color = "#9945FF", core = 0.42, className = "", style }: { size?: number; opacity?: number; color?: string; core?: number; className?: string; style?: React.CSSProperties }) {
  const outer = useMemo(() => [0, 1, 2].map((i) => { const R = 190 - i * 34; return rosette(200, R, Math.round(R / (6 + i * 2)), R * (0.24 + i * 0.03)); }), []);
  const inner = useMemo(() => [0, 1].map((i) => { const R = 150 - i * 30; return rosette(200, R, Math.round(R / (5 + i * 3)), R * (0.3 + i * 0.04)); }), []);
  const reduce = useReducedMotion();
  const t = useTime();
  const rotA = useTransform(t, (v) => (reduce ? 0 : (v / 1000) * 5));
  const rotB = useTransform(t, (v) => (reduce ? 0 : -(v / 1000) * 3.2));
  const breathe = useTransform(t, (v) => (reduce ? 1 : 1 + Math.sin(v / 1400) * 0.025));
  return (
    <div aria-hidden className={`pointer-events-none absolute ${className}`} style={{ width: size, height: size, ...style }}>
      <motion.svg viewBox="0 0 400 400" width={size} height={size} className="absolute inset-0" style={{ rotate: rotA, scale: breathe, opacity }}>
        {outer.map((d, i) => <path key={i} d={d} fill="none" stroke={color} strokeWidth={0.55} />)}
      </motion.svg>
      <motion.svg viewBox="0 0 400 400" width={size} height={size} className="absolute inset-0" style={{ rotate: rotB, opacity: opacity * 0.7 }}>
        {inner.map((d, i) => <path key={i} d={d} fill="none" stroke={color} strokeWidth={0.45} />)}
      </motion.svg>
      {core > 0 && <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ width: size * core, height: size * core, background: "radial-gradient(circle at 50% 50%, var(--mesh-core, var(--color-surface)) 55%, transparent 72%)" }} />}
    </div>
  );
}

/** Fine dot texture that fades out across a charcoal card. */
export function DotGrid({ opacity = 0.05 }: { opacity?: number }) {
  return <div aria-hidden className="pointer-events-none absolute inset-0" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,1) .7px, transparent .8px)", backgroundSize: "9px 9px", opacity, maskImage: "linear-gradient(200deg, #000 10%, transparent 70%)", WebkitMaskImage: "linear-gradient(200deg, #000 10%, transparent 70%)" }} />;
}

/** The animated net that sits in the corner of every charcoal hero. */
export function NetGrid({ className = "", size = 320, place = "corner", strength }: { className?: string; size?: number; place?: "corner" | "bottom" | "subtle"; strength?: number }) {
  const subtle = place === "subtle";
  const s = subtle ? Math.min(size, 240) : size;
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <DotGrid opacity={subtle ? 0.03 : 0.05} />
      <Mesh size={s} opacity={strength ?? (subtle ? 0.08 : 0.17)} core={subtle ? 0 : 0.42} style={place === "bottom" ? { right: -s * 0.45, bottom: -s * 0.5 } : { right: -s * (subtle ? 0.55 : 0.42), top: -s * (subtle ? 0.55 : 0.4) }} />
    </div>
  );
}

/** The mesh as an inline mark: same moving curves, sized for empty states and feature cards. */
export function MeshMark({ size = 96, opacity = 0.5, color = "#9945FF", className = "" }: { size?: number; opacity?: number; color?: string; className?: string }) {
  return (
    <span aria-hidden className={`relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }}>
      <Mesh size={size} opacity={opacity} color={color} core={0} className="left-0 top-0" />
    </span>
  );
}
