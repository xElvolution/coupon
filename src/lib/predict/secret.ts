import { createHash, timingSafeEqual } from "node:crypto";

/** Constant time compare for cron secrets: hash both sides so lengths match and timing leaks nothing. */
export function secretEquals(given: string | null | undefined, secret: string): boolean {
  if (!secret) return false;
  const a = createHash("sha256").update(given ?? "").digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b) && given != null;
}
