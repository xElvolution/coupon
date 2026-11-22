"use client";
import ComingNext from "@/components/app/ComingNext";

export default function ReferralsPage() {
  return (
    <ComingNext
      kicker="Referrals"
      title="Bring a friend,"
      accent="share the fees."
      sub="Referral codes recorded on-chain at your friend's first trade, with a share of the fees they pay sent to you in USDC."
      features={[
        { t: "On-chain codes", d: "Your code is an account in the program, so attribution is public and cannot be edited later.", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" },
        { t: "Fee share in USDC", d: "A cut of perps and pool fees paid by the people you invite, claimable any time.", icon: "M12 3v18M5 8h11a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h11" },
        { t: "Discount for friends", d: "Invited traders pay a lower fee on their first month of trading.", icon: "M20 12v9H4v-9M2 7h20v5H2zM12 22V7" },
      ]}
      steps={[
        "Create your code from a connected wallet.",
        "Share your link. The code is written to your friend's first perps or pool trade.",
        "Fees accrue to your referral account and you claim them in USDC.",
      ]}
      rails={[
        { name: "coupon_perps fees", state: "live", href: "/app/perps" },
        { name: "Referral accounts", state: "next" },
      ]}
    />
  );
}
