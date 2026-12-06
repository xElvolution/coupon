// Shared helpers for the lend and desk scripts: keys, v0 sends with an address lookup table,
// expected failure checks and proof records. Keys are never printed.
import fs from "fs";
import { AddressLookupTableProgram, Connection, Keypair, PublicKey } from "@solana/web3.js";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
export function loadKey(file: string, env?: string) {
  const raw = env && process.env[env] ? process.env[env]! : fs.readFileSync(file, "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
}

export { loadAlts, sendV0 } from "../../src/lib/pro/tx";
import { sendV0 } from "../../src/lib/pro/tx";

/** runs `fn`, which must fail with program error `code`; returns the simulation log line that names it */
export async function expectFail(code: number, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    const c = (e as { code?: number }).code;
    if (c === code) return `rejected with custom error ${code}`;
    throw new Error(`expected error ${code}, got ${String(e).slice(0, 400)}`);
  }
  throw new Error(`expected error ${code}, but the transaction succeeded`);
}

/** creates (or extends) a lookup table holding `addrs`, returns its address */
export async function ensureAlt(conn: Connection, admin: Keypair, existing: string | undefined, addrs: PublicKey[]) {
  let table: PublicKey;
  if (existing) table = new PublicKey(existing);
  else {
    const slot = await conn.getSlot("finalized");
    const [ix, key] = AddressLookupTableProgram.createLookupTable({ authority: admin.publicKey, payer: admin.publicKey, recentSlot: slot });
    await sendV0(conn, [ix], admin, [], [], 50_000);
    table = key;
    await sleep(1500);
  }
  const cur = (await conn.getAddressLookupTable(table)).value?.state.addresses.map((a) => a.toBase58()) ?? [];
  const add = [...new Set(addrs.map((a) => a.toBase58()))].filter((a) => !cur.includes(a)).map((a) => new PublicKey(a));
  for (let i = 0; i < add.length; i += 20) {
    const ix = AddressLookupTableProgram.extendLookupTable({ lookupTable: table, authority: admin.publicKey, payer: admin.publicKey, addresses: add.slice(i, i + 20) });
    await sendV0(conn, [ix], admin, [], [], 50_000);
  }
  if (add.length) await sleep(2500); // a table is usable one slot after it is extended
  return table.toBase58();
}

export type Proof = { step: string; sig?: string; by: string; detail?: string };
export class Proofs {
  rows: Proof[] = [];
  /** optional hook run after every row, used to write the proof file as the run goes */
  onAdd?: (rows: Proof[]) => void;
  add(step: string, by: string, sig?: string, detail?: string) {
    this.rows.push({ step, sig, by, detail });
    log(step, sig ?? "", detail ?? "");
    this.onAdd?.(this.rows);
  }
}
