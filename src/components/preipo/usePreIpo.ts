"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PreIpoPayload } from "@/lib/preipo/types";

/** Live pre-IPO list from /api/preipo. Keeps the last good payload when a refresh fails. */
export function usePreIpo() {
  const [data, setData] = useState<PreIpoPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const last = useRef<PreIpoPayload | null>(null);
  const load = useCallback(async (fresh = false) => {
    try {
      const r = await fetch(`/api/preipo${fresh ? "?fresh=1" : ""}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Pre-IPO prices did not load");
      last.current = j;
      setData(j);
      setError(null);
      return j as PreIpoPayload;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return last.current;
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => load(), 30_000);
    return () => clearInterval(t);
  }, [load]);
  return { data, error, loading, reload: load };
}

export const CONSENT_VERSION = 1;
export const CONSENT_KEY = `coupon.preipo.consent.v${CONSENT_VERSION}`;
export function hasConsent() {
  try { return localStorage.getItem(CONSENT_KEY) === "yes"; } catch { return false; }
}
export function giveConsent() {
  try { localStorage.setItem(CONSENT_KEY, "yes"); } catch { /* private mode */ }
}
