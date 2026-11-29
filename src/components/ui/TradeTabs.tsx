"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { useI18n } from "@/lib/i18n";

const TABS = [
  ["/app/trade", "Convert"],
  ["/app/split", "Split"],
  ["/app/perps", "Perps"],
] as const;

/** the Trade tab's own switcher: simple convert, split, then pro perps */
export default function TradeTabs({ right }: { right?: React.ReactNode }) {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <div className="mb-4 flex flex-col items-center gap-1.5">
      <div className="flex justify-center gap-6">
        {TABS.map(([h, l]) => {
          const on = path === h || path.startsWith(`${h}/`);
          return (
            <Link key={h} href={h} className={`relative pb-1.5 text-[17px] font-semibold tracking-tight ${on ? "text-ink" : "text-faint hover:text-dim"}`}>
              {t(l)}
              {on && <motion.span layoutId="trade-tab" className="absolute inset-x-0 -bottom-0 h-[2.5px] rounded-full bg-lime" />}
            </Link>
          );
        })}
      </div>
      {right && <div className="flex justify-center">{right}</div>}
    </div>
  );
}
