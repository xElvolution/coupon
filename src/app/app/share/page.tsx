"use client";
import ComingNext from "@/components/app/ComingNext";

export default function SharePage() {
  return (
    <ComingNext
      kicker="Shares"
      title="Own the stock,"
      accent="below spot."
      sub="Every split xStock leaves a principal share: the stock without its next year of dividends. Shares trade at a discount that pays you back as a fixed return at maturity."
      features={[
        { t: "Fixed term notes", d: "Buy a principal share at its discount and hold to maturity for a known return in stock, priced live from the pool.", icon: "M4 7h16v12H4zM8 7V5h8v2" },
        { t: "Share yield curve", d: "Implied yield for every xStock and maturity, side by side, from the pool price and the mainnet multiplier.", icon: "M3 17l5-5 4 4 8-8" },
        { t: "Share collateral", d: "Use principal shares as margin for perps and as collateral to borrow USDC.", icon: "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" },
      ]}
      steps={[
        "Split an xStock into its principal share and its dividend coupon, or buy the share directly from the pool.",
        "The share redeems for the full xStock at maturity, so its discount today is your fixed return.",
        "Shares will plug into perps margin and borrowing as those programs list them.",
      ]}
      rails={[
        { name: "Split into share and coupon", state: "live", href: "/app/split" },
        { name: "Share and coupon pools", state: "live", href: "/app/trade" },
        { name: "Yield curve view", state: "next" },
        { name: "Shares as margin", state: "next" },
      ]}
      live={{ title: "Trade principal shares", body: "Share pools are live on devnet from the Trade page.", href: "/app/trade", cta: "Trade shares" }}
    />
  );
}
