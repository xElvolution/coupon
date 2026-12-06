// Real protocol revenue, measured from program logs on chain. The farm sweep keeper routes exactly
// what this measures (never a projected or printed amount).
import { Connection, PublicKey } from "@solana/web3.js";

export type Revenue = { perpsFees: number; liquidationFees: number; trades: number; from: number; to: number; sigs: string[] };

/** perps open / close fees and liquidation fees (USDC) on `markets` between `from` and `to` (unix s) */
export async function measurePerpsRevenue(conn: Connection, markets: string[], from: number, to = Math.floor(Date.now() / 1000), maxTx = 400): Promise<Revenue> {
  const out: Revenue = { perpsFees: 0, liquidationFees: 0, trades: 0, from, to, sigs: [] };
  for (const m of markets) {
    let before: string | undefined;
    const sigs: string[] = [];
    for (;;) {
      const page = await conn.getSignaturesForAddress(new PublicKey(m), { before, limit: 1000 }, "confirmed");
      if (!page.length) break;
      for (const s of page) if (!s.err && s.blockTime && s.blockTime >= from && s.blockTime <= to) sigs.push(s.signature);
      const last = page[page.length - 1];
      if (!last.blockTime || last.blockTime < from || page.length < 1000 || sigs.length >= maxTx) break;
      before = last.signature;
    }
    for (let i = 0; i < sigs.length; i += 5) {
      const txs = await withRetry(() => conn.getTransactions(sigs.slice(i, i + 5), { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
      await sleep(250);
      txs.forEach((tx, j) => {
        let hit = false;
        for (const l of tx?.meta?.logMessages ?? []) {
          const fee = l.match(/Program log: (?:open|close) .*fee=(\d+)/);
          if (fee) { out.perpsFees += Number(fee[1]) / 1e6; out.trades++; hit = true; }
          const liq = l.match(/Program log: liquidated .*liq_fee=(\d+)/);
          if (liq) { out.liquidationFees += Number(liq[1]) / 1e6; hit = true; }
        }
        if (hit) out.sigs.push(sigs[i + j]);
      });
    }
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** public devnet RPC throttles bursts (429): back off and retry */
export async function withRetry<T>(f: () => Promise<T>, tries = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await f(); } catch (e) {
      if (i >= tries || !/429|Too many/i.test(String((e as Error)?.message ?? e))) throw e;
      await sleep(600 * 2 ** i);
    }
  }
}
