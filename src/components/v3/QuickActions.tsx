"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import FlatIcon, { type FlatName } from "./FlatIcon";
import { useI18n } from "@/lib/i18n";

const SPRING = { type: "spring" as const, stiffness: 520, damping: 22 };
const ITEMS: { href: string; title: string; icon: FlatName }[] = [
  { href: "/app/autopilot", title: "Autopilot", icon: "earn" },
  { href: "/app/split", title: "Split", icon: "split" },
  { href: "/app/predictions", title: "Predict", icon: "predict" },
  { href: "/app/borrow", title: "Borrow", icon: "lock" },
  { href: "/app/trade/orders", title: "Orders", icon: "list" },
  { href: "/app/alerts", title: "Alerts", icon: "bell" },
  { href: "/app/products", title: "More", icon: "more" },
];

/** Bybit-style quick actions under the home ticket. */
export function QuickActions() {
  const { t } = useI18n();
  return (
    <motion.div
      className="mx-auto grid max-w-[420px] grid-cols-4 gap-x-3 gap-y-3 px-1"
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
              className="qa-chip relative grid h-14 w-14 place-items-center rounded-[20px] border border-line bg-surface text-lime"
            >
              <FlatIcon name={it.icon} size={22} />
            </motion.span>
            <span className="mt-2 max-w-full truncate text-center text-[12px] font-medium leading-tight text-ink">
              {t(it.title)}
            </span>
          </Link>
        </motion.div>
      ))}
    </motion.div>
  );
}
