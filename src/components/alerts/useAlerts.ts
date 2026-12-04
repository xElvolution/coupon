"use client";
// Alert rules on this device: kept in localStorage, mirrored to /api/alerts so the server can push
// them with the app closed, and evaluated here too so in-app notes work without push.
import { useCallback, useEffect, useMemo, useState } from "react";
import { evaluate, type Facts } from "@/lib/alerts/evaluate";
import type { AlertNote, Owners, Rule } from "@/lib/alerts/types";

const RULES = "coupon.alerts.rules";
const DEVICE = "coupon.alerts.device";
const OWNERS = "coupon.alerts.owners";
const STATE = "coupon.alerts.state";
const NOTES = "coupon.alerts.notes";
const EV = "coupon-alerts";

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
export const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`);
export function deviceId() {
  let id = read<string | null>(DEVICE, null);
  if (!id || !/^[a-z0-9-]{16,64}$/i.test(id)) { id = newId(); write(DEVICE, id); }
  return id;
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;
async function syncNow(subscription?: PushSubscriptionJSON | null) {
  const body: Record<string, unknown> = { id: deviceId(), rules: read<Rule[]>(RULES, []), owners: read<Owners>(OWNERS, {}) };
  if (subscription !== undefined) body.subscription = subscription;
  const r = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.ok;
}
const syncSoon = () => { if (syncTimer) clearTimeout(syncTimer); syncTimer = setTimeout(() => { syncNow().catch(() => {}); }, 800); };

/** remember who to watch for liquidation and loan health alerts (no keys, only public addresses) */
export function setAlertOwners(o: Owners) {
  const prev = read<Owners>(OWNERS, {});
  if (prev.wallet === o.wallet && prev.perps === o.perps) return;
  write(OWNERS, o);
  if (read<Rule[]>(RULES, []).length) syncSoon();
}

export function useAlertRules() {
  const [rules, setRules] = useState<Rule[]>([]);
  useEffect(() => {
    const load = () => setRules(read<Rule[]>(RULES, []));
    load();
    window.addEventListener(EV, load);
    window.addEventListener("storage", load);
    return () => { window.removeEventListener(EV, load); window.removeEventListener("storage", load); };
  }, []);
  const save = useCallback((next: Rule[]) => { write(RULES, next); setRules(next); window.dispatchEvent(new Event(EV)); syncSoon(); }, []);
  const add = useCallback((r: Rule) => save([...read<Rule[]>(RULES, []).filter((x) => x.id !== r.id), r]), [save]);
  const remove = useCallback((id: string) => save(read<Rule[]>(RULES, []).filter((x) => x.id !== id)), [save]);
  const dividendOn = useCallback((symbol: string) => rules.some((r) => r.kind === "dividend" && r.symbol === symbol), [rules]);
  const toggleDividend = useCallback((symbol: string, leadDays = 3) => {
    const cur = read<Rule[]>(RULES, []);
    const has = cur.find((r) => r.kind === "dividend" && r.symbol === symbol);
    save(has ? cur.filter((r) => r !== has) : [...cur, { id: `div-${symbol}`, kind: "dividend", symbol, leadDays }]);
    return !has;
  }, [save]);
  const has = useCallback((kind: Rule["kind"]) => rules.find((r) => r.kind === kind), [rules]);
  return { rules, add, remove, save, dividendOn, toggleDividend, has };
}

// ---------- web push ----------
export type PushStatus = "unsupported" | "off" | "denied" | "on" | "unconfigured" | "busy";
const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };

export function usePush() {
  const [status, setStatus] = useState<PushStatus>("off");
  const [vapid, setVapid] = useState<string | null>(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null);
  const [store, setStore] = useState<string | null>(null);
  const check = useCallback(async () => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { setStatus("unsupported"); return; }
    const info = await fetch(`/api/alerts?id=${deviceId()}`).then((r) => r.json()).catch(() => null) as { push?: boolean; vapid?: string | null; store?: string } | null;
    const key = info?.vapid || vapid;
    if (info?.store) setStore(info.store);
    if (key) setVapid(key);
    if (!key || info?.push === false) { setStatus("unconfigured"); return; }
    if (Notification.permission === "denied") { setStatus("denied"); return; }
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    setStatus(sub && Notification.permission === "granted" ? "on" : "off");
  }, [vapid]);
  useEffect(() => { check(); }, [check]);
  const enable = useCallback(async () => {
    if (!vapid) { setStatus("unconfigured"); return false; }
    setStatus("busy");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setStatus(perm === "denied" ? "denied" : "off"); return false; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(vapid) }));
      await syncNow(sub.toJSON());
      setStatus("on");
      return true;
    } catch { setStatus("off"); return false; }
  }, [vapid]);
  const disable = useCallback(async () => {
    setStatus("busy");
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
    await syncNow(null).catch(() => {});
    setStatus("off");
  }, []);
  return { status, enable, disable, store, recheck: check };
}

// ---------- in-app notes ----------
/** evaluates the rules here against live facts and merges in what the server pushed */
export function useAlertNotes(facts: Omit<Facts, "now"> | null) {
  const { rules } = useAlertRules();
  const [notes, setNotes] = useState<AlertNote[]>([]);
  const factsKey = useMemo(() => (facts ? JSON.stringify(facts) : ""), [facts]);
  useEffect(() => { setNotes(read<AlertNote[]>(NOTES, [])); }, []);
  useEffect(() => {
    if (!facts || !rules.length) return;
    const { notes: fresh, state } = evaluate(rules, { ...facts, now: Date.now() }, read<Record<string, string>>(STATE, {}));
    write(STATE, state);
    if (fresh.length) { const all = [...fresh, ...read<AlertNote[]>(NOTES, [])].slice(0, 30); write(NOTES, all); setNotes(all); }
  }, [factsKey, rules]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!rules.length) return;
    let stop = false;
    const pull = async () => {
      const r = await fetch(`/api/alerts?id=${deviceId()}`).then((x) => x.json()).catch(() => null) as { notes?: AlertNote[] } | null;
      if (stop || !r?.notes?.length) return;
      const have = read<AlertNote[]>(NOTES, []);
      // a server note and a local note for the same event share the rule and fire within minutes; keep one
      const merged = [...have];
      for (const n of r.notes) if (!merged.some((m) => m.id === n.id || (m.ruleId === n.ruleId && m.title === n.title && Math.abs(m.at - n.at) < 30 * 60_000))) merged.push(n);
      merged.sort((a, b) => b.at - a.at);
      write(NOTES, merged.slice(0, 30));
      setNotes(merged.slice(0, 30));
    };
    pull();
    const t = setInterval(pull, 60_000);
    return () => { stop = true; clearInterval(t); };
  }, [rules.length]);
  return notes.filter((n) => Date.now() - n.at < 7 * 86_400_000);
}
