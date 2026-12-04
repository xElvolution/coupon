// v0 transactions with address lookup tables for coupon_lend and coupon_desk. The loan and order
// instructions carry 40 to 60 accounts, more than a legacy transaction can hold, so every send
// goes through a per market lookup table.
import {
  AddressLookupTableAccount, ComputeBudgetProgram, Connection, Keypair, PublicKey,
  TransactionInstruction, TransactionMessage, VersionedTransaction,
} from "@solana/web3.js";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const altCache = new Map<string, { at: number; table: AddressLookupTableAccount }>();
/** lookup tables by address, cached for a minute */
export async function loadAlts(conn: Connection, keys: (string | undefined)[]) {
  const out: AddressLookupTableAccount[] = [];
  for (const k of keys) {
    if (!k) continue;
    const hit = altCache.get(k);
    if (hit && Date.now() - hit.at < 60_000) { out.push(hit.table); continue; }
    const r = await conn.getAddressLookupTable(new PublicKey(k));
    if (r.value) { altCache.set(k, { at: Date.now(), table: r.value }); out.push(r.value); }
  }
  return out;
}

export type SendError = Error & { logs?: string[]; code?: number };
const budget = (cu: number) => [ComputeBudgetProgram.setComputeUnitLimit({ units: cu }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 })];

/** builds an unsigned v0 transaction (the wallet path signs it) */
export async function buildV0(conn: Connection, payer: PublicKey, ixs: TransactionInstruction[], alts: AddressLookupTableAccount[] = [], cu = 600_000) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: [...budget(cu), ...ixs] }).compileToV0Message(alts);
  return { tx: new VersionedTransaction(msg), lastValidBlockHeight };
}

/** simulation error with the program's custom code and logs attached */
export function simError(err: unknown, logs: string[] | null | undefined): SendError {
  const e = new Error(`simulation failed ${JSON.stringify(err)}\n${(logs ?? []).slice(-14).join("\n")}`) as SendError;
  e.logs = logs ?? [];
  const c = JSON.stringify(err).match(/"Custom":(\d+)/);
  e.code = c ? Number(c[1]) : undefined;
  return e;
}

/** sends a signed transaction and polls until it confirms or its blockhash expires */
export async function confirmRaw(conn: Connection, raw: Uint8Array, lastValidBlockHeight: number) {
  const sig = await conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 3 });
  for (let i = 0; i < 90; i++) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) throw new Error(`transaction ${sig} failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return sig;
    if (i % 5 === 4) await conn.sendRawTransaction(raw, { skipPreflight: true }).catch(() => {});
    if ((await conn.getBlockHeight("confirmed")) > lastValidBlockHeight) return null;
    await sleep(1000);
  }
  return null;
}

/** v0 transaction signed by keypairs: simulate, send, confirm (resends on expiry, at most 3 tries) */
export async function sendV0(conn: Connection, ixs: TransactionInstruction[], payer: Keypair, extra: Keypair[] = [], alts: AddressLookupTableAccount[] = [], cu = 600_000) {
  for (let attempt = 0; ; attempt++) {
    const { tx, lastValidBlockHeight } = await buildV0(conn, payer.publicKey, ixs, alts, cu);
    tx.sign([payer, ...extra]);
    const sim = await conn.simulateTransaction(tx, { sigVerify: false });
    if (sim.value.err) throw simError(sim.value.err, sim.value.logs);
    const sig = await confirmRaw(conn, tx.serialize(), lastValidBlockHeight);
    if (sig) return sig;
    if (attempt >= 2) throw new Error("transaction not confirmed");
  }
}

/** simulation only: returns the error (with code) or null when it would succeed */
export async function simulateV0(conn: Connection, ixs: TransactionInstruction[], payer: PublicKey, alts: AddressLookupTableAccount[] = [], cu = 600_000) {
  const { tx } = await buildV0(conn, payer, ixs, alts, cu);
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
  return sim.value.err ? simError(sim.value.err, sim.value.logs) : null;
}
