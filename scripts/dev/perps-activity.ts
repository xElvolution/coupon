// Local validator only: a handful of test wallets trade so the terminal shows real fills.
import fs from "fs";
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction } from "@solana/spl-token";
import { PerpsClient, TOKEN_2022, decodePrice, ORDER_KIND } from "../../src/lib/perps/sdk";
import { keypairSigner, sendPolling } from "../../src/lib/predict/send";

const reg = JSON.parse(fs.readFileSync("src/lib/perps/registry.local.json", "utf8"));
if (reg.cluster !== "local") throw new Error("local only");
const conn = new Connection("http://127.0.0.1:8899", "confirmed");
const c = new PerpsClient(new PublicKey(reg.programId));
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(".keys/perps-admin.json", "utf8"))));
const usdc = new PublicKey(reg.usdcMint);
const N = Number(process.argv[2] ?? 6);
const wallets = Array.from({ length: N }, () => Keypair.generate());
for (const w of wallets) await conn.requestAirdrop(w.publicKey, 2 * LAMPORTS_PER_SOL);
await new Promise((r) => setTimeout(r, 2000));
for (const w of wallets) {
  const ata = getAssociatedTokenAddressSync(usdc, w.publicKey, false, TOKEN_2022);
  await sendPolling(conn, [createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata, w.publicKey, usdc, TOKEN_2022), createMintToInstruction(usdc, ata, admin.publicKey, 20_000_000_000n, [], TOKEN_2022)], admin.publicKey, keypairSigner(admin));
}
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
for (let round = 0; round < 3; round++) {
  for (const [i, w] of wallets.entries()) {
    const m = reg.markets[(i + round * 2) % reg.markets.length];
    const p = decodePrice(await conn.getAccountInfo(new PublicKey(m.priceAccount)))!;
    const side = (i + round) % 3 === 0 ? 1 : 0;
    const coll = Math.round(rnd(150, 1200));
    const lev = [2, 3, 5, 8, 10, 15][(i + round) % 6];
    const ata = getAssociatedTokenAddressSync(usdc, w.publicKey, false, TOKEN_2022);
    const acc = BigInt(Math.round((side === 0 ? p.price * 1.01 : p.price * 0.99) * 1e6));
    try {
      const ixs = [c.open(w.publicKey, new PublicKey(m.market), new PublicKey(m.priceAccount), usdc, ata, side as 0 | 1, BigInt(coll * lev) * 1_000_000n, BigInt(coll) * 1_000_000n, acc)];
      const sig = await sendPolling(conn, ixs, w.publicKey, keypairSigner(w));
      console.log("open", m.symbol, side ? "short" : "long", coll * lev, sig.slice(0, 12));
      if (round === 2 && i % 2 === 0) {
        const s2 = await sendPolling(conn, [c.close(w.publicKey, new PublicKey(m.market), new PublicKey(m.priceAccount), usdc, ata, side as 0 | 1, 0n, side === 0 ? 0n : 10n ** 15n)], w.publicKey, keypairSigner(w));
        console.log("close", m.symbol, s2.slice(0, 12));
      }
      if (round === 1 && i % 3 === 1) {
        const t = BigInt(Math.round((side === 0 ? p.price * 0.97 : p.price * 1.03) * 1e6));
        await sendPolling(conn, [c.placeOrder(w.publicKey, new PublicKey(m.market), usdc, ata, BigInt(Date.now()), ORDER_KIND.LIMIT, side as 0 | 1, t, 500_000_000n, 100_000_000n)], w.publicKey, keypairSigner(w));
        console.log("limit", m.symbol);
      }
    } catch (e) { console.log("skip", m.symbol, String(e).slice(0, 100)); }
  }
}
