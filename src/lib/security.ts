import { timingSafeEqual } from "node:crypto";

/**
 * Small server-side guards shared by the API routes.
 *
 * The rate limiter is a per-process fixed window. On a serverless platform each instance keeps its own
 * window, so it caps bursts from one client rather than enforcing a global quota; routes that move
 * value must keep their own per-wallet limits and a platform firewall rule on top.
 */
const windows = new Map<string, { start: number; n: number }>();
const MAX_KEYS = 50_000;

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfter: number } {
  const w = windows.get(key);
  if (!w || now - w.start >= windowMs) {
    if (windows.size >= MAX_KEYS) {
      for (const [k, v] of windows) if (now - v.start >= windowMs) windows.delete(k);
      if (windows.size >= MAX_KEYS) windows.clear();
    }
    windows.set(key, { start: now, n: 1 });
    return { ok: true, retryAfter: 0 };
  }
  w.n += 1;
  if (w.n > limit) return { ok: false, retryAfter: Math.ceil((w.start + windowMs - now) / 1000) };
  return { ok: true, retryAfter: 0 };
}

/** Client address as seen by the platform proxy (Vercel sets x-forwarded-for / x-real-ip). */
export function clientIp(req: Request): string {
  const h = req.headers;
  return (h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0] || "unknown").trim();
}

/** Same JSON shape the routes already return for a 429. */
export function tooMany(retryAfter: number) {
  return Response.json({ error: "Too many requests, try again shortly" }, { status: 429, headers: { "Retry-After": String(Math.max(1, retryAfter)) } });
}

/** Error text safe to return to a browser: no RPC keys, no long stack text. */
export function safeError(e: unknown, max = 200): string {
  const s = e instanceof Error ? e.message : String(e);
  return s
    .replace(/(api[-_]?key=)[^&\s"']+/gi, "$1***")
    .replace(/(https?:\/\/)[^\s"'/]*@/gi, "$1***@")
    .replace(/(\/v2\/|\/rpc\/)[A-Za-z0-9_-]{20,}/g, "$1***")
    .slice(0, max);
}

/** Constant-time compare for bearer secrets. */
export function secretEquals(given: string | null, expected: string): boolean {
  if (given == null) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

export const BASE58_KEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Cron routes: `Authorization: Bearer $CRON_SECRET`, compared in constant time. */
export function cronAuthorized(req: Request, secret: string | undefined = process.env.CRON_SECRET): boolean {
  if (!secret) return false;
  return secretEquals(req.headers.get("authorization"), `Bearer ${secret}`);
}
