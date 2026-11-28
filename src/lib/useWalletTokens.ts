"use client";
import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { useConnection, useWallet } from "@/lib/wallet";
import { CRYPTO } from "@/lib/crypto-list";

/** wrapped BTC and ETH (Wormhole) on Solana: listed beside the other tokens, read from the same wallet scan */
const EXTRA: Record<string, string> = {
  BTC: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
  ETH: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
};
const MINTS: Record<string, string> = { ...Object.fromEntries(CRYPTO.map((c) => [c.symbol, c.mint])), ...EXTRA };

/** Every SPL token balance of the connected wallet from ONE getParsedTokenAccountsByOwner call, keyed by our symbols. Refreshes every 60 seconds. */
export function useWalletTokens(): Record<string, number> {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [bal, setBal] = useState<Record<string, number>>({});
  const key = publicKey?.toBase58();
  useEffect(() => {
    if (!key) { setBal({}); return; }
    let on = true, t: ReturnType<typeof setInterval> | undefined;
    const load = () => connection.getParsedTokenAccountsByOwner(new PublicKey(key), { programId: TOKEN_PROGRAM_ID }).then((r) => {
      if (!on) return;
      const byMint: Record<string, number> = {};
      for (const a of r.value) { const i = a.account.data.parsed?.info; if (i?.mint) byMint[i.mint] = (byMint[i.mint] ?? 0) + (i.tokenAmount?.uiAmount ?? 0); }
      const out: Record<string, number> = {};
      for (const [sym, mint] of Object.entries(MINTS)) out[sym] = byMint[mint] ?? 0;
      setBal(out);
    }).catch(() => {});
    const start = () => { load(); t = setInterval(load, 60_000); };
    const vis = () => { if (document.hidden) { clearInterval(t); t = undefined; } else if (!t) start(); };
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", vis);
    return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [key, connection]);
  return bal;
}
