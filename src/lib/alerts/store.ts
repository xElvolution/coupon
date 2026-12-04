// Device store for alerts. Uses a Redis REST endpoint (Upstash, or Vercel KV which speaks the same
// API) when KV_REST_API_URL / KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / _TOKEN) are set, and a
// JSON file otherwise (fine for one server; serverless instances do not share it).
import fs from "fs";
import os from "os";
import path from "path";
import type { Device } from "./types";

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
const HASH = "coupon:alerts:devices";
const FILE = process.env.ALERTS_FILE || path.join(os.tmpdir(), "coupon-alerts.json");

export const storeKind = () => (URL_ && TOKEN ? "kv" : "file");

async function kv(cmd: (string | number)[]) {
  const r = await fetch(URL_, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(cmd), cache: "no-store" });
  if (!r.ok) throw new Error(`kv ${r.status}`);
  return ((await r.json()) as { result: unknown }).result;
}
function readFile(): Record<string, Device> {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return {}; }
}
function writeFile(all: Record<string, Device>) {
  fs.writeFileSync(FILE, JSON.stringify(all), { mode: 0o600 });
}

export async function getDevice(id: string): Promise<Device | null> {
  if (storeKind() === "kv") { const v = (await kv(["HGET", HASH, id])) as string | null; return v ? (JSON.parse(v) as Device) : null; }
  return readFile()[id] ?? null;
}
export async function putDevice(d: Device) {
  if (storeKind() === "kv") { await kv(["HSET", HASH, d.id, JSON.stringify(d)]); return; }
  const all = readFile(); all[d.id] = d; writeFile(all);
}
export async function deleteDevice(id: string) {
  if (storeKind() === "kv") { await kv(["HDEL", HASH, id]); return; }
  const all = readFile(); delete all[id]; writeFile(all);
}
export async function allDevices(): Promise<Device[]> {
  if (storeKind() === "kv") {
    const flat = ((await kv(["HGETALL", HASH])) as string[] | null) ?? [];
    const out: Device[] = [];
    for (let i = 1; i < flat.length; i += 2) { try { out.push(JSON.parse(flat[i]) as Device); } catch { /* skip */ } }
    return out;
  }
  return Object.values(readFile());
}
