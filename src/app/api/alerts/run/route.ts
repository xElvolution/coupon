import { NextResponse } from "next/server";
import { allDevices, putDevice } from "@/lib/alerts/store";
import { evaluate } from "@/lib/alerts/evaluate";
import { alertsConn, ownerFacts, sharedFacts } from "@/lib/alerts/facts";
import { pushNote } from "@/lib/alerts/push";
import { cronAuthorized } from "@/lib/security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Evaluates every device's alert rules and delivers what fired by web push, keeping the last 30
// notes per device for the app. Call with `Authorization: Bearer $CRON_SECRET` every minute or so.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!cronAuthorized(req, secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const conn = alertsConn();
  const sh = await sharedFacts();
  const devices = await allDevices();
  let fired = 0, sent = 0, gone = 0;
  for (const d of devices) {
    if (!d.rules.length) continue;
    const own = d.rules.some((r) => r.kind === "liq" || r.kind === "health") ? await ownerFacts(conn, sh, d.owners) : { perps: [], loans: [] };
    const { notes, state } = evaluate(d.rules, { ...sh, ...own }, d.state);
    fired += notes.length;
    let drop = false;
    for (const n of notes) {
      const r = await pushNote(d, n);
      if (r === "sent") sent++;
      if (r === "gone") drop = true;
    }
    if (drop) gone++;
    if (!notes.length && JSON.stringify(state) === JSON.stringify(d.state)) continue;
    await putDevice({ ...d, subscription: drop ? null : d.subscription, state, notes: [...notes, ...d.notes].slice(0, 30), updated: Date.now() });
  }
  return NextResponse.json({ at: new Date().toISOString(), devices: devices.length, fired, sent, dropped: gone }, { headers: { "Cache-Control": "no-store" } });
}
