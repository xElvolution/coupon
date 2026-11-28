import { PublicKey } from "@solana/web3.js";
import local from "./registry.local.json";
import devnet from "./registry.devnet.json";
import mainnet from "./registry.mainnet-beta.json";
import { NETWORK } from "../network";
import { PerpsClient } from "./sdk";

export interface PerpsRegistry {
  cluster: "local" | "devnet" | "mainnet-beta";
  rpc: string;
  programId: string;
  usdcMint: string;
  /** who can mint the collateral locally (devnet uses the coupon_faucet) */
  faucet: "local" | "coupon";
  keeper: string;
  deployedAt?: number;
  initSig?: string;
  markets: { symbol: string; market: string; priceAccount: string; feedId: string; mint: string }[];
}

export const PERPS_CLUSTER = (process.env.NEXT_PUBLIC_PERPS_CLUSTER || (NETWORK === "localnet" ? "local" : NETWORK)) as PerpsRegistry["cluster"];
export const PERPS_REG: PerpsRegistry = (PERPS_CLUSTER === "mainnet-beta" ? mainnet : PERPS_CLUSTER === "devnet" ? devnet : local) as PerpsRegistry;
export const PERPS = {
  cluster: PERPS_REG.cluster,
  rpc: process.env.NEXT_PUBLIC_PERPS_RPC || PERPS_REG.rpc,
  programId: new PublicKey(PERPS_REG.programId),
  usdcMint: new PublicKey(PERPS_REG.usdcMint),
  live: PERPS_REG.markets.length > 0,
};
export const perpsClient = new PerpsClient(PERPS.programId);
const sol = (kind: "tx" | "account", v: string) =>
  PERPS.cluster === "local" ? `https://explorer.solana.com/${kind === "tx" ? "tx" : "address"}/${v}?cluster=custom&customUrl=${encodeURIComponent("http://127.0.0.1:8899")}` : `https://solscan.io/${kind}/${v}${PERPS.cluster === "devnet" ? "?cluster=devnet" : ""}`;
export const perpsTx = (sig: string) => sol("tx", sig);
export const perpsAddr = (a: string) => sol("account", a);
