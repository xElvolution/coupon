"use client";
import ComingNext from "@/components/app/ComingNext";

export default function BorrowPage() {
  return (
    <ComingNext
      kicker="Borrow"
      title="Borrow USDC"
      accent="against your stocks."
      sub="Keep your xStocks and their dividends, unlock USDC. Loans are priced by Pyth and the dividend each xStock pays goes toward the interest."
      features={[
        { t: "Dividends repay interest", d: "When Backed raises an xStock multiplier, the extra shares count toward your loan before anything else.", icon: "M12 3v18M5 8h11a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h11" },
        { t: "Pyth priced health", d: "The same oracle checks as coupon_perps: fresh, fully verified updates with a confidence cap.", icon: "M4 18l5-6 4 3 7-9" },
        { t: "Soft liquidations", d: "Positions shrink step by step through the share pool instead of being closed all at once.", icon: "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" },
      ]}
      steps={[
        "Deposit xStocks or principal shares as collateral.",
        "Borrow test USDC up to a loan to value set per stock. Interest accrues per second.",
        "Each dividend booked on mainnet pays down interest. Repay any time to unlock your shares.",
      ]}
      rails={[
        { name: "Pyth oracle checks (coupon_perps)", state: "live", href: "/app/perps" },
        { name: "Dividend booking keeper", state: "live", href: "/app/perps" },
        { name: "Lending program", state: "next" },
      ]}
    />
  );
}
