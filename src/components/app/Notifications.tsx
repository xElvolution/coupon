"use client";
import { EmptyArt } from "@/components/ui/EmptyArt";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useWallet } from "@/lib/wallet";
import { useTotals } from "@/components/ui/useTotals";
import { useUniverse } from "@/components/ui/useUniverse";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { positionView } from "@/components/perps/view";
import { untilText } from "@/lib/dividends";
import { X_DECIMALS, fromRaw } from "@/lib/vault/sdk";
import { Sheet } from "../v3/ui";
import FlatIcon, { type FlatName } from "../v3/FlatIcon";
import { setAlertOwners, useAlertNotes } from "@/components/alerts/useAlerts";
import type { Facts } from "@/lib/alerts/evaluate";

export type Note = { id: string; ico: FlatName; title: string; sub: string; href: string; tone?: "warn" | "good" };
export const openNotes = () => window.dispatchEvent(new Event("coupon:notes"));
const SEEN = "coupon.notes.seen";
/** which kinds of notification the person wants, saved in Settings > Preference */
export const NOTE_KINDS: [string, string, string][] = [["dividends", "Dividend payouts", "Upcoming and ready to collect"], ["perps", "Perps activity", "Fills and liquidation risk"], ["predict", "Predict markets", "When a market you hold settles"]];
export function notePrefs(): Record<string, boolean> {
  try { const v = JSON.parse(localStorage.getItem("coupon.notes.prefs") || "{}"); return { dividends: v.dividends !== false, perps: v.perps !== false, predict: v.predict !== false }; } catch { return { dividends: true, perps: true, predict: true }; }
}

/** notifications derived only from the connected wallet's real state: no samples */
export function useNotes(): Note[] {
  const w = useWallet();
  const t = useTotals();
  const { assets } = useUniverse();
  const { markets: pred } = usePredictMarkets();
  const owner = w.publicKey?.toBase58();
  const perpsOwner = t.pacct.owner?.toBase58();
  useEffect(() => { if (owner || perpsOwner) setAlertOwners({ wallet: owner, perps: perpsOwner }); }, [owner, perpsOwner]);
  // facts for the alert rules set on this device (price, dividend calendar, perps liquidation distance)
  const facts = useMemo<Omit<Facts, "now"> | null>(() => {
    if (!assets.length) return null;
    const prices: Facts["prices"] = {}, dividends: Facts["dividends"] = {};
    for (const a of assets) {
      if (a.price) prices[a.symbol] = a.price;
      if (a.div?.next) dividends[a.symbol] = { x: a.symbol, under: a.ticker, at: a.div.next.at, kind: a.div.next.kind };
    }
    for (const m of t.perps?.markets ?? []) if (m.price > 0) prices[m.symbol] = m.price;
    const perps: Facts["perps"] = [];
    if (t.perps) for (const p of t.pacct.positions) {
      const m = t.perps.markets.find((mm) => mm.market === p.market.toBase58());
      const pv = positionView(p, m, t.perps);
      if (m && pv) perps.push({ symbol: m.symbol, side: p.side === 0 ? "long" : "short", mark: Math.round(pv.mark * 100) / 100, liq: Math.round(pv.liq * 100) / 100 });
    }
    return { prices, dividends, perps, loans: [], competitionsOpen: false };
  }, [assets, t.perps, t.pacct.positions]);
  const alertNotes = useAlertNotes(facts);
  const mineNotes = useMemo(() => {
    if (!owner) return [];
    const out: Note[] = [];
    const v = t.vault;
    for (const [x, p] of Object.entries(v.positions)) {
      const a = assets.find((s) => s.symbol === x);
      const name = a?.ticker ?? x;
      if (p.claimable > 0n) out.push({ id: `claim:${x}:${p.claimable}`, ico: "calendar", title: `${name} dividend ready`, sub: `${fromRaw(p.claimable, X_DECIMALS).toFixed(4)} ${x} to claim`, href: "/app/split", tone: "good" });
      const next = a?.div?.next;
      if (p.d > 0n && next && next.at - Date.now() < 14 * 86_400_000 && next.at > Date.now()) out.push({ id: `pay:${x}:${next.at}`, ico: "calendar", title: `${name} pays in ${untilText(next.at)}`, sub: next.kind === "estimated" ? "Est. date for your coupons" : "Scheduled for your coupons", href: `/app/asset/${x}` });
    }
    const perps = t.perps;
    if (perps) {
      for (const p of t.pacct.positions) {
        const m = perps.markets.find((mm) => mm.market === p.market.toBase58());
        const pv = positionView(p, m, perps);
        if (!m || !pv || !pv.liq) continue;
        const dist = Math.abs(pv.mark - pv.liq) / pv.mark;
        if (dist < 0.1) out.push({ id: `liq:${m.symbol}:${Math.round(pv.liq * 100)}`, ico: "shield", title: `${m.symbol} position near liquidation`, sub: `Mark $${pv.mark.toFixed(2)}, liquidation $${pv.liq.toFixed(2)}`, href: `/app/perps?m=${m.symbol}`, tone: "warn" });
      }
      const day = Date.now() / 1000 - 86_400;
      for (const tr of perps.trades.filter((x) => x.wallet === owner && x.ts > day).slice(0, 6)) {
        const what = tr.kind === "open" ? `${tr.side === "long" ? "Long" : "Short"} opened` : tr.kind === "close" ? "Position closed" : tr.kind === "liquidation" ? "Position liquidated" : `${tr.kind[0].toUpperCase()}${tr.kind.slice(1)} filled`;
        out.push({ id: `fill:${tr.sig}`, ico: "perps", title: `${tr.symbol} ${what}`, sub: `$${tr.size.toFixed(2)} at $${tr.price.toFixed(2)}`, href: `/app/perps?m=${tr.symbol}`, tone: tr.kind === "liquidation" ? "warn" : undefined });
      }
    }
    for (const m of pred ?? []) {
      if (!m.resolved) continue;
      const yes = t.trader.tokens[m.yesMint] ?? 0, no = t.trader.tokens[m.noMint] ?? 0;
      if (yes + no <= 0) continue;
      const won = (m.winner === "yes" && yes > 0) || (m.winner === "no" && no > 0);
      out.push({ id: `settled:${m.spec.market}`, ico: "predict", title: "Market settled", sub: `${m.spec.question} ${won ? "You won." : "Settled against you."}`, href: `/app/predictions/${m.spec.market}`, tone: won ? "good" : undefined });
    }
    return out.filter((x) => notePrefs()[x.id.startsWith("claim") || x.id.startsWith("pay") ? "dividends" : x.id.startsWith("liq") || x.id.startsWith("fill") ? "perps" : "predict"]);
  }, [owner, t.vault, t.perps, t.pacct.positions, t.trader.tokens, assets, pred]);
  return useMemo(() => [
    ...alertNotes.map((n): Note => ({ id: `alert:${n.id}`, ico: n.ruleId.startsWith("div") ? "calendar" : n.title.includes("liquidation") || n.title.includes("health") ? "shield" : "bell", title: n.title, sub: n.body, href: n.href, tone: n.tone })),
    ...mineNotes,
  ], [alertNotes, mineNotes]);
}

export function useUnread(notes: Note[]) {
  const [seen, setSeen] = useState<string[]>([]);
  useEffect(() => { try { setSeen(JSON.parse(localStorage.getItem(SEEN) ?? "[]")); } catch { /* none */ } }, []);
  const unread = notes.some((n) => !seen.includes(n.id));
  const markAll = () => { const ids = notes.map((n) => n.id); setSeen(ids); localStorage.setItem(SEEN, JSON.stringify(ids)); };
  return { unread, markAll };
}

export function BellButton({ unread, onClick, className = "" }: { unread: boolean; onClick: () => void; className?: string }) {
  return (
    <button onClick={onClick} aria-label="Notifications" className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-full text-dim transition-colors hover:text-ink ${className}`}>
      <FlatIcon name="bell" size={20} />
      {unread && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-lime ring-2 ring-bg" />}
    </button>
  );
}

export function NotesSheet({ open, onClose, notes }: { open: boolean; onClose: () => void; notes: Note[] }) {
  return (
    <Sheet open={open} onClose={onClose} title="Notifications">
      {notes.length ? (
        <div className="-mx-1 divide-y divide-white/[0.06]">
          {notes.map((n) => (
            <Link key={n.id} href={n.href} onClick={onClose} className="flex items-start gap-3 rounded-xl px-1 py-3 hover:bg-white/[0.03]">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${n.tone === "warn" ? "bg-warn/10 text-warn" : n.tone === "good" ? "bg-up/10 text-up" : "bg-surface-3 text-ink"}`}><FlatIcon name={n.ico} size={18} /></span>
              <span className="min-w-0"><span className="block text-[14px] font-semibold text-ink">{n.title}</span><span className="block text-[12px] leading-snug text-dim">{n.sub}</span></span>
            </Link>
          ))}
        </div>
      ) : <EmptyArt title="No notifications yet" line="Dividend payouts, filled orders and settled markets will show up here." />}
    </Sheet>
  );
}
