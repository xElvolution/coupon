// coupon_lend and coupon_desk deployment for the app's network (devnet today). Mainnet has none yet,
// so every pro surface reads PRO and shows its unavailable state when it is null.
import devnet from "./deployment.devnet.json";
import { NETWORK } from "../network";
import type { ProDeployment } from "./sdk";

export type ProDeploymentFull = ProDeployment & {
  alts: Record<string, string>;
  rate: { baseBps: number; slopeBps: number; jumpBps: number; kinkBps: number };
  risk: { ltvBps: number; liqBps: number; bonusBps: number };
};

function load(): ProDeploymentFull | null {
  const env = process.env.NEXT_PUBLIC_COUPON_PRO_DEPLOYMENT;
  if (env) {
    try { return JSON.parse(env) as ProDeploymentFull; } catch { /* fall through */ }
  }
  return NETWORK === "devnet" ? (devnet as ProDeploymentFull) : null;
}
export const PRO: ProDeploymentFull | null = load();
