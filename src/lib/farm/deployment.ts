import type { FarmDeployment } from "./sdk";
import devnet from "./deployment.devnet.json";
import { NETWORK } from "../network";
/** farms and Earn vaults exist on devnet only for now */
export const FARM_DEPLOYMENT: FarmDeployment | null = NETWORK === "devnet" ? (devnet as FarmDeployment) : null;
