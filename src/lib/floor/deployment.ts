import { FLOOR_PROGRAM } from "./sdk";

/** coupon_floor on the live cluster the app talks to. */
export const FLOOR = {
  programId: FLOOR_PROGRAM,
  cluster: "devnet" as const,
};
