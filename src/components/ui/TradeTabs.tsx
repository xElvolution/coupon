"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";

const TABS = [
  ["/app/trade", "Convert"],
  ["/app/split", "Split"],
  ["/app/perps", "Perps"],
] as const;

/** the Trade tab's own switcher, centered */
export default function TradeTabs({ right }: { right?: React.ReactNode }) {
  const path = usePathname();
  return (
    <div className="relative mb-6 flex justify-center md:mb-8">
      <div className="glass inline-flex gap-1 rounded-full p-1.5">
        {TABS.map(([h, l]) => {
          const on = path === h || path.startsWith(`${h}/`);
          return (
            <Link key={h} href={h} className={`relative rounded-full px-5 py-2 text-[14px] font-semibold transition-colors ${on ? "text-bg" : "text-dim hover:text-ink"}`}>
              {on && <motion.span layoutId="trade-tab" className="absolute inset-0 rounded-full bg-lime shadow-[0_8px_24px_-8px_rgba(200,245,96,0.7)]" transition={{ type: "spring", stiffness: 480, damping: 38 }} />}
              <span className="relative">{l}</span>
            </Link>
          );
        })}
      </div>
      {right && <div className="absolute right-0 top-1/2 hidden -translate-y-1/2 lg:block">{right}</div>}
    </div>
  );
}
