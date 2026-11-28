"use client";
import Link from "next/link";
import { motion } from "framer-motion";

/** COUPON mark: a lime ticket torn along its perforation, with a C cut into the main half */
export function Mark({ size = 30, split = 0 }: { size?: number; split?: number }) {
  return (
    <svg width={size} height={size * 0.75} viewBox="0 0 40 30" aria-hidden className="overflow-visible">
      <defs>
        <linearGradient id="cpn-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#DCD3FF" /><stop offset="1" stopColor="#8B74F0" /></linearGradient>
        <linearGradient id="cpn-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fbfaf2" /><stop offset="1" stopColor="#cfd3c4" /></linearGradient>
      </defs>
      <g style={{ transform: `translateX(${-split}px)`, transition: "transform .5s cubic-bezier(.16,1,.3,1)" }}>
        <path d="M4 1h22v8.5a5.5 5.5 0 0 0 0 11V29H4a3 3 0 0 1-3-3v-6a5 5 0 0 0 0-10V4a3 3 0 0 1 3-3z" fill="url(#cpn-a)" />
        <path d="M17.6 10.3a6 6 0 1 0 0 9.4" stroke="#0b0e12" strokeWidth="3" fill="none" strokeLinecap="round" />
      </g>
      <g style={{ transform: `translateX(${split}px)`, transition: "transform .5s cubic-bezier(.16,1,.3,1)" }}>
        <path d="M28 1h8a3 3 0 0 1 3 3v6a5 5 0 0 0 0 10v6a3 3 0 0 1-3 3h-8v-8.5a5.5 5.5 0 0 1 0-11z" fill="url(#cpn-b)" />
      </g>
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`font-[family-name:var(--font-inter)] text-[17px] font-extrabold tracking-[0.22em] text-ink ${className}`}>COUPON</span>;
}

export function Brand({ href = "/app", compact = false }: { href?: string; compact?: boolean }) {
  return (
    <Link href={href} aria-label="COUPON home" className="group flex h-11 items-center gap-2.5">
      <motion.span whileHover={{ rotate: -8, scale: 1.06 }} transition={{ type: "spring", stiffness: 400, damping: 18 }} className="grid place-items-center">
        <Mark size={30} />
      </motion.span>
      {!compact && <Wordmark className="md:hidden lg:inline" />}
    </Link>
  );
}
