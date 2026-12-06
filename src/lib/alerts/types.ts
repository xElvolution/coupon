// Alert rules a person sets on this device. The same rules run in the app (in-app notes) and, when
// push is on, on the server (/api/alerts/run) so they arrive with the app closed.
export type PriceRule = { id: string; kind: "price"; symbol: string; dir: "above" | "below"; price: number; repeat?: boolean };
export type DividendRule = { id: string; kind: "dividend"; symbol: string; leadDays: number };
export type LiqRule = { id: string; kind: "liq"; pct: number }; // a perps position within pct of its liquidation price
export type HealthRule = { id: string; kind: "health"; below: number }; // a coupon loan's health below this
export type CompetitionRule = { id: string; kind: "competitions" };
export type Rule = PriceRule | DividendRule | LiqRule | HealthRule | CompetitionRule;

export type AlertNote = { id: string; ruleId: string; at: number; title: string; body: string; href: string; tone?: "warn" | "good" };
export type Owners = { wallet?: string; perps?: string };

export type Device = {
  id: string;
  rules: Rule[];
  owners: Owners;
  subscription?: { endpoint: string; keys: { p256dh: string; auth: string } } | null;
  /** per rule state so a crossing or a payout fires once */
  state: Record<string, string>;
  notes: AlertNote[];
  updated: number;
};

export const ruleText = (r: Rule) =>
  r.kind === "price" ? `${r.symbol} ${r.dir} $${r.price}` :
  r.kind === "dividend" ? `${r.symbol} dividend, ${r.leadDays} day${r.leadDays === 1 ? "" : "s"} ahead` :
  r.kind === "liq" ? `Perps within ${r.pct}% of liquidation` :
  r.kind === "health" ? `Loan health below ${r.below.toFixed(2)}` : "Competitions open";

export function validRules(x: unknown): Rule[] {
  if (!Array.isArray(x)) return [];
  const out: Rule[] = [];
  for (const r of x.slice(0, 60)) {
    if (!r || typeof r !== "object" || typeof (r as Rule).id !== "string" || (r as Rule).id.length > 64) continue;
    const k = (r as Rule).kind;
    const sym = (s: unknown) => typeof s === "string" && /^[A-Za-z0-9.]{1,16}$/.test(s);
    if (k === "price") { const p = r as PriceRule; if (sym(p.symbol) && (p.dir === "above" || p.dir === "below") && p.price > 0 && isFinite(p.price)) out.push({ id: p.id, kind: k, symbol: p.symbol, dir: p.dir, price: p.price, repeat: !!p.repeat }); }
    else if (k === "dividend") { const p = r as DividendRule; if (sym(p.symbol)) out.push({ id: p.id, kind: k, symbol: p.symbol, leadDays: Math.min(14, Math.max(1, Math.round(p.leadDays || 3))) }); }
    else if (k === "liq") { const p = r as LiqRule; out.push({ id: p.id, kind: k, pct: Math.min(50, Math.max(1, Number(p.pct) || 10)) }); }
    else if (k === "health") { const p = r as HealthRule; out.push({ id: p.id, kind: k, below: Math.min(3, Math.max(1, Number(p.below) || 1.2)) }); }
    else if (k === "competitions") out.push({ id: (r as Rule).id, kind: k });
  }
  return out;
}
