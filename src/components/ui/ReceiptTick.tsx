"use client";
import { motion } from "framer-motion";

/** Ring and tick that draw in on a confirmed transaction. */
export function ReceiptTick({ size = 76 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 76 76" aria-hidden>
      <circle cx="38" cy="38" r="34" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="4" />
      <motion.circle cx="38" cy="38" r="34" fill="none" stroke="#C8F560" strokeWidth="4" strokeLinecap="round" transform="rotate(-90 38 38)"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, ease: [0.33, 1, 0.68, 1] }} />
      <motion.path d="M25 39.5 34 48 52 29" fill="none" stroke="#C8F560" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4, delay: 0.55, ease: "easeOut" }} />
    </svg>
  );
}
