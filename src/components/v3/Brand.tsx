"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import { StoqGlyph, StoqWordmark } from "@/components/brand/Stoq";

/** Stoq mark. `split` nudges the stepped tail outward, kept for callers that animate it on hover. */
export function Mark({ size = 30, split = 0 }: { size?: number; split?: number }) {
  return (
    <span className="inline-grid place-items-center" style={{ transform: `translateX(${split * 0.3}px)`, transition: "transform .5s cubic-bezier(.16,1,.3,1)" }}>
      <StoqGlyph size={size} className="tick" />
    </span>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return <StoqWordmark height={30} className={`tick-word text-ink ${className}`} />;
}

export function Brand({ href = "/app", compact = false }: { href?: string; compact?: boolean }) {
  return (
    <Link href={href} aria-label="Stoq Finance home" className="group flex h-11 items-center gap-2.5">
      <motion.span whileHover={{ y: -2, scale: 1.06 }} transition={{ type: "spring", stiffness: 400, damping: 18 }} className="grid place-items-center">
        <Mark size={30} />
      </motion.span>
      {!compact && <Wordmark className="md:hidden lg:inline" />}
    </Link>
  );
}
