/**
 * The one network switch. Every network specific value (RPC, explorer cluster, program ids, mints,
 * Pyth accounts, the faucet) is picked from here, so going live is a single env change:
 *
 *   NEXT_PUBLIC_COUPON_NETWORK=devnet | mainnet-beta | localnet   (default devnet)
 *
 * Per network deployment files sit next to each program config (vault/deployment.<network>.json,
 * perps/registry.<network>.json, predict NETS below). UI copy never reads the network.
 */
export type Network = "devnet" | "mainnet-beta" | "localnet";

const raw = process.env.NEXT_PUBLIC_COUPON_NETWORK;
export const NETWORK: Network = raw === "mainnet-beta" || raw === "mainnet" ? "mainnet-beta" : raw === "localnet" || raw === "local" ? "localnet" : "devnet";
export const IS_MAINNET = NETWORK === "mainnet-beta";
/** free asset claims only exist off mainnet */
export const FAUCET_ENABLED = !IS_MAINNET;

const DEFAULT_RPC: Record<Network, string> = {
  devnet: "https://api.devnet.solana.com",
  "mainnet-beta": "https://api.mainnet-beta.solana.com",
  localnet: "http://127.0.0.1:8899",
};
export const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC || DEFAULT_RPC[NETWORK];
/** Mainnet RPC for Jupiter spot swaps and balances, even when the app cluster is devnet. */
export const MAINNET_RPC_URL = process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC || (NETWORK === "mainnet-beta" ? RPC_URL : "https://solana-rpc.publicnode.com");
export const solscanMainnetTxUrl = (sig: string) => `https://solscan.io/tx/${sig}`;

const query = (rpc: string) => (NETWORK === "mainnet-beta" ? "" : NETWORK === "localnet" ? `?cluster=custom&customUrl=${encodeURIComponent(rpc)}` : "?cluster=devnet");
export const explorerTxUrl = (sig: string, rpc = RPC_URL) => `https://explorer.solana.com/tx/${sig}${query(rpc)}`;
export const explorerAddrUrl = (a: string, rpc = RPC_URL) => `https://explorer.solana.com/address/${a}${query(rpc)}`;
export const solscanTxUrl = (sig: string) => (NETWORK === "localnet" ? explorerTxUrl(sig) : `https://solscan.io/tx/${sig}${query(RPC_URL)}`);
export const solscanAddrUrl = (a: string) => (NETWORK === "localnet" ? explorerAddrUrl(a) : `https://solscan.io/account/${a}${query(RPC_URL)}`);
