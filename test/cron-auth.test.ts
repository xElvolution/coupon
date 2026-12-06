import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cronAuthorized } from "../src/lib/security";

const req = (h?: string) => new Request("http://x/api", { headers: h ? { authorization: h } : {} });

describe("cron routes", () => {
  test("cronAuthorized accepts only the exact bearer secret", () => {
    expect(cronAuthorized(req("Bearer s3cret"), "s3cret")).toBe(true);
    expect(cronAuthorized(req("Bearer s3cres"), "s3cret")).toBe(false);
    expect(cronAuthorized(req(), "s3cret")).toBe(false);
    expect(cronAuthorized(req("Bearer "), "")).toBe(false);
    expect(cronAuthorized(req("Bearer x"), undefined)).toBe(false);
  });
  test("no API route compares the authorization header with === or !==", () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : []; });
    const bad = walk("src/app/api").filter((f) => /get\("authorization"\)\s*[!=]==/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
