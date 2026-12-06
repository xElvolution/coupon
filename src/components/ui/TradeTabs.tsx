"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { useI18n } from "@/lib/i18n";

const TABS = [
  ["/app/trade", "Convert"],
  ["/app/split", "Split"],
  ["/app/trade/orders", "Orders"],
] as const;

/** the Trade tab's own switcher: simple convert, split, then pro perps */
export default function TradeTabs({ right }: { right?: React.ReactNode }) {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <div className="mb-4 flex flex-col items-center gap-1.5">
      <div className="flex w-full max-w-[420px] justify-center gap-1 rounded-full bg-surface-3 p-1">
        {TABS.map(([h, l]) => {
          const on = path === h || (path.startsWith(`${h}/`) && !TABS.some(([o]) => o !== h && o.startsWith(`${h}/`) && (path === o || path.startsWith(`${o}/`))));
          return (
            <Link key={h} href={h} className={`relative flex h-10 flex-1 items-center justify-center rounded-full text-[15px] font-semibold transition-colors ${on ? "text-bg" : "text-dim hover:text-ink"}`}>
              {on && <motion.span layoutId="trade-tab" className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
              <span className="relative">{t(l)}</span>
            </Link>
          );
        })}
      </div>
      {right && <div className="flex justify-center">{right}</div>}
    </div>
  );
}
