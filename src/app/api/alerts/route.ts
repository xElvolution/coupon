import { NextResponse } from "next/server";
import { deleteDevice, getDevice, putDevice, storeKind } from "@/lib/alerts/store";
import { validRules, type Device } from "@/lib/alerts/types";
import { pushEnabled } from "@/lib/alerts/push";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const okId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9-]{16,64}$/i.test(id);
const okAddr = (a: unknown) => (typeof a === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) ? a : undefined);

/** the device's server side notes (fired while the app was closed) and whether push is configured */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  const base = { push: pushEnabled(), store: storeKind(), vapid: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null };
  if (!okId(id)) return NextResponse.json({ ...base, notes: [] }, { headers: { "Cache-Control": "no-store" } });
  const d = await getDevice(id).catch(() => null);
  return NextResponse.json({ ...base, notes: d?.notes ?? [], subscribed: !!d?.subscription }, { headers: { "Cache-Control": "no-store" } });
}

/** save this device's rules, owners and (optionally) its push subscription */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { id?: unknown; rules?: unknown; owners?: { wallet?: unknown; perps?: unknown }; subscription?: unknown } | null;
  if (!b || !okId(b.id)) return NextResponse.json({ error: "bad device id" }, { status: 400 });
  const prev = await getDevice(b.id).catch(() => null);
  const s = b.subscription as Device["subscription"] | undefined;
  const sub = s === null ? null : s && typeof s.endpoint === "string" && s.endpoint.startsWith("https://") && s.keys?.p256dh && s.keys?.auth ? { endpoint: s.endpoint, keys: { p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) } } : prev?.subscription ?? null;
  const d: Device = {
    id: b.id, rules: validRules(b.rules), owners: { wallet: okAddr(b.owners?.wallet), perps: okAddr(b.owners?.perps) },
    subscription: sub, state: prev?.state ?? {}, notes: prev?.notes ?? [], updated: Date.now(),
  };
  await putDevice(d);
  return NextResponse.json({ ok: true, rules: d.rules.length, subscribed: !!d.subscription, push: pushEnabled(), store: storeKind() });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!okId(id)) return NextResponse.json({ error: "bad device id" }, { status: 400 });
  await deleteDevice(id);
  return NextResponse.json({ ok: true });
}
