"use client";
import Link from "next/link";
import { useState } from "react";
import { motion } from "framer-motion";
import Icon3D, { type Icon3DName } from "./Icon3D";

export type Act = { label: string; ico: Icon3DName; href?: string; soon?: boolean };

export function ActionOrb({ a, i = 0, onClick }: { a: Act; i?: number; onClick?: () => void }) {
  const [spin, setSpin] = useState(0);
  const body = (
    <motion.span
      initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 + i * 0.06, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      whileHover={{ y: -4 }} whileTap={{ scale: 0.92 }} onHoverStart={() => setSpin((s) => s + 1)}
      className="flex flex-col items-center gap-2"
    >
      <span className={`glass relative grid h-[56px] w-[56px] place-items-center rounded-[20px] sm:h-[72px] sm:w-[72px] sm:rounded-[22px] ${a.soon ? "opacity-55" : ""}`}>
        <span className="sm:hidden"><Icon3D name={a.ico} size={38} spin={spin} mode="still" /></span><span className="hidden sm:inline-flex"><Icon3D name={a.ico} size={46} spin={spin} mode="still" /></span>
        {a.soon && <span className="absolute -bottom-1.5 rounded-full bg-surface-3 px-1.5 py-px text-[8.5px] font-bold tracking-wide text-dim">SOON</span>}
      </span>
      <span className={`text-[12px] font-medium ${a.soon ? "text-faint" : "text-ink"}`}>{a.label}</span>
    </motion.span>
  );
  if (a.href && !a.soon) return <Link href={a.href} onClick={onClick}>{body}</Link>;
  return <button type="button" onClick={onClick}>{body}</button>;
}

