import type { Deployment } from "./sdk";
import devnet from "./deployment.devnet.json";
import mainnet from "./deployment.mainnet-beta.json";
import { NETWORK, RPC_URL as NET_RPC, explorerAddrUrl, explorerTxUrl } from "../network";

/**
 * Which coupon_vault deployment the app talks to. Defaults to the committed devnet deployment.
 * NEXT_PUBLIC_COUPON_DEPLOYMENT (inline JSON) overrides it, for a local validator or a redeploy.
 */
function load(): Deployment | null {
  const env = process.env.NEXT_PUBLIC_COUPON_DEPLOYMENT;
  if (env) {
    try {
      return JSON.parse(env) as Deployment;
    } catch {
      /* fall through */
    }
  }
  return ((NETWORK === "mainnet-beta" ? mainnet : devnet) as unknown as Deployment | null) ?? null;
}
// test only markets (the short maturity SPYx market) exist to exercise a code path; the app hides them
const raw = load();
/** every market, including test only ones (server side keeper) */
export const DEPLOYMENT_ALL: Deployment | null = raw;
export const DEPLOYMENT: Deployment | null = raw ? { ...raw, markets: raw.markets.filter((m) => !m.testOnly) } : null;
export const RPC_URL = NET_RPC;
export const explorerTx = (sig: string) => explorerTxUrl(sig);
export const explorerAddr = (a: string) => explorerAddrUrl(a);
