// Web push delivery with VAPID keys from the environment. Without keys, push is reported as off and
// alerts still reach the app as in-app notes.
import webpush from "web-push";
import type { AlertNote, Device } from "./types";

const PUB = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
const PRIV = process.env.VAPID_PRIVATE_KEY || "";
const SUBJECT = process.env.VAPID_SUBJECT || "mailto:alerts@coupon.app";
let ready = false;
export const pushEnabled = () => !!(PUB && PRIV);

/** sends one note; returns "gone" when the browser dropped the subscription */
export async function pushNote(d: Device, n: AlertNote): Promise<"sent" | "gone" | "off" | "error"> {
  if (!pushEnabled() || !d.subscription) return "off";
  if (!ready) { webpush.setVapidDetails(SUBJECT, PUB, PRIV); ready = true; }
  try {
    await webpush.sendNotification(d.subscription, JSON.stringify({ title: n.title, body: n.body, url: n.href, tag: n.id }), { TTL: 3600, urgency: n.tone === "warn" ? "high" : "normal" });
    return "sent";
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    return code === 404 || code === 410 ? "gone" : "error";
  }
}
