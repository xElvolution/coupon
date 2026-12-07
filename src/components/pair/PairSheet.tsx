"use client";
import { chgTone, signedPct } from "@/lib/pct";
import { useMemo, useState } from "react";
import { BottomSheet, Logo } from "@/components/perps/parts";
import { useWatchlist } from "@/components/ui/kit";
import { fmtPrice } from "@/components/ui/MarketList";
import { isMeme } from "@/lib/crypto-list";

export interface PairRow { symbol: string; pair: string; name: string; kind: "stock" | "crypto"; price: number | null; change: number | null; vol?: number | null; div?: boolean }
type Top = "fav" | "crypto" | "stock";
type Sub = "all" | "trending" | "extra";
type Sort = { k: "pair" | "vol" | "price" | "chg"; dir: 1 | -1 } | null;

const compact = (v: number) => v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 999_950 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : v.toFixed(0);

/** Bybit-style pair list sheet: search, Favorites / Crypto / Stocks, All / Trending / extra, sortable columns, change pills. */
export function PairSheet({ open, onClose, rows, current, onPick, title = "Pairs", initialTop }: { open: boolean; onClose: () => void; rows: PairRow[]; current?: string; onPick: (symbol: string) => void; title?: string; initialTop?: Top }) {
  const w = useWatchlist();
  const cur = rows.find((r) => r.symbol === current);
  const [top, setTop] = useState<Top>(initialTop ?? (cur?.kind === "stock" ? "stock" : "crypto"));
  const [sub, setSub] = useState<Sub>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const hot = useMemo(() => new Set([...rows].filter((r) => r.change != null).sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!)).slice(0, 4).map((r) => r.symbol)), [rows]);
  const extraLabel = top === "stock" ? "Dividends" : top === "crypto" ? "Memes" : null;
  const list = useMemo(() => {
    let l = rows.filter((r) => (top === "fav" ? w.has(r.symbol) : r.kind === top));
    if (q.trim()) { const s = q.trim().toLowerCase(); l = rows.filter((r) => r.pair.toLowerCase().includes(s) || r.name.toLowerCase().includes(s)); }
    else if (sub === "trending") l = [...l].filter((r) => r.change != null).sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!)).slice(0, 8);
    else if (sub === "extra") l = l.filter((r) => (top === "stock" ? r.div : isMeme(r.symbol)));
    if (sort) {
      const v = (r: PairRow) => sort.k === "pair" ? r.pair : sort.k === "vol" ? r.vol ?? -1 : sort.k === "price" ? r.price ?? -1 : r.change ?? -9;
      l = [...l].sort((a, b) => { const x = v(a), y = v(b); return (typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number)) * sort.dir; });
    }
    return l;
  }, [rows, top, sub, q, sort, w]);
  const tap = (k: NonNullable<Sort>["k"]) => setSort((s) => (s?.k === k ? (s.dir === -1 ? { k, dir: 1 } : null) : { k, dir: -1 }));
  const arrow = (k: NonNullable<Sort>["k"]) => <span aria-hidden className={`ml-0.5 text-[9px] ${sort?.k === k ? "ps-on" : "ps-dim"}`}>{sort?.k === k ? (sort.dir === -1 ? "▼" : "▲") : "⇅"}</span>;

  return (
    <BottomSheet always open={open} onClose={onClose} title={title}>
      <div className="ps -mx-1 flex max-h-[72vh] min-h-[60vh] flex-col">
        <label className="ps-search flex h-10 items-center gap-2 rounded-full px-4">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="ps-dim"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a pair" aria-label="Search a pair" className="ps-t h-full min-w-0 flex-1 bg-transparent text-[14px] outline-none" />
          {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="ps-dim grid h-8 w-8 place-items-center">✕</button>}
        </label>
        {!q && (
          <>
            <div role="tablist" className="mt-1.5 flex gap-5 px-1">
              {([["fav", "Favorites"], ["crypto", "Crypto"], ["stock", "Stocks"]] as const).map(([k, l]) => (
                <button key={k} role="tab" aria-selected={top === k} onClick={() => { setTop(k); setSub("all"); }} className={`min-h-[40px] text-[15px] font-semibold ${top === k ? "ps-t" : "ps-dim"}`}>{l}</button>
              ))}
            </div>
            {top !== "fav" && (
              <div className="ps-rule flex gap-1.5 border-b pb-2.5 pt-0.5">
                {([["all", "All"], ["trending", "Trending"], ["extra", extraLabel ?? ""]] as const).map(([k, l]) => (
                  <button key={k} aria-pressed={sub === k} onClick={() => setSub(k)} className={`h-7 rounded-full px-3 text-[12px] font-medium ${sub === k ? "ps-chip-on" : "ps-dim"}`}>{l}</button>
                ))}
              </div>
            )}
          </>
        )}
        <div className="ps-dim mt-2 grid grid-cols-[minmax(0,1fr)_auto_var(--d-pill-w)] gap-3 px-1 text-[11px]">
          <span><button onClick={() => tap("pair")} className="min-h-[32px]">Pair{arrow("pair")}</button> / <button onClick={() => tap("vol")} className="min-h-[32px]">Vol{arrow("vol")}</button></span>
          <button onClick={() => tap("price")} className="min-h-[32px] text-right">Price{arrow("price")}</button>
          <button onClick={() => tap("chg")} className="min-h-[32px] text-right">24h change{arrow("chg")}</button>
        </div>
        <div className="-mx-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3">
          {list.length === 0 && (
            <div className="ps-dim px-4 py-12 text-center text-[13px]">{top === "fav" && !q ? "Star a pair to keep it here." : "No pairs match."}</div>
          )}
          {list.map((r) => {
            const up = (r.change ?? 0) >= 0;
            return (
              <button key={r.symbol} type="button" onClick={() => { onPick(r.symbol); onClose(); }}
                style={{ paddingTop: "var(--d-row-py)", paddingBottom: "var(--d-row-py)" }} className={`ps-row grid w-full grid-cols-[minmax(0,1fr)_auto_var(--d-pill-w)] items-center gap-3 px-4 text-left ${r.symbol === current ? "ps-row-on" : ""}`}>
                <span className="flex min-w-0 items-center gap-3">
                  <Logo symbol={r.symbol} size="row" />
                  <span className="min-w-0">
                    <span className="ps-t flex items-center gap-1 text-[14px] font-semibold leading-tight">{r.pair}{hot.has(r.symbol) && <span aria-label="hot" className="text-[13px]">🔥</span>}</span>
                    <span className="ps-dim block truncate text-[11px] leading-tight">{r.name}{r.vol ? ` | ${compact(r.vol)}` : ""}</span>
                  </span>
                </span>
                <span className="text-right">
                  <span className="ps-t num block text-[14px] font-semibold leading-tight">{r.price != null ? fmtPrice(r.price).replace("$", "") : "-"}</span>
                  <span className="ps-dim num block text-[10.5px] leading-tight">{r.price != null ? `${fmtPrice(r.price)} USD` : ""}</span>
                </span>
                <span style={{ height: "var(--d-pill-h)" }} className={`num grid place-items-center rounded-lg text-[12.5px] font-semibold ${r.change == null ? "ps-pill-0" : up ? "ps-pill-up" : "ps-pill-dn"}`}>
                  {r.change == null ? "-" : signedPct(r.change)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}
