"use client";
import { useCallback, useEffect, useState } from "react";
import type { MarketLive } from "@/lib/predict/activity";

export type { MarketLive };

let shared: { at: number; v: MarketLive[] } | null = null;

export function usePredictMarkets(pollMs = 15_000) {
  const [markets, setMarkets] = useState<MarketLive[] | null>(shared?.v ?? null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/predict", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      shared = { at: Date.now(), v: j.markets };
      setMarkets(j.markets);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), pollMs);
    return () => clearInterval(id);
  }, [load, pollMs]);
  return { markets, error, reload: load };
}
