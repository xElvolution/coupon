"use client";
import { useEffect, useMemo, useState } from "react";
import { BottomSheet, fmtPx, fmtUsd } from "./parts";
import { CALC_DEFAULTS, liqCalc, marginFromQty, pnlCalc, targetCalc, type CalcSide } from "@/lib/perps/calc";

type Tab = "pnl" | "liq" | "target";
const TABS: readonly (readonly [Tab, string])[] = [["pnl", "PnL"], ["liq", "Liquidation price"], ["target", "Target price"]];
const num = (s: string) => { const n = Number(s.replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
const trim = (n: number, d = 6) => (Number.isFinite(n) && n > 0 ? String(Number(n.toPrecision(d))) : "");
const pct = (n: number, d = 2) => `${n >= 0 ? "+" : "-"}${Math.abs(n * 100).toFixed(d)}%`;

function Field({ label, value, onChange, suffix, id, hint }: { label: string; value: string; onChange: (v: string) => void; suffix?: string; id: string; hint?: string }) {
  return (
    <label htmlFor={id} className="block">
      <span className="ps-dim mb-1 flex justify-between text-[10.5px] leading-none"><span>{label}</span>{hint && <span>{hint}</span>}</span>
      <span className="ps-search flex h-10 items-center gap-2 rounded-xl px-3">
        <input id={id} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} className="ps-t num h-full min-w-0 flex-1 bg-transparent text-[14px] font-semibold outline-none" />
        {suffix && <span className="ps-dim text-[11.5px]">{suffix}</span>}
      </span>
    </label>
  );
}

function Row({ k, v, tone, strong }: { k: string; v: React.ReactNode; tone?: "up" | "dn"; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between py-[5px] text-[12px]">
      <span className="ps-dim">{k}</span>
      <span className={`num ${strong ? "text-[15px] font-bold" : "font-semibold"} ${tone === "up" ? "ap-up" : tone === "dn" ? "ap-dn" : "ps-t"}`}>{v}</span>
    </div>
  );
}

/** Bybit-style perps calculator: PnL, liquidation price and target price. Uses the program's own parameters (see src/lib/perps/calc.ts). */
export function PerpsCalculator({ open, onClose, pair, base, mark, maxLeverage, feeBps, maintBps, initialSide = "long" }: {
  open: boolean; onClose: () => void; pair: string; base: string; mark: number; maxLeverage: number; feeBps?: number; maintBps?: number; initialSide?: CalcSide;
}) {
  const fee = feeBps ?? CALC_DEFAULTS.feeBps, maint = maintBps ?? CALC_DEFAULTS.maintBps;
  const maxL = Math.max(1, Math.min(maxLeverage || CALC_DEFAULTS.maxLeverage, 50));
  const [tab, setTab] = useState<Tab>("pnl");
  const [side, setSide] = useState<CalcSide>(initialSide);
  const [lev, setLev] = useState(Math.min(10, maxL));
  const [entry, setEntry] = useState("");
  const [exit, setExit] = useState("");
  const [by, setBy] = useState<"margin" | "qty">("margin");
  const [margin, setMargin] = useState("100");
  const [qty, setQty] = useState("");
  const [extra, setExtra] = useState("");
  const [roi, setRoi] = useState("100");
  const [touched, setTouched] = useState(false);

  // prefill from the current pair each time the sheet opens
  useEffect(() => {
    if (!open) return;
    setTab("pnl"); setSide(initialSide); setTouched(false);
    const l = Math.min(10, maxL);
    setLev(l); setEntry(trim(mark)); setExit(trim(mark * (initialSide === "long" ? 1.05 : 0.95)));
    setMargin("100"); setQty(trim(mark > 0 ? (100 * l) / mark : 0, 4)); setExtra(""); setRoi("100");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pickSide = (s: CalcSide) => { setSide(s); if (!touched && mark > 0) setExit(trim(mark * (s === "long" ? 1.05 : 0.95))); };
  const E = num(entry), X = num(exit);
  const qtyN = by === "qty" ? num(qty) : 0;
  const M = by === "margin" ? num(margin) : marginFromQty(qtyN, E, lev);

  const r = useMemo(() => {
    if (!(E > 0)) return null;
    if (tab === "pnl") return X > 0 && M > 0 ? { kind: "pnl" as const, v: pnlCalc({ side, lev, entry: E, exit: X, margin: M, feeBps: fee, maintBps: maint }) } : null;
    if (tab === "liq") { const q = num(qty); return q > 0 ? { kind: "liq" as const, v: liqCalc({ side, lev, entry: E, qty: q, extraMargin: num(extra), feeBps: fee, maintBps: maint }) } : null; }
    return { kind: "target" as const, v: targetCalc({ side, lev, entry: E, roi: num(roi) / 100, feeBps: fee, maintBps: maint }) };
  }, [tab, side, lev, E, X, M, qty, extra, roi, fee, maint]);

  return (
    <BottomSheet always open={open} onClose={onClose}>
      <div className="ps -mx-1 pb-1">
        <div className="mb-2 flex items-center justify-between">
          <span className="ps-t text-[15px] font-bold">Calculator</span>
          <span className="ps-dim num text-[11.5px]">{pair} · mark {fmtPx(mark)}</span>
        </div>
        <div role="tablist" className="ps-rule mb-3 flex gap-4 border-b">
          {TABS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`relative h-9 text-[13px] font-semibold ${tab === k ? "ps-t" : "ps-dim"}`}>
              {l}{tab === k && <span className="ap-tab-bar absolute inset-x-0 -bottom-px h-[2px] rounded-full" />}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Side">
          {(["long", "short"] as const).map((s) => (
            <button key={s} aria-pressed={side === s} onClick={() => pickSide(s)} className={`h-9 rounded-lg text-[13px] font-semibold ${side === s ? (s === "long" ? "ps-pill-up" : "ps-pill-dn") : "ps-search ps-dim"}`}>{s === "long" ? "Long" : "Short"}</button>
          ))}
        </div>

        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-[10.5px] leading-none"><span className="ps-dim">Leverage</span><span className="ps-t num text-[13px] font-bold">{lev}x</span></div>
          <input type="range" min={1} max={maxL} step={1} value={lev} onChange={(e) => setLev(Number(e.target.value))} aria-label="Leverage" className="h-6 w-full accent-[#c8f560]" />
          <div className="ps-dim num flex justify-between text-[10px]"><span>1x</span><span>{Math.round(maxL / 2)}x</span><span>{maxL}x</span></div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <Field id="calc-entry" label="Entry price" value={entry} onChange={setEntry} suffix="USD" />
          {tab === "pnl" && <Field id="calc-exit" label="Exit price" value={exit} onChange={(v) => { setTouched(true); setExit(v); }} suffix="USD" />}
          {tab === "target" && <Field id="calc-roi" label="Target ROI" value={roi} onChange={setRoi} suffix="%" />}
          {tab === "liq" && <Field id="calc-qty2" label="Quantity" value={qty} onChange={setQty} suffix={base} />}
          {tab === "pnl" && (by === "margin"
            ? <Field id="calc-margin" label="Margin" value={margin} onChange={setMargin} suffix="USDC" />
            : <Field id="calc-qty" label="Quantity" value={qty} onChange={setQty} suffix={base} />)}
          {tab === "liq" && <Field id="calc-extra" label="Added margin (optional)" value={extra} onChange={setExtra} suffix="USDC" />}
        </div>
        {tab === "pnl" && (
          <button type="button" onClick={() => { if (by === "margin") { setQty(trim(E > 0 ? (num(margin) * lev) / E : 0, 4)); setBy("qty"); } else { setMargin(trim(M, 6)); setBy("margin"); } }}
            className="ps-dim mt-1.5 h-8 text-[11.5px] font-semibold underline decoration-dotted underline-offset-4">
            {by === "margin" ? "Enter quantity instead" : "Enter margin instead"}
          </button>
        )}

        <div className="ps-rule mt-2 border-t pt-2">
          {!r && <div className="ps-dim py-3 text-center text-[12px]">{E > 0 ? "Fill in the fields to see the result." : "Enter an entry price."}</div>}
          {r?.kind === "pnl" && (
            <>
              <Row k="Initial margin" v={fmtUsd(r.v.margin)} />
              <Row k="Position size" v={fmtUsd(r.v.size)} />
              <Row k="PnL" v={`${r.v.gross >= 0 ? "+" : ""}${fmtUsd(r.v.gross)}`} tone={r.v.gross >= 0 ? "up" : "dn"} />
              <Row k={`Fees (${fee} bps open + close)`} v={fmtUsd(-r.v.fees)} />
              <Row strong k="ROI after fees" v={pct(r.v.roi)} tone={r.v.roi >= 0 ? "up" : "dn"} />
            </>
          )}
          {r?.kind === "liq" && (
            <>
              <Row k="Position size" v={fmtUsd(r.v.size)} />
              <Row k="Initial margin" v={fmtUsd(r.v.margin)} />
              <Row k="Maintenance margin" v={`${(maint / 100).toFixed(2)}%`} />
              <Row strong k="Liquidation price" v={r.v.price == null ? "None" : fmtPx(r.v.price)} tone={r.v.price == null ? undefined : "dn"} />
              {r.v.distance != null && <Row k="Distance from entry" v={`${(r.v.distance * 100).toFixed(2)}%`} />}
            </>
          )}
          {r?.kind === "target" && (
            <>
              <Row k="Required move" v={pct(side === "long" ? r.v.move : -r.v.move)} />
              <Row strong k="Exit price" v={r.v.price == null ? "None" : fmtPx(r.v.price)} tone={r.v.price == null ? undefined : "up"} />
            </>
          )}
        </div>
        <p className="ps-dim mt-1 text-[10px] leading-snug">Isolated margin. Fees {fee} bps on open and again on close, maintenance margin {(maint / 100).toFixed(2)}%. Funding, dividends and the Pyth confidence spread are not included.</p>
      </div>
    </BottomSheet>
  );
}
