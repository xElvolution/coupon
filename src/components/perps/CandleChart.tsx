"use client";
import { useRef, useState } from "react";
import { units } from "@/lib/format";

export interface PerpCandle {
  t: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  ma7: number;
  ma14: number;
  ma28: number;
}

/** candles plus simple moving averages of the close */
export function withMas(rows: { ts: number; open: number; high: number; low: number; close: number; volume: number }[], label: (ts: number) => string): PerpCandle[] {
  const closes: number[] = [];
  const ma = (n: number) => {
    const s = closes.slice(-n);
    return s.reduce((a, b) => a + b, 0) / s.length;
  };
  return rows.map((r) => {
    closes.push(r.close);
    return { t: label(r.ts), open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume, ma7: ma(7), ma14: ma(14), ma28: ma(28) };
  });
}

export function CandleChart({
  candles,
  symbol,
  source,
  showMa = true,
}: {
  candles: PerpCandle[];
  symbol: string;
  source: string;
  showMa?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const w = 760;
  const h = 300;
  const padL = 10;
  const padR = 54;
  const padT = 18;
  const padB = 56;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;

  const highs = candles.map((c) => Math.max(c.high, c.ma7, c.ma14, c.ma28));
  const lows = candles.map((c) => Math.min(c.low, c.ma7, c.ma14, c.ma28));
  const maxP = Math.max(...highs);
  const minP = Math.min(...lows);
  const rangeP = Math.max(0.01, maxP - minP);
  const maxVol = Math.max(...candles.map((c) => c.volume), 1);

  const yOf = (p: number) => padT + (1 - (p - minP) / rangeP) * chartH;
  const xStep = chartW / Math.max(1, candles.length);

  const highestIdx = candles.reduce((bi, c, i) => (c.high > candles[bi].high ? i : bi), 0);
  const lowestIdx = candles.reduce((bi, c, i) => (c.low < candles[bi].low ? i : bi), 0);

  const maPath = (key: "ma7" | "ma14" | "ma28") =>
    candles
      .map((c, i) => `${i === 0 ? "M" : "L"} ${(padL + i * xStep + xStep / 2).toFixed(1)} ${yOf(c[key]).toFixed(1)}`)
      .join(" ");

  const activeIdx = hoverIdx ?? candles.length - 1;
  const active = candles[activeIdx] ?? candles[candles.length - 1];
  const changeUsd = active ? active.close - active.open : 0;
  const changePct = active && active.open > 0 ? (changeUsd / active.open) * 100 : 0;
  const candleRange = active ? active.high - active.low : 0;
  const candleRangePct = active && active.low > 0 ? (candleRange / active.low) * 100 : 0;

  const handleScrub = (clientX: number) => {
    if (!svgRef.current || candles.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * w;
    const idx = Math.floor((relX - padL) / xStep);
    const clamped = Math.max(0, Math.min(candles.length - 1, idx));
    setHoverIdx(clamped);
  };

  return (
    <div className="relative select-none">
      {/* Compact OHLC + MA7 / MA14 / MA28 Readout Bar */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line/60 bg-bg/30 px-3 py-1.5 text-[10px] font-mono">
        {active && (
          <>
            <span className="text-dim">
              O <strong className="text-ink">{active.open.toFixed(2)}</strong>
            </span>
            <span className="text-dim">
              H <strong className="text-[#16C784]">{active.high.toFixed(2)}</strong>
            </span>
            <span className="text-dim">
              L <strong className="text-[#EA3943]">{active.low.toFixed(2)}</strong>
            </span>
            <span className="text-dim">
              C <strong className="text-ink">{active.close.toFixed(2)}</strong>
            </span>
          </>
        )}
        {showMa && (
          <>
            <span className="text-[#F5A623]">MA7:{active?.ma7.toFixed(2)}</span>
            <span className="text-[#38BDF8]">MA14:{active?.ma14.toFixed(2)}</span>
            <span className="text-[#C084FC]">MA28:{active?.ma28.toFixed(2)}</span>
          </>
        )}
        <span className="ml-auto text-faint hidden sm:inline">{symbol} · {source}</span>
      </div>

      <div className="relative">
        {/* Floating OHLCV Tooltip Card on Scrub/Tap */}
        {hoverIdx !== null && active && (
          <div className="pointer-events-none absolute left-2.5 top-2.5 z-20 w-44 rounded-lg border border-white/15 bg-[#11131A]/95 p-2 text-[10px] font-mono shadow-xl backdrop-blur-md">
            <div className="flex justify-between text-dim">
              <span>Time</span>
              <span className="text-ink">{active.t}</span>
            </div>
            <div className="mt-0.5 flex justify-between text-dim">
              <span>Open</span>
              <span className="text-ink">{active.open.toFixed(2)}</span>
            </div>
            <div className="mt-0.5 flex justify-between text-dim">
              <span>High</span>
              <span className="text-ink">{active.high.toFixed(2)}</span>
            </div>
            <div className="mt-0.5 flex justify-between text-dim">
              <span>Low</span>
              <span className="text-ink">{active.low.toFixed(2)}</span>
            </div>
            <div className="mt-0.5 flex justify-between text-dim">
              <span>Close</span>
              <span className="text-ink">{active.close.toFixed(2)}</span>
            </div>
            <div className="mt-0.5 flex justify-between text-dim">
              <span>Change</span>
              <span className={changeUsd >= 0 ? "text-[#16C784]" : "text-[#EA3943]"}>
                {changeUsd >= 0 ? "+" : ""}
                {changeUsd.toFixed(2)} ({changePct >= 0 ? "+" : ""}
                {changePct.toFixed(2)}%)
              </span>
            </div>
            <div className="mt-0.5 flex justify-between text-dim">
              <span>Range</span>
              <span className="text-ink">
                {candleRange.toFixed(2)} ({candleRangePct.toFixed(2)}%)
              </span>
            </div>
            <div className="mt-0.5 flex justify-between text-dim">
              <span>Volume</span>
              <span className="text-ink">{units(active.volume, 0)}</span>
            </div>
          </div>
        )}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${w} ${h}`}
          className="h-[225px] w-full touch-pan-y overflow-visible sm:h-[290px]"
          onPointerDown={(e) => handleScrub(e.clientX)}
          onPointerMove={(e) => {
            if (e.pointerType === "mouse" || e.buttons > 0) handleScrub(e.clientX);
          }}
          onTouchStart={(e) => {
            if (e.touches[0]) handleScrub(e.touches[0].clientX);
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) handleScrub(e.touches[0].clientX);
          }}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((g) => {
            const py = padT + g * chartH;
            const val = maxP - g * rangeP;
            return (
              <g key={g}>
                <line
                  x1={padL}
                  x2={w - padR}
                  y1={py}
                  y2={py}
                  stroke="rgba(255,255,255,0.05)"
                  strokeDasharray="2 3"
                />
                <text
                  x={w - padR + 5}
                  y={py + 3}
                  fill="#6E7687"
                  fontSize="9.5"
                  fontFamily="monospace"
                >
                  {val.toFixed(2)}
                </text>
              </g>
            );
          })}

          {/* Candlesticks + Volume Histogram */}
          {candles.map((c, i) => {
            const cx = padL + i * xStep + xStep / 2;
            const up = c.close >= c.open;
            const color = up ? "#16C784" : "#EA3943";
            const topY = yOf(Math.max(c.open, c.close));
            const botY = yOf(Math.min(c.open, c.close));
            const bodyH = Math.max(2, botY - topY);
            const bw = Math.max(3, Math.min(10, xStep * 0.62));

            const volH = (c.volume / maxVol) * 34;
            const volY = h - 16 - volH;

            return (
              <g key={i}>
                <line x1={cx} x2={cx} y1={yOf(c.high)} y2={yOf(c.low)} stroke={color} strokeWidth="1.2" />
                <rect x={cx - bw / 2} y={topY} width={bw} height={bodyH} fill={color} rx="1" />
                <rect
                  x={cx - bw / 2}
                  y={volY}
                  width={bw}
                  height={Math.max(1.5, volH)}
                  fill={color}
                  opacity="0.38"
                />
              </g>
            );
          })}

          {/* Smooth Moving Average Lines */}
          {showMa && (
            <>
              <path d={maPath("ma7")} fill="none" stroke="#F5A623" strokeWidth="1.4" />
              <path d={maPath("ma14")} fill="none" stroke="#38BDF8" strokeWidth="1.4" />
              <path d={maPath("ma28")} fill="none" stroke="#C084FC" strokeWidth="1.4" />
            </>
          )}

          {/* High / Low Callout Pins */}
          {candles[highestIdx] && (
            <text
              x={Math.min(w - padR - 36, Math.max(padL + 10, padL + highestIdx * xStep))}
              y={Math.max(11, yOf(candles[highestIdx].high) - 4)}
              fill="#ECE8DC"
              fontSize="9.5"
              fontFamily="monospace"
            >
              {candles[highestIdx].high.toFixed(2)}
            </text>
          )}
          {candles[lowestIdx] && (
            <text
              x={Math.min(w - padR - 36, Math.max(padL + 10, padL + lowestIdx * xStep))}
              y={Math.min(padT + chartH + 10, yOf(candles[lowestIdx].low) + 10)}
              fill="#8A8F98"
              fontSize="9.5"
              fontFamily="monospace"
            >
              {candles[lowestIdx].low.toFixed(2)}
            </text>
          )}

          {/* Active Crosshair */}
          {hoverIdx !== null && candles[hoverIdx] && (
            <>
              <line
                x1={padL + hoverIdx * xStep + xStep / 2}
                x2={padL + hoverIdx * xStep + xStep / 2}
                y1={padT}
                y2={h - 16}
                stroke="rgba(255,255,255,0.35)"
                strokeDasharray="3 3"
              />
              <line
                x1={padL}
                x2={w - padR}
                y1={yOf(candles[hoverIdx].close)}
                y2={yOf(candles[hoverIdx].close)}
                stroke="rgba(255,255,255,0.28)"
                strokeDasharray="3 3"
              />
            </>
          )}

          {/* X-Axis Timestamps */}
          {candles
            .map((c, i) => ({ c, i }))
            .filter(({ i }) => i % Math.max(1, Math.floor(candles.length / 5)) === 0 || i === candles.length - 1)
            .map(({ c, i }) => (
              <text
                key={i}
                x={padL + i * xStep + xStep / 2}
                y={h - 3}
                textAnchor="middle"
                fill="#6E7687"
                fontSize="9.5"
                fontFamily="monospace"
              >
                {c.t}
              </text>
            ))}
        </svg>
      </div>
    </div>
  );
}

