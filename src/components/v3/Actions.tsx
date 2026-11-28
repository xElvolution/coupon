"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import FlatIcon, { type FlatName } from "./FlatIcon";

export type Act = { label: string; ico: FlatName; href?: string; soon?: boolean };

/** a flat icon in a soft round tile with its label below */
export function ActionOrb({ a, i = 0, onClick }: { a: Act; i?: number; onClick?: () => void }) {
  const body = (
    <motion.span initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 + i * 0.04, duration: 0.35 }} whileTap={{ scale: 0.94 }} className="flex w-[60px] flex-col items-center gap-1.5">
      <span className={`relative grid h-12 w-12 place-items-center rounded-full border border-white/[0.07] bg-white/[0.04] text-lime transition-colors hover:border-lime/40 ${a.soon ? "opacity-50" : ""}`}>
        <FlatIcon name={a.ico} size={22} />
        {a.soon && <span className="absolute -bottom-1.5 rounded-full bg-surface-3 px-1.5 py-px text-[8.5px] font-bold tracking-wide text-dim">SOON</span>}
      </span>
      <span className={`text-[12px] font-medium ${a.soon ? "text-faint" : "text-ink"}`}>{a.label}</span>
    </motion.span>
  );
  if (a.href && !a.soon) return <Link href={a.href} onClick={onClick}>{body}</Link>;
  return <button type="button" onClick={onClick}>{body}</button>;
}
