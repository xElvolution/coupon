"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { TOKEN_LOGOS } from "@/lib/token-logos";
import { CRYPTO_LOGO } from "@/lib/crypto-list";
import { short } from "@/lib/format";
import { perpsTx, PERPS } from "@/lib/perps/config";

export const GREEN = "#D4BBFF";
export const RED = "#FF5A6E";

export function Portal({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.body), []);
  return el ? createPortal(children, el) : null;
}

/** "hdr" and "row" follow the dense tokens (--d-logo, --d-logo-row); a number is a fixed pixel size. */
export type LogoSize = number | "hdr" | "row";
/** numeric sizes of 24px and up follow --d-logo-k (0.86 on dense phones), so every avatar steps down together */
const logoPx = (size: LogoSize) => (size === "hdr" ? "var(--d-logo)" : size === "row" ? "var(--d-logo-row)" : size >= 24 ? `calc(${size}px * var(--d-logo-k, 1))` : size);
const logoNum = (size: LogoSize) => (typeof size === "number" ? size : size === "hdr" ? 36 : 34);

function Monogram({ symbol, size }: { symbol: string; size: LogoSize }) {
  const letter = (symbol.replace(/x$/, "")[0] || "?").toUpperCase();
  return (
    <span aria-hidden data-fallback="logo" data-sym={symbol} className="grid shrink-0 place-items-center rounded-full border border-lime/25 bg-lime/15 font-bold text-lime" style={{ width: logoPx(size), height: logoPx(size), fontSize: Math.max(10, logoNum(size) * 0.42) }}>{letter}</span>
  );
}

export function Logo({ symbol, size = 28 }: { symbol: string; size?: LogoSize }) {
  const src = TOKEN_LOGOS[symbol] ?? TOKEN_LOGOS[symbol.endsWith("x") ? symbol : `${symbol}x`] ?? CRYPTO_LOGO(symbol);
  const [ok, setOk] = useState(!!src);
  useEffect(() => { setOk(!!src); }, [src, symbol]);
  if (!src || !ok) return <Monogram symbol={symbol} size={size} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={logoNum(size)} height={logoNum(size)} loading="eager" decoding="async" onError={() => setOk(false)} className="shrink-0 rounded-full border border-line-2 object-cover bg-surface-2" style={{ width: logoPx(size), height: logoPx(size) }} />
  );
}

export const fmtPx = (n: number | null | undefined) =>
  n == null || !isFinite(n) || n <= 0 ? "-" : n >= 1000 ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n < 10 ? 4 : 2 });
export const fmtUsd = (n: number | null | undefined, d = 2) =>
  n == null || !isFinite(n) ? "$0.00" : `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
/** USD compact: 1000K and anything >= 1M become $1.00M (and $1.00B / $1.00T past those). */
export const fmtCompact = (n: number | null | undefined) => {
  if (n == null || !isFinite(n)) return "$0";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  // 999,950+ rounds to 1000.0K, so use millions from there
  if (abs >= 999_950) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
};
export const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "-"}${Math.abs(n).toFixed(d)}`;
export const timeAgo = (ts: number) => {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};

export interface Receipt { title: string; symbol: string; lines: [string, string][]; sig: string; tone: "long" | "short" | "neutral" }
export type TxView = { state: "idle" } | { state: "pending"; label: string } | { state: "err"; label: string; error: string } | { state: "ok"; receipt: Receipt };

export function TxSheet({ tx, onClose }: { tx: TxView; onClose: () => void }) {
  const open = tx.state !== "idle";
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[90] flex items-end justify-center bg-bg/70 p-3 backdrop-blur-[12px] sm:items-center" onClick={tx.state === "pending" ? undefined : onClose}>
            <motion.div initial={{ y: 40, opacity: 0, scale: 0.98 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 20, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 32 }} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm overflow-hidden rounded-2xl border border-line-2 bg-surface">
              {tx.state === "pending" && (
                <div className="p-6">
                  <div className="micro text-lime">Signing and confirming</div>
                  <div className="mt-3 text-xl font-semibold text-ink">{tx.label}</div>
                  <div className="mt-5 flex items-center gap-2 text-sm text-dim"><span className="live-dot h-2 w-2 rounded-full bg-lime" /> Confirming…</div>
                </div>
              )}
              {tx.state === "err" && (
                <div className="p-6">
                  <div className="micro text-down">Not executed</div>
                  <div className="mt-3 text-xl font-semibold text-ink">{tx.label}</div>
                  <p className="mt-3 text-sm leading-relaxed text-dim">{tx.error}</p>
                  <button onClick={onClose} className="btn btn-line mt-5 h-11 w-full">Close</button>
                </div>
              )}
              {tx.state === "ok" && (
                <div>
                  <div className={`h-1 w-full ${tx.receipt.tone === "long" ? "bg-up" : tx.receipt.tone === "short" ? "bg-down" : "bg-lime"}`} />
                  <div className="p-6">
                    <div className="flex items-center justify-between">
                      <span className="micro text-lime">Confirmed</span>
                      <motion.span initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 420, damping: 14 }} className="flex h-8 w-8 items-center justify-center rounded-full bg-lime text-white">✓</motion.span>
                    </div>
                    <div className="mt-3 flex items-center gap-2.5 text-xl font-semibold text-ink"><Logo symbol={tx.receipt.symbol} size={26} />{tx.receipt.title}</div>
                    <div className="mt-4 divide-y divide-line text-sm">
                      {tx.receipt.lines.map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between py-2"><span className="text-dim">{k}</span><span className="num text-ink">{v}</span></div>
                      ))}
                    </div>
                    <a href={perpsTx(tx.receipt.sig)} target="_blank" rel="noreferrer" className="num mt-4 flex items-center justify-between rounded-lg border border-line-2 px-3 py-2.5 text-xs text-lime hover:border-lime/50">
                      <span>{short(tx.receipt.sig, 8, 8)}</span><span>Explorer ↗</span>
                    </a>
                    <button onClick={onClose} className="btn btn-lime mt-4 h-11 w-full">Done</button>
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

export function BottomSheet({ open, onClose, children, title, always = false }: { open: boolean; onClose: () => void; children: React.ReactNode; title?: string; always?: boolean }) {
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className={`fixed inset-0 z-[90] bg-bg/60 backdrop-blur-[6px] ${always ? "lg:flex lg:items-center lg:justify-center" : "lg:hidden"}`} onClick={onClose}>
            <motion.div
              initial={{ y: "100%", opacity: 0.6 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "100%", opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 36 }}
              drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.4 }} onDragEnd={(_, i) => i.offset.y > 120 && onClose()}
              onClick={(e) => e.stopPropagation()}
              className={`no-scrollbar absolute inset-x-0 bottom-0 mx-auto max-h-[88svh] max-w-[520px] overflow-y-auto rounded-t-3xl border-t border-line-2 bg-surface px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-2 ${always ? "lg:static lg:mx-0 lg:w-[480px] lg:max-w-[92vw] lg:rounded-3xl lg:border lg:border-line-2 lg:px-5 lg:pb-5 lg:shadow-2xl" : ""}`}
            >
              <div className={`mx-auto mb-3 h-1.5 w-10 rounded-full bg-line-2 ${always ? "lg:hidden" : ""}`} />
              {title && <div className="mb-3 text-sm font-semibold text-ink">{title}</div>}
              {children}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  );
}
