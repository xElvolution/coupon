import { PublicKey } from "@solana/web3.js";
import { NETWORK, solscanAddrUrl, solscanTxUrl } from "../network";

/** per network pm-AMM values; mainnet collateral is real USDC and there is no faucet */
const NETS = {
  devnet: { rpc: "https://api.devnet.solana.com", usdcMint: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ", faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet" },
  localnet: { rpc: "https://api.devnet.solana.com", usdcMint: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ", faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet" },
  "mainnet-beta": { rpc: "https://api.mainnet-beta.solana.com", usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", faucetUrl: "" },
}[NETWORK];

/** pm-AMM by PREDICT: one Anchor program, same id on devnet and mainnet. Coupon runs on devnet. */
export const PM_AMM = {
  cluster: NETWORK,
  rpc: process.env.NEXT_PUBLIC_PREDICT_RPC || NETS.rpc,
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  /** mUSDC, the pm-AMM devnet collateral (6 dp) */
  usdcMint: new PublicKey(NETS.usdcMint),
  faucetUrl: NETS.faucetUrl,
  /** Coupon Resolver: creates every Coupon market (so it is their authority) and settles them from Pyth or the xStock multiplier */
  resolver: new PublicKey("CKhG6skXC8ezBGMKWnpK4Dfn2Qx1mdAkEGVSqKuZ91u3"),
  /** Market account size of the current layout */
  marketSize: 443,
};

export const solscanTx = (sig: string) => solscanTxUrl(sig);
export const solscanAddr = (a: string) => solscanAddrUrl(a);
