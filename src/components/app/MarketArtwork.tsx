"use client";
import { motion } from "framer-motion";
import { TOKEN_LOGOS } from "@/lib/token-logos";
import { NetGrid } from "@/components/ui/NetGrid";
import { useI18n } from "@/lib/i18n";

export interface ArtworkTheme {
  primary: string;
  secondary: string;
  glow: string;
  pattern: "grid-wave" | "rings" | "bars" | "orbit" | "prism" | "pulse";
  tagline: string;
}

export const STOCK_THEMES: Record<string, ArtworkTheme> = {
  SPYx: {
    primary: "#c8f560",
    secondary: "#1F5C45",
    glow: "rgba(200, 245, 96, 0.28)",
    pattern: "grid-wave",
    tagline: "S&P 500 Index · 500 US Large-Cap Equities",
  },
  NVDAx: {
    primary: "#76B900",
    secondary: "#193800",
    glow: "rgba(118, 185, 0, 0.32)",
    pattern: "prism",
    tagline: "NVIDIA Corp · AI & Accelerated Computing",
  },
  AAPLx: {
    primary: "#E2E8F0",
    secondary: "#334155",
    glow: "rgba(226, 232, 240, 0.25)",
    pattern: "rings",
    tagline: "Apple Inc · Consumer Silicon & Services",
  },
  MSFTx: {
    primary: "#38BDF8",
    secondary: "#1E3A8A",
    glow: "rgba(56, 189, 248, 0.28)",
    pattern: "bars",
    tagline: "Microsoft Corp · Cloud & Enterprise AI",
  },
  TSLAx: {
    primary: "#F43F5E",
    secondary: "#7F1D1D",
    glow: "rgba(244, 63, 94, 0.28)",
    pattern: "pulse",
    tagline: "Tesla Inc · Autonomy, Energy & Robotics",
  },
  METAx: {
    primary: "#60A5FA",
    secondary: "#1D4ED8",
    glow: "rgba(96, 165, 250, 0.28)",
    pattern: "orbit",
    tagline: "Meta Platforms · Social Graph & Llama AI",
  },
  GOOGLx: {
    primary: "#FBBF24",
    secondary: "#9A3412",
    glow: "rgba(251, 191, 36, 0.26)",
    pattern: "rings",
    tagline: "Alphabet Inc · Search, Cloud & DeepMind",
  },
  QQQx: {
    primary: "#2DD4BF",
    secondary: "#115E59",
    glow: "rgba(45, 212, 191, 0.28)",
    pattern: "grid-wave",
    tagline: "Nasdaq 100 · Global Tech Leaders",
  },
  AMZNx: {
    primary: "#F59E0B",
    secondary: "#78350F",
    glow: "rgba(245, 158, 11, 0.26)",
    pattern: "bars",
    tagline: "Amazon.com · AWS & Global Commerce",
  },
};

export function MarketArtwork({
  symbol,
  category,
  probability,
  change24h,
  endDate,
  points = [48, 52, 50, 56, 61, 59, 64, 68],
  height = "h-36",
  compact = false,
  badge = "Prediction",
}: {
  symbol: string;
  category?: string;
  probability?: number;
  change24h?: string;
  endDate?: string;
  points?: number[];
  height?: string;
  compact?: boolean;
  badge?: string;
}) {
  const { t } = useI18n();
  const theme = STOCK_THEMES[symbol] ?? STOCK_THEMES.SPYx;
  const logo = TOKEN_LOGOS[symbol];

  const min = Math.min(...points) - 4;
  const max = Math.max(...points) + 4;
  const span = Math.max(1, max - min);
  const line = points
    .map((p, i) => {
      const x = (i / Math.max(1, points.length - 1)) * 300;
      const y = 52 - ((p - min) / span) * 44;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const up = !change24h || !change24h.startsWith("-");

  return (
    <div className={`coupon-hero on-dark relative w-full select-none overflow-hidden text-white ${height}`}>
      <NetGrid size={260} />
      {/* probability path */}
      <svg className="pointer-events-none absolute inset-x-0 bottom-0 h-[46%] w-full" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id={`pa-${symbol}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#C8F560" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#C8F560" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${line} L300,60 L0,60 Z`} fill={`url(#pa-${symbol})`} />
        <motion.path d={line} fill="none" stroke="#C8F560" strokeWidth="1.8" strokeLinecap="round" vectorEffect="non-scaling-stroke"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }} />
      </svg>

      <div className="relative z-10 flex h-full flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-white">
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logo} alt={symbol} className="h-full w-full object-cover" />
              ) : (
                <span className="num text-[10px] font-bold text-[#161615]">{symbol}</span>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="num text-[14px] font-semibold text-white">{symbol}</span>
                {category && <span className="truncate rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/65">{category}</span>}
              </div>
              {!compact && <div className="mt-0.5 max-w-[200px] truncate text-[12px] text-white/50">{theme.tagline}</div>}
            </div>
          </div>
          {probability != null && (
            <div className="shrink-0 text-right">
              <div className="flex items-baseline justify-end gap-1">
                <span className="num text-[30px] font-semibold leading-none tracking-[-0.04em] text-lime">{probability}%</span>
              </div>
              <div className="mt-1 text-[11px] text-white/50">
                {t("chance")}{change24h && <span className={`num ms-1.5 ${up ? "text-lime" : "text-[#ff8e78]"}`}>{change24h}</span>}
              </div>
            </div>
          )}
        </div>

        {endDate && (
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-white/75 backdrop-blur-sm">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-lime" />
              {endDate}
            </span>
            <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-white/60 backdrop-blur-sm">{badge}</span>
          </div>
        )}
      </div>
    </div>
  );
}
