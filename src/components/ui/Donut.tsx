"use client";
import { motion } from "framer-motion";

/** Segmented ring that draws itself in, one arc per segment. */
export function Donut({ size, stroke, segments, total, track = "#2E2E2C", delay = 0 }: { size: number; stroke: number; segments: { value: number; color: string }[]; total: number; track?: string; delay?: number }) {
  const r = (size - stroke) / 2, c = size / 2, C = 2 * Math.PI * r;
  const gap = segments.length > 1 ? 0.012 : 0;
  const sum = Math.max(1e-9, total);
  let acc = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: "rotate(-90deg)", display: "block" }} aria-hidden>
      <circle cx={c} cy={c} r={r} fill="none" stroke={track} strokeWidth={stroke} />
      {segments.map((s, i) => {
        const frac = Math.max(0, s.value) / sum;
        const start = acc; acc += frac;
        const len = Math.max(0.001, frac - gap);
        return (
          <motion.circle key={i} cx={c} cy={c} r={r} fill="none" stroke={s.color} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={`${C} ${C}`}
            initial={{ strokeDashoffset: C }}
            animate={{ strokeDashoffset: C - len * C }}
            transition={{ duration: frac * 1.1 + 0.25, delay: delay + start * 1.1, ease: [0.33, 1, 0.68, 1] }}
            transform={`rotate(${start * 360} ${c} ${c})`}
          />
        );
      })}
    </svg>
  );
}

/** Ring colours on charcoal: lime first, then quiet tints. */
export const RING_COLORS = ["#C8F560", "#F4F3EE", "#8E8E87", "#5B5B56", "#3C3C39"];
