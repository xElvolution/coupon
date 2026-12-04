import { describe, expect, test } from "bun:test";
import { rateLimit, safeError, secretEquals } from "../src/lib/security";
import nextConfig from "../next.config";

describe("rate limit", () => {
  test("allows up to the limit inside a window, then refuses, then resets", () => {
    const k = `t:${Math.random()}`;
    for (let i = 0; i < 3; i++) expect(rateLimit(k, 3, 1_000, 0).ok).toBe(true);
    const r = rateLimit(k, 3, 1_000, 10);
    expect(r.ok).toBe(false);
    expect(r.retryAfter).toBeGreaterThan(0);
    expect(rateLimit(k, 3, 1_000, 1_001).ok).toBe(true);
  });
});

describe("safeError", () => {
  test("never returns an RPC key", () => {
    const e = new Error("fetch failed https://mainnet.helius-rpc.com/?api-key=abcd1234efgh5678ijkl and more");
    expect(safeError(e)).not.toContain("abcd1234");
    expect(safeError(e)).toContain("api-key=***");
    expect(safeError("https://user:pass@rpc.example.com/x")).not.toContain("pass");
    expect(safeError("https://solana-mainnet.g.alchemy.com/v2/AbCdEfGhIjKlMnOpQrStUvWx")).not.toContain("AbCdEf");
  });
});

describe("secretEquals", () => {
  test("matches only the exact secret", () => {
    expect(secretEquals("Bearer s3cret", "Bearer s3cret")).toBe(true);
    expect(secretEquals("Bearer s3cre", "Bearer s3cret")).toBe(false);
    expect(secretEquals(null, "Bearer s3cret")).toBe(false);
  });
});

describe("security headers", () => {
  test("every route forbids framing and sniffing", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((r) => r.source === "/:path*");
    const h = Object.fromEntries((all?.headers ?? []).map((x) => [x.key, x.value]));
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Strict-Transport-Security"]).toContain("max-age=");
  });
});
