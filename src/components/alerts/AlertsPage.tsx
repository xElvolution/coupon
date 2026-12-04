"use client";
/** All alerts in one place: push status, price alerts, risk alerts (perps liquidation distance and
 *  loan health), dividend reminders, competitions and the recent notes. Rules live on this device and
 *  sync to the server so push works with the app closed. */
import { useMemo, useState } from "react";
import Link from "next/link";
import { PageHead } from "@/components/app/ui";
import { Logo } from "@/components/perps/parts";
import { useUniverse } from "@/components/ui/useUniverse";
import { ruleText, type Rule } from "@/lib/alerts/types";
import { DividendAlerts, PushButton } from "./DividendAlerts";
import { newId, useAlertNotes, useAlertRules, usePush } from "./useAlerts";

const ago = (t: number) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)}m ago` : s < 129600 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`; };

function Switch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={onClick} className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? "bg-lime" : "bg-surface-3"}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="panel overflow-hidden">
      <div className="panel-h"><span className="text-[13px] font-semibold text-ink">{title}</span>{right}</div>
      {children}
    </section>
  );
}

export default function AlertsPage() {
  const { assets } = useUniverse();
  const { rules, add, remove, has } = useAlertRules();
  const push = usePush();
  const notes = useAlertNotes(null);
  const priced = useMemo(() => assets.filter((a) => a.price != null), [assets]);
  const [sym, setSym] = useState("");
  const pick = priced.find((a) => a.symbol === sym) ?? priced[0];
  const [dir, setDir] = useState<"above" | "below">("above");
  const [px, setPx] = useState("");
  const [repeat, setRepeat] = useState(false);
  const target = Number(px);
  const cur = pick?.price ?? null;
  const problem = !pick ? "Prices loading" : !(target > 0) ? "Enter a price" : cur != null && dir === "above" && target <= cur ? "Already above that price" : cur != null && dir === "below" && target >= cur ? "Already below that price" : null;
  const prices = rules.filter((r): r is Extract<Rule, { kind: "price" }> => r.kind === "price");
  const liq = has("liq") as Extract<Rule, { kind: "liq" }> | undefined;
  const health = has("health") as Extract<Rule, { kind: "health" }> | undefined;
  const comp = has("competitions");
  const pushText = push.status === "on" ? "Push is on for this device. Alerts reach you with the app closed." : push.status === "unconfigured" ? "Push is not set up on this server yet, so alerts show in the app's notifications." : push.status === "denied" ? "Notifications are blocked for this site in your browser settings. Alerts still show in the app." : push.status === "unsupported" ? "This browser does not support web push. On iPhone, add Coupon to the home screen first." : "Turn on push to get alerts with the app closed.";

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 pb-28 pt-4 sm:gap-6 sm:px-6 sm:pt-8">
      <PageHead kicker="Alerts" title="Know first," accent="act on time" sub="Price moves, liquidation risk, loan health and dividend dates, on this device and by push." right={<PushButton />} />
      <div className="rounded-[16px] bg-surface px-4 py-3 text-[12.5px] leading-snug text-dim" data-testid="push-status">{pushText}</div>

      <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
        <Card title="Price alerts" right={prices.length ? <span className="num text-[11px] text-lime">{prices.length} on</span> : null}>
          <div className="space-y-3 p-3">
            <div className="flex flex-wrap gap-2">
              <label className="sr-only" htmlFor="alert-sym">Asset</label>
              <select id="alert-sym" value={pick?.symbol ?? ""} onChange={(e) => { setSym(e.target.value); setPx(""); }} className="h-11 min-w-0 flex-1 rounded-[12px] border border-line-2 bg-surface-2 px-3 text-[14px] text-ink">
                {priced.map((a) => <option key={a.symbol} value={a.symbol}>{a.ticker}{a.price != null ? ` · $${a.price.toFixed(2)}` : ""}</option>)}
              </select>
              <div className="flex h-11 rounded-[12px] border border-line-2 p-0.5" role="group" aria-label="Direction">
                {(["above", "below"] as const).map((d) => <button key={d} aria-pressed={dir === d} onClick={() => setDir(d)} className={`min-w-[72px] rounded-[10px] px-3 text-[13px] font-semibold ${dir === d ? "bg-surface-3 text-ink" : "text-dim"}`}>{d === "above" ? "Above" : "Below"}</button>)}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label className="flex h-11 flex-1 items-center gap-1 rounded-[12px] border border-line-2 bg-surface-2 px-3">
                <span className="text-dim">$</span>
                <input inputMode="decimal" aria-label="Alert price" placeholder={cur != null ? (dir === "above" ? cur * 1.05 : cur * 0.95).toFixed(2) : "0.00"} value={px} onChange={(e) => setPx(e.target.value.replace(/[^0-9.]/g, ""))} className="num w-full bg-transparent text-[15px] text-ink outline-none" />
              </label>
              {[5, 10].map((p) => cur != null && <button key={p} onClick={() => setPx((dir === "above" ? cur * (1 + p / 100) : cur * (1 - p / 100)).toFixed(2))} className="h-11 rounded-[12px] bg-surface-2 px-3 text-[12px] font-semibold text-dim hover:text-ink">{dir === "above" ? "+" : "−"}{p}%</button>)}
            </div>
            <div className="flex items-center justify-between text-[12.5px] text-dim">
              <span>Repeat every time it crosses</span>
              <Switch on={repeat} onClick={() => setRepeat(!repeat)} label="Repeat alert" />
            </div>
            <button data-tap="alert-add" disabled={!!problem} onClick={() => { if (!pick) return; add({ id: newId(), kind: "price", symbol: pick.symbol, dir, price: target, repeat }); setPx(""); }} className="btn btn-lime h-11 w-full rounded-full text-[14px]">{problem ?? `Alert me when ${pick?.ticker} is ${dir} $${target}`}</button>
          </div>
          {prices.length > 0 && (
            <ul className="border-t border-line">
              {prices.map((r) => (
                <li key={r.id} className="flex items-center gap-2.5 border-b border-line px-3 py-2 last:border-0">
                  <Logo symbol={r.symbol} size={22} />
                  <span className="num min-w-0 flex-1 text-[12.5px] text-ink">{ruleText(r)}{r.repeat ? <span className="ml-1.5 text-[11px] text-dim">repeats</span> : null}</span>
                  <button onClick={() => remove(r.id)} aria-label={`Remove ${ruleText(r)}`} className="flex h-9 min-w-[44px] items-center justify-center rounded-full text-[12px] text-dim hover:bg-surface-2 hover:text-down">Remove</button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Risk alerts">
          <div className="divide-y divide-line">
            <div className="flex items-center gap-3 px-3 py-3">
              <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold text-ink">Perps near liquidation</span><span className="block text-[11.5px] text-dim">When a position&apos;s mark is within {liq?.pct ?? 10}% of its liquidation price.</span></span>
              <div className="flex rounded-md border border-line-2 p-0.5" role="group" aria-label="Distance">
                {[5, 10, 20].map((p) => <button key={p} aria-pressed={liq?.pct === p} onClick={() => add({ id: "liq", kind: "liq", pct: p })} className={`rounded px-2 py-1 text-[11.5px] ${liq?.pct === p ? "bg-surface-3 text-ink" : "text-dim"}`}>{p}%</button>)}
              </div>
              <Switch on={!!liq} onClick={() => (liq ? remove(liq.id) : add({ id: "liq", kind: "liq", pct: 10 }))} label="Liquidation alert" />
            </div>
            <div className="flex items-center gap-3 px-3 py-3">
              <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold text-ink">Coupon loan health</span><span className="block text-[11.5px] text-dim">When a loan&apos;s health falls below {(health?.below ?? 1.2).toFixed(2)}. Liquidation starts at 1.00.</span></span>
              <div className="flex rounded-md border border-line-2 p-0.5" role="group" aria-label="Health level">
                {[1.1, 1.2, 1.5].map((b) => <button key={b} aria-pressed={health?.below === b} onClick={() => add({ id: "health", kind: "health", below: b })} className={`rounded px-2 py-1 text-[11.5px] ${health?.below === b ? "bg-surface-3 text-ink" : "text-dim"}`}>{b.toFixed(1)}</button>)}
              </div>
              <Switch on={!!health} onClick={() => (health ? remove(health.id) : add({ id: "health", kind: "health", below: 1.2 }))} label="Loan health alert" />
            </div>
            <div className="flex items-center gap-3 px-3 py-3">
              <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold text-ink">Trading competitions</span><span className="block text-[11.5px] text-dim">When the first competition opens. <Link href="/app/competitions" className="text-lime hover:underline">About</Link></span></span>
              <Switch on={!!comp} onClick={() => (comp ? remove(comp.id) : add({ id: "competitions", kind: "competitions" }))} label="Competitions alert" />
            </div>
          </div>
        </Card>

        <DividendAlerts assets={assets} />

        <Card title="Recent">
          {notes.length === 0 ? <div className="px-3 py-6 text-center text-[12.5px] text-dim">No alerts in the last 7 days.</div> : (
            <ul>
              {notes.map((n) => (
                <li key={n.id} className="border-b border-line last:border-0">
                  <Link href={n.href} className="flex items-start gap-2.5 px-3 py-2.5 hover:bg-surface-2">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.tone === "warn" ? "bg-warn" : n.tone === "good" ? "bg-up" : "bg-lime"}`} />
                    <span className="min-w-0 flex-1"><span className="block text-[12.5px] font-semibold text-ink">{n.title}</span><span className="block text-[11.5px] text-dim">{n.body}</span></span>
                    <span className="shrink-0 text-[10.5px] text-faint">{ago(n.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
