"use client";

import { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useConnection } from "@/lib/wallet";
import { FloorClient, type FloorConfig, type FloorCoverState, type FloorSeries } from "@/lib/floor/sdk";
import { readScaledMultiplier } from "@/lib/vault/sdk";

export type FloorLive = {
  config: FloorConfig | null;
  series: FloorSeries[];
  /** USDC in the reserve, USD */
  reserve: number | null;
  /** most the reserve could owe across every open cover, USD (config.outstanding) */
  outstanding: number | null;
  covers: FloorCoverState[];
  /** effective multiplier per series mint (1e12 fixed point), read the way the program reads it */
  mult: Record<string, bigint>;
  at: number;
};

const EMPTY: FloorLive = { config: null, series: [], reserve: null, outstanding: null, covers: [], mult: {}, at: 0 };

/** Live Dividend Floor state from chain: config totals, series terms, reserve, and the owner's covers. */
export function useFloor(owner: PublicKey | null) {
  const { connection } = useConnection();
  const [data, setData] = useState<FloorLive>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    const fl = new FloorClient();
    try {
      const [config, series, vaultAcc, covers] = await Promise.all([
        fl.readConfig(connection),
        fl.readSeries(connection),
        connection.getAccountInfo(fl.vault, "confirmed"),
        owner ? fl.readCovers(connection, owner) : Promise.resolve([] as FloorCoverState[]),
      ]);
      const mints = series.map((s) => s.xMint);
      const infos = mints.length ? await connection.getMultipleAccountsInfo(mints, "confirmed") : [];
      const now = Date.now() / 1000;
      const mult: Record<string, bigint> = {};
      infos.forEach((a, i) => {
        const m = a ? readScaledMultiplier(a.data as Buffer, now) : null;
        if (m && m > 0) mult[mints[i].toBase58()] = BigInt(Math.trunc(m * 1e12));
      });
      const reserve = vaultAcc && vaultAcc.data.length >= 72 ? Number(vaultAcc.data.readBigUInt64LE(64)) / 1e6 : null;
      setData({ config, series, reserve, outstanding: config ? Number(config.outstanding) / 1e6 : null, covers: covers.sort((a, b) => b.start - a.start), mult, at: Date.now() });
      setError(null);
    } catch (e) {
      console.warn("floor read failed", e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [connection, owner]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 20_000);
    return () => clearInterval(t);
  }, [refresh]);
  return { data, loading, error, refresh };
}
