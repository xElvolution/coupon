"use client";
import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { NetGrid } from "./NetGrid";

/** The one charcoal hero per screen: tonal dark surface, animated net, white type. */
export function HeroCard({ children, className = "", pad = "p-5", net = "corner", netClass = "md:hidden", onClick }: { children: ReactNode; className?: string; pad?: string; netClass?: string; net?: "corner" | "bottom" | "none" | "subtle"; onClick?: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 260, damping: 30 }}
      onClick={onClick}
      className={`stoq-hero on-dark relative overflow-hidden rounded-[28px] text-white ${pad} ${className}`}
    >
      {net !== "none" && <NetGrid place={net} className={netClass} />}
      <div className="relative h-full">{children}</div>
    </motion.div>
  );
}
