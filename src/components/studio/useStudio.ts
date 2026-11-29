"use client";
import { useEffect, useState } from "react";
import type { StudioPayload } from "@/lib/studio/types";

export function useStudio(pollMs = 12_000) {
  const [data, setData] = useState<StudioPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    const load = () => {
      fetch("/api/studio", { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => { if (!live) return; if (j?.error) setError(String(j.error)); else { setData(j); setError(null); } })
        .catch((e) => { if (live) setError(String(e)); })
        .finally(() => { if (live) setLoading(false); });
    };
    load();
    const id = setInterval(load, pollMs);
    return () => { live = false; clearInterval(id); };
  }, [pollMs]);
  return { data, error, loading };
}
