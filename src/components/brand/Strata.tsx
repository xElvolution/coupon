/**
 * Strata: order book depth drawn as terraced bands. Bids terrace down into the spread from the left,
 * asks terrace back up on the right. Purely a brand motif, it never carries market numbers.
 */
const STEPS = 9;
function side(level: number, left: boolean, w: number, h: number) {
  const half = w / 2 - 6;
  const sw = half / STEPS;
  const pts: string[] = [];
  for (let i = 0; i < STEPS; i++) {
    const k = left ? STEPS - i : i + 1;
    const y = h - (h * (0.16 + 0.084 * k) * (0.5 + level * 0.25));
    const x0 = left ? i * sw : w / 2 + 6 + i * sw;
    pts.push(`${x0.toFixed(1)},${y.toFixed(1)} ${(x0 + sw).toFixed(1)},${y.toFixed(1)}`);
  }
  const start = left ? `0,${h}` : `${(w / 2 + 6).toFixed(1)},${h}`;
  const end = left ? `${(w / 2 - 6).toFixed(1)},${h}` : `${w},${h}`;
  return { fill: `${start} ${pts.join(" ")} ${end}`, edge: pts.join(" ") };
}

export function StrataDepth({ className = "", height = 96, spread = true }: { className?: string; height?: number; spread?: boolean }) {
  const w = 360, h = 120;
  const levels = [2, 1, 0];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" width="100%" height={height} aria-hidden className={`strata ${className}`}>
      {levels.map((lv, idx) => (
        <g key={lv} className={`strata-band strata-band-${idx}`}>
          {[true, false].map((left) => {
            const s = side(lv, left, w, h);
            const tone = left ? ["#3a1f6e", "#5b2fa8", "#9945FF"][idx] : ["#2f1a57", "#4a2a86", "#b892f0"][idx];
            return (
              <g key={String(left)}>
                <polygon points={s.fill} fill={tone} fillOpacity={idx === 2 ? 0.92 : 0.85} />
                {idx === 0 && <polyline points={s.edge} fill="none" stroke="#C9A2FF" strokeOpacity="0.7" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />}
              </g>
            );
          })}
        </g>
      ))}
      {spread && <line x1={w / 2} y1="6" x2={w / 2} y2={h} stroke="#C9A2FF" strokeOpacity="0.45" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

/** Three stacked bands: the small Strata motif for empty states and badges. */
export function StrataMotif({ size = 84, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size * 0.62} viewBox="0 0 84 52" fill="none" aria-hidden className={`strata-motif ${className}`}>
      <rect className="strata-pill strata-pill-0" x="27" y="3" width="30" height="11" rx="5.5" fill="rgba(153,69,255,0.22)" stroke="#B57CFF" strokeWidth="1.8" />
      <rect className="strata-pill strata-pill-1" x="17" y="20" width="50" height="11" rx="5.5" stroke="#C9A2FF" strokeOpacity=".55" strokeWidth="1.6" />
      <rect className="strata-pill strata-pill-2" x="5" y="37" width="74" height="11" rx="5.5" stroke="#C9A2FF" strokeOpacity=".35" strokeWidth="1.6" />
    </svg>
  );
}
