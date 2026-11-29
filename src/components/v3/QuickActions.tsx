"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import FlatIcon, { type FlatName } from "./FlatIcon";
import { useI18n } from "@/lib/i18n";

const SPRING = { type: "spring" as const, stiffness: 520, damping: 22 };
const ITEMS: { href: string; title: string; icon: FlatName; badge?: "HOT" | "New" }[] = [
  { href: "/app/autopilot", title: "Autopilot", icon: "earn" },
  { href: "/app/floor", title: "Floor", icon: "lock", badge: "HOT" },
  { href: "/app/leverage", title: "Leverage", icon: "perps", badge: "New" },
  { href: "/app/preipo", title: "Pre-IPO", icon: "gift" },
  { href: "/app/div-predict", title: "Predict", icon: "predict" },
  { href: "/app/copy", title: "Copy", icon: "copy" },
  { href: "/app/strips", title: "Strips", icon: "split" },
  { href: "/app/products", title: "More", icon: "more" },
];

/** Bybit-style quick actions under the home ticket. */
export function QuickActions() {
  const { t } = useI18n();
  return (
    <motion.div
      className="mx-auto grid max-w-[420px] grid-cols-4 gap-x-2 gap-y-4 px-1"
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05, delayChildren: 0.08 } } }}
    >
      {ITEMS.map((it) => (
        <motion.div
          key={it.href}
          variants={{
            hidden: { opacity: 0, y: 12 },
            show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 400, damping: 26 } },
          }}
          className="flex justify-center"
        >
          <Link href={it.href} className="flex w-full flex-col items-center">
            <motion.span
              whileTap={{ scale: 0.95 }}
              transition={SPRING}
              className="relative grid h-14 w-14 place-items-center rounded-full border border-line bg-surface text-lime shadow-[0_10px_24px_-16px_rgba(200,245,96,0.9)]"
            >
              <FlatIcon name={it.icon} size={22} />
              {it.badge && (
                <span className="absolute -end-1 -top-1 rounded-full bg-lime px-1.5 py-px text-[8px] font-bold leading-tight text-bg">
                  {t(it.badge)}
                </span>
              )}
            </motion.span>
            <span className="mt-1.5 max-w-full truncate text-center text-[11px] font-medium leading-tight text-ink">
              {t(it.title)}
            </span>
          </Link>
        </motion.div>
      ))}
    </motion.div>
  );
}
