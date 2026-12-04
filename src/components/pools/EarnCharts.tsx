"use client";
import Link from "next/link";
import { SOURCES, type PoolDef } from "@/lib/pools/core";
import { usd } from "./kit";

const SRC_FILL: Record<number, string> = { 1: "fill-lime", 2: "fill-stock", 3: "fill-crypto", 4: "fill-faint" };
const SRC_DOT: Record<number, string> = { 1: "bg-lime", 2: "bg-stock", 3: "bg-crypto", 4: "bg-faint" };

function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function lastDays(n: number) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (n - 1 - i));
    return d;
  });
}

/** 30 calendar days of on-chain sweeps, stacked by revenue source. */
export function FarmSweepChart({ history }: { history: { ts: number; usdc: number; source: number }[] }) {
  const days = lastDays(30);
  const buckets = days.map((d) => ({ d, k: dayKey(d), by: {} as Record<number, number>, total: 0 }));
  const map = new Map(buckets.map((b) => [b.k, b]));
  const seen = new Set<number>();
  for (const h of history) {
    const t = new Date(h.ts * 1000);
    const b = map.get(dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate())));
    if (!b || !(h.usdc > 0)) continue;
    const src = h.source || 0;
    b.by[src] = (b.by[src] ?? 0) + h.usdc;
    b.total += h.usdc;
    seen.add(src);
  }
  const max = Math.max(0, ...buckets.map((b) => b.total));
  const legend = ([1, 2, 3, 4] as const).filter((s) => seen.has(s) || s <= 2);
  const W = 300, H = 160, padT = 14, padB = 4, padL = 2, padR = 2;
  const innerH = H - padT - padB;
  const slot = (W - padL - padR) / days.length;
  const barW = Math.max(2, slot * 0.68);
  const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return (
    <div>
      <div className="relative">
        {max > 0 && <div className="fig pointer-events-none absolute left-0 top-0 text-[10px] text-faint">{usd(max)}</div>}
        <svg viewBox={`0 0 ${W} ${H}`} className="h-[160px] w-full md:h-[200px]" preserveAspectRatio="none" role="img" aria-label="Revenue swept into this farm over the last 30 days, stacked by source">
          <line x1={padL} x2={W - padR} y1={H - padB} y2={H - padB} stroke="currentColor" className="text-line-2" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          {buckets.map((b, i) => {
            let y = H - padB;
            const x = padL + i * slot + (slot - barW) / 2;
            if (b.total <= 0 || max <= 0) {
              return <rect key={b.k} x={x} y={H - padB - 1} width={barW} height={1} className="fill-line-2" />;
            }
            const segs = Object.entries(b.by).sort(([a], [c]) => Number(a) - Number(c));
            return (
              <g key={b.k}>
                {segs.map(([s, v]) => {
                  const h = (v / max) * innerH;
                  y -= h;
                  const src = Number(s);
                  return <rect key={s} x={x} y={y} width={barW} height={Math.max(h, 0)} className={SRC_FILL[src] ?? "fill-faint"}><title>{`${SOURCES[src] ?? "Revenue"} · ${usd(v)} · ${fmt(b.d)}`}</title></rect>;
                })}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="mt-1 flex items-center justify-between text-[11px] text-faint">
        <span>{fmt(days[0])}</span>
        <span>{fmt(days[days.length - 1])}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-dim">
        {legend.map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-[2px] ${SRC_DOT[s]}`} aria-hidden />{SOURCES[s]}</span>
        ))}
      </div>
      {max <= 0 && <p className="mt-2 text-[12.5px] text-dim">No revenue has been swept into this farm in the last 30 days.</p>}
    </div>
  );
}

export function HowRewardsPaid() {
  const steps = [
    ["Sweep", "Protocol USDC from perps trading and liquidation fees is sent to the farm."],
    ["Stream", "Each sweep pays out per second over 7 days, split by share of the farm."],
    ["Claim", "Stakers claim USDC any time. No new tokens are printed."],
  ] as const;
  return (
    <section className="rounded-[14px] border border-line px-3 py-2.5">
      <h2 className="text-[14px] font-semibold text-ink">How rewards are paid</h2>
      <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
        {steps.map(([t, b], i) => (
          <div key={t} className="min-w-0">
            <div className="text-[13px] font-semibold text-ink"><span className="mr-1.5 text-faint">{i + 1}.</span>{t}</div>
            <p className="mt-0.5 text-[12px] leading-relaxed text-dim">{b}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Step-up of the current harvest cycle, or a flat 1.00 baseline when the vault is empty. */
export function SpChart({ pts, empty }: { pts: { ts: number; sp: number }[]; empty?: boolean }) {
  const W = 320, H = 200;
  const baseline = (y: number, label: string) => (
    <>
      <line x1="28" x2={W} y1={y} y2={y} stroke="currentColor" className="text-dim" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      <text x="0" y={y - 6} className="fill-dim" fontSize="10" fontFamily="var(--font-sans)">{label}</text>
    </>
  );
  const frame = (inner: React.ReactNode, caption: string) => (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 h-[180px] w-full md:h-[220px]" preserveAspectRatio="none" role="img" aria-label="Share price after each harvest, stepping up only">
        {inner}
      </svg>
      <p className="mt-1 text-[12px] leading-relaxed text-dim">{caption}</p>
    </div>
  );
  if (empty || pts.length < 2) {
    const caption = empty || !pts.some((p) => p.sp > 1)
      ? "No deposits yet. First depositor gets share price 1.00"
      : "One harvest so far. The chart fills in as harvests land.";
    return frame(baseline(H * 0.58, "1.00"), caption);
  }
  const xs = pts.map((p) => p.ts), ys = pts.map((p) => p.sp);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = (t: number) => (x1 === x0 ? 0 : ((t - x0) / (x1 - x0)) * W);
  const Y = (v: number) => (y1 === y0 ? H / 2 : H - 10 - ((v - y0) / (y1 - y0)) * (H - 24));
  const d = pts.map((p, i) => i === 0 ? `M${X(p.ts).toFixed(1)},${Y(p.sp).toFixed(1)}` : `L${X(p.ts).toFixed(1)},${Y(pts[i - 1].sp).toFixed(1)} L${X(p.ts).toFixed(1)},${Y(p.sp).toFixed(1)}`).join(" ");
  const area = `${d} L${X(pts[pts.length - 1].ts).toFixed(1)},${H} L${X(pts[0].ts).toFixed(1)},${H} Z`;
  return frame(
    <>
      <text x="0" y="12" className="fill-dim" fontSize="10" fontFamily="var(--font-sans)">{y1.toFixed(y1 - y0 < 0.01 ? 5 : 2)}</text>
      <text x="0" y={H - 4} className="fill-dim" fontSize="10" fontFamily="var(--font-sans)">{y0.toFixed(y1 - y0 < 0.01 ? 5 : 2)}</text>
      <path d={area} fill="currentColor" className="text-up/10" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" className="text-up" vectorEffect="non-scaling-stroke" />
    </>,
    `Share price starts at 1.00 and steps up only when a harvest compounds.`,
  );
}

export function VaultStrategy({ p, feeBps }: { p: PoolDef; feeBps: number | null | undefined }) {
  return (
    <section className="rounded-[14px] border border-line px-3 py-2.5">
      <h2 className="text-[14px] font-semibold text-ink">Strategy</h2>
      <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-x-6">
        <div>
          <div className="text-[13px] font-semibold text-ink">What it holds</div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-dim">{p.under}-P/USDC LP, staked in the <Link href={`/app/farms/${p.id}`} className="font-semibold text-lime">{p.under} share farm</Link>.</p>
        </div>
        <div>
          <div className="text-[13px] font-semibold text-ink">Harvest</div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-dim">The keeper harvests once a day when farm USDC is waiting: it claims the rewards, zaps them into LP and restakes. A harvest that would compound more than 2% worse than the quoted pool price reverts.</p>
        </div>
        <div>
          <div className="text-[13px] font-semibold text-ink">Performance fee</div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-dim">{feeBps === 0 ? "The performance fee is 0%." : feeBps == null ? "The on-chain fee is not available yet." : `${feeBps / 100}% of each harvest is taken as a performance fee.`}</p>
        </div>
        <div>
          <div className="text-[13px] font-semibold text-ink">Risks</div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-dim">The LP is exposed to impermanent loss if the pool price moves. Harvests can fail when the pool moves against the zap, so compounding is not guaranteed on a given day.</p>
        </div>
      </div>
    </section>
  );
}
