export function bigUsd(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "-";
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(a >= 1e11 ? 0 : 1)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}
export function price(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "-";
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function signedPct(p: number | null | undefined, d = 1) {
  if (p == null || !Number.isFinite(p)) return "-";
  return `${p > 0 ? "+" : p < 0 ? "-" : ""}${Math.abs(p * 100).toFixed(d)}%`;
}
/** Colour only beyond 5% either way: cheaper than reference reads up, richer reads down. */
export function premiumTone(p: number | null | undefined) {
  if (p == null || Math.abs(p) <= 0.05) return "text-dim";
  return p < 0 ? "text-up" : "text-down";
}
export const feePct = (bps: number | null | undefined) => (bps == null ? "-" : `${(bps / 100).toFixed(bps % 100 ? 2 : 0)}%`);
export function fmtDay(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
