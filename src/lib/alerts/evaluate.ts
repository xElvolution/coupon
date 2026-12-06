// Pure evaluation of alert rules against live facts. Returns notes to deliver and the new per rule
// state, so a price crossing, a payout reminder or a risk warning fires once until it resets.
import type { AlertNote, Rule } from "./types";

export type Facts = {
  now: number;
  prices: Record<string, number>; // symbol -> USD
  dividends: Record<string, { x: string; under: string; at: number; kind: "scheduled" | "estimated" }>; // next payout per xStock
  perps: { symbol: string; side: "long" | "short"; mark: number; liq: number }[];
  loans: { symbol: string; health: number; debt: number }[];
  competitionsOpen: boolean;
};

const DAY = 86_400_000;
const weekday = (ms: number) => new Date(ms).toLocaleDateString("en-US", { weekday: "short", timeZone: "America/New_York" });
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" });

export function evaluate(rules: Rule[], f: Facts, state: Record<string, string>) {
  const notes: AlertNote[] = [];
  const next: Record<string, string> = { ...state };
  const note = (ruleId: string, key: string, n: Omit<AlertNote, "id" | "ruleId" | "at">) => notes.push({ id: `${ruleId}:${key}`, ruleId, at: f.now, ...n });
  for (const r of rules) {
    if (r.kind === "price") {
      const px = f.prices[r.symbol];
      if (!(px > 0)) continue;
      const side = px >= r.price ? "above" : "below";
      const prev = state[r.id];
      // first sight only records the side; a crossing into the wanted side fires
      if (prev && prev !== side && side === r.dir && (r.repeat || state[`${r.id}:done`] !== "1")) {
        note(r.id, `${side}:${Math.floor(f.now / 60_000)}`, { title: `${r.symbol} is ${side} $${r.price}`, body: `Now $${px.toFixed(px < 10 ? 4 : 2)}.`, href: r.symbol.endsWith("x") ? `/app/asset/${r.symbol}` : `/app/perps?m=${r.symbol}`, tone: side === "below" ? "warn" : "good" });
        if (!r.repeat) next[`${r.id}:done`] = "1";
      }
      next[r.id] = side;
    } else if (r.kind === "dividend") {
      const d = f.dividends[r.symbol];
      if (!d || d.at <= f.now || d.at - f.now > r.leadDays * DAY) continue;
      const key = String(d.at);
      if (state[r.id] === key) continue;
      next[r.id] = key;
      note(r.id, key, {
        title: `${d.under} pays ${day(d.at)}${d.kind === "estimated" ? " (est.)" : ""}`,
        body: `Buy the ${d.x} coupon before ${weekday(d.at)} to collect this dividend.`,
        href: `/app/trade?x=${d.x}`, tone: "good",
      });
    } else if (r.kind === "liq") {
      for (const p of f.perps) {
        if (!(p.liq > 0) || !(p.mark > 0)) continue;
        const dist = (Math.abs(p.mark - p.liq) / p.mark) * 100;
        const k = `${r.id}:${p.symbol}:${p.side}`;
        if (dist <= r.pct) {
          if (state[k] === "near") continue;
          next[k] = "near";
          note(r.id, `${p.symbol}:${p.side}:${Math.floor(f.now / 60_000)}`, { title: `${p.symbol} ${p.side} ${dist.toFixed(1)}% from liquidation`, body: `Mark $${p.mark.toFixed(2)}, liquidation $${p.liq.toFixed(2)}. Add margin or reduce.`, href: `/app/perps?m=${p.symbol}`, tone: "warn" });
        } else if (dist > r.pct * 1.5) delete next[k];
      }
    } else if (r.kind === "health") {
      for (const l of f.loans) {
        if (!(l.debt > 0)) continue;
        const k = `${r.id}:${l.symbol}`;
        if (l.health < r.below) {
          if (state[k] === "low") continue;
          next[k] = "low";
          note(r.id, `${l.symbol}:${Math.floor(f.now / 60_000)}`, { title: `d${l.symbol} loan health ${l.health.toFixed(2)}`, body: l.health < 1 ? "Below 1.00: the loan can be liquidated now. Repay or lock more coupons." : `Below your ${r.below.toFixed(2)} alert. Repay or lock more coupons.`, href: `/app/borrow?x=${l.symbol}&mode=repay`, tone: "warn" });
        } else if (l.health > r.below + 0.1) delete next[k];
      }
    } else if (r.kind === "competitions") {
      if (f.competitionsOpen && state[r.id] !== "open") {
        next[r.id] = "open";
        note(r.id, "open", { title: "Trading competitions are open", body: "Join from the Competitions page.", href: "/app/competitions", tone: "good" });
      }
    }
  }
  return { notes, state: next };
}
