import { Connection, Keypair, Signer, Transaction, TransactionInstruction, PublicKey } from "@solana/web3.js";

/** Send and confirm by polling (no websocket): works under Bun, Node and serverless. */
export async function sendPolling(
  conn: Connection,
  ixs: TransactionInstruction[],
  feePayer: PublicKey,
  sign: (tx: Transaction) => Promise<Transaction>,
  extra: Signer[] = [],
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer, blockhash, lastValidBlockHeight }).add(...ixs);
  if (extra.length) tx.partialSign(...extra);
  const signed = await sign(tx);
  const raw = signed.serialize();
  const sig = await conn.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 3 });
  for (let i = 0; i < 60; i++) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) throw new Error(`transaction ${sig} failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return sig;
    if (i % 5 === 4) await conn.sendRawTransaction(raw, { skipPreflight: true }).catch(() => {});
    if ((await conn.getBlockHeight("confirmed")) > lastValidBlockHeight) throw new Error(`transaction ${sig} expired`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`transaction ${sig} not confirmed in time`);
}

export const keypairSigner = (kp: Keypair) => async (tx: Transaction) => {
  tx.partialSign(kp);
  return tx;
};
