"use client";
import { useEffect, useState } from "react";
import { withMas, type PerpCandle } from "./CandleChart";

export const TFS = ["15m", "1h", "4h", "1D"] as const;
export type Tf = (typeof TFS)[number];

/** real spot candles for a stock or crypto, refreshed every minute */
export function useCandles(symbol: string, tf: Tf, nonce = 0) {
  const [rows, setRows] = useState<PerpCandle[] | null>(null);
  const [source, setSource] = useState("");
  useEffect(() => {
    let dead = false;
    setRows(null);
    const load = () =>
      fetch(`/api/perps/candles?symbol=${symbol}&tf=${tf}`).then((r) => r.json()).then((j) => {
        if (dead) return;
        if (!Array.isArray(j.candles)) { setRows([]); return; }
        const label = (ts: number) => {
          const d = new Date(ts * 1000);
          return tf === "1D" ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
        };
        setRows(withMas(j.candles, label));
        setSource(`${symbol.endsWith("x") ? "xStock" : symbol} spot · ${j.source}`);
      }).catch(() => { if (!dead) setRows([]); });
    load();
    const id = setInterval(load, 60_000);
    return () => { dead = true; clearInterval(id); };
  }, [symbol, tf, nonce]);
  return { rows, source };
}
