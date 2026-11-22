import { PublicKey } from "@solana/web3.js";

/** pm-AMM by PREDICT: one Anchor program, same id on devnet and mainnet. Coupon runs on devnet. */
export const PM_AMM = {
  cluster: "devnet" as const,
  rpc: process.env.NEXT_PUBLIC_PREDICT_RPC || "https://api.devnet.solana.com",
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  /** mUSDC, the pm-AMM devnet collateral (6 dp) */
  usdcMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
  faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet",
  /** Coupon Resolver: creates every Coupon market (so it is their authority) and settles them from Pyth or the xStock multiplier */
  resolver: new PublicKey("CKhG6skXC8ezBGMKWnpK4Dfn2Qx1mdAkEGVSqKuZ91u3"),
  /** Market account size of the current layout */
  marketSize: 443,
};

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;
export const solscanAddr = (a: string) => `https://solscan.io/account/${a}?cluster=devnet`;
