/** One format for every price change in the app: ▲ for a gain, ▼ for a loss, plain for flat. */
export const signedPct = (n: number | null | undefined, d = 2): string => {
  if (n == null || !isFinite(n)) return "";
  const v = Math.abs(n * 100);
  if (Number(v.toFixed(d)) === 0) return `${(0).toFixed(d)}%`;
  return `${n > 0 ? "\u25B2" : "\u25BC"}\u2009${v.toFixed(d)}%`;
};
/** Tone class for a change: green up, red down, muted grey when flat or unknown. */
export const chgTone = (n: number | null | undefined, d = 2): string => {
  if (n == null || !isFinite(n) || Number((Math.abs(n) * 100).toFixed(d)) === 0) return "text-dim";
  return n > 0 ? "text-up" : "text-down";
};
