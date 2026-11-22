"use client";
import ComingNext from "@/components/app/ComingNext";
import { usePerpsState } from "@/components/perps/usePerps";

export default function EarnPage() {
  const { data } = usePerpsState(8000);
  const pool = data?.pool;
  return (
    <ComingNext
      kicker="Earn"
      title="Put idle USDC"
      accent="to work."
      sub="One place for every yield Coupon produces: dividend coupons, perps fees and prediction market liquidity, each with its source on-chain."
      features={[
        { t: "Coupon income vaults", d: "Deposit an xStock, keep the share, and roll its dividend coupon into USDC automatically every payout.", icon: "M12 3v18M5 8h11a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h11" },
        { t: "Perps house pool", d: "Back the other side of every Coupon perp and earn trading and liquidation fees. Live now on the perps page.", icon: "M4 18l5-6 4 3 7-9" },
        { t: "Prediction liquidity", d: "Add liquidity to pm-AMM pools for dividend and price markets and withdraw your share as they settle.", icon: "M12 3a9 9 0 1 0 9 9M12 7v5l3 3" },
      ]}
      steps={[
        "Pick a strategy and see where its yield comes from: coupon payouts, perps fees or pm-AMM fees.",
        "Deposit USDC or an xStock. You receive a Token-2022 receipt you can withdraw any time the strategy allows.",
        "Yield accrues on-chain. The page shows the transactions that paid it, not a projected rate.",
      ]}
      rails={[
        { name: "Coupon vault (split and coupons)", state: "live", href: "/app/split" },
        { name: "coupon_perps LP pool", state: "live", href: "/app/perps" },
        { name: "pm-AMM liquidity", state: "live", href: "/app/predictions" },
        { name: "Auto roll vaults", state: "next" },
      ]}
      live={{
        title: "Perps liquidity pool",
        body: "Deposit test USDC into the coupon_perps pool from the Liquidity pool tab on the perps page.",
        href: "/app/perps",
        cta: "Open the pool",
        stats: pool ? [["Pool value", `$${Math.round(pool.nav).toLocaleString()}`], ["LP share price", pool.sharePrice.toFixed(4)]] : undefined,
      }}
    />
  );
}
