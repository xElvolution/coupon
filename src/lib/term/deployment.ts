import type { TermDeployment } from "./sdk";
import devnet from "./deployment.devnet.json";
import { NETWORK } from "../network";
/** time aware coupon pools exist on devnet only for now */
export const TERM_DEPLOYMENT: TermDeployment | null = NETWORK === "devnet" ? (devnet as TermDeployment) : null;
