"use client";
import Link from "next/link";
import { PageHead } from "@/components/app/ui";
import { PushButton } from "@/components/alerts/DividendAlerts";
import { useAlertRules } from "@/components/alerts/useAlerts";

const PLANNED = [
  ["Weekly perps PnL", "Ranked by ROE on devnet test USDC, so size does not win by itself."],
  ["Dividend season", "Most coupon income earned across the ex-dates of the month."],
  ["Prediction streaks", "Longest run of correct calls on the Predict markets."],
] as const;

const RULES = [
  ["Free to enter", "Seasons run on devnet test funds from the faucet. No deposit, no entry fee."],
  ["One wallet, one entry", "Scores come from on-chain fills and settled PnL, read straight from the programs."],
  ["Fair marks", "Every perps fill is priced from Pyth, so no one can win by pushing a thin pool."],
  ["Clear finish", "Each season has a fixed start and end time, and the final table is kept on its page."],
] as const;

export default function CompetitionsPage() {
  const { has, add, remove } = useAlertRules();
  const on = !!has("competitions");
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 pb-28 pt-4 sm:gap-6 sm:px-6 sm:pt-8">
      <PageHead kicker="Competitions" title="Trading competitions," accent="coming soon" sub="Seasons with a leaderboard, clear rules and prizes. Get a note the day the first one opens." />
      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <span className="text-[13px] leading-snug text-dim"><span className="block text-[15px] font-semibold text-ink">Notify me</span>{on ? "You will get a note when the first competition opens." : "One note when the first competition opens, nothing else."}</span>
        <div className="flex items-center gap-2">
          <button data-tap="competitions-notify" aria-pressed={on} onClick={() => (on ? remove("competitions") : add({ id: "competitions", kind: "competitions" }))} className={`h-11 min-w-[120px] rounded-full px-5 text-[14px] font-semibold ${on ? "bg-lime text-[#121a02]" : "bg-ink text-bg hover:opacity-90"}`}>{on ? "Notifying" : "Notify me"}</button>
          <PushButton compact />
        </div>
      </div>
      <div className="card p-4 sm:p-6">
        <div className="mb-2 text-[14px] font-semibold text-ink">What we are planning</div>
        <ul className="space-y-2.5">
          {PLANNED.map(([t, d]) => <li key={t} className="text-[13px] leading-snug"><span className="block font-semibold text-ink">{t}</span><span className="text-dim">{d}</span></li>)}
        </ul>
        <Link href="/app/leaderboard" className="mt-4 inline-block text-[13px] text-lime hover:underline">See the leaderboard today ›</Link>
      </div>
      <div className="card p-4 sm:p-6">
        <div className="mb-2 text-[14px] font-semibold text-ink">How seasons will work</div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {RULES.map(([t, d]) => <li key={t} className="rounded-xl bg-surface-2 p-3 text-[13px] leading-snug"><span className="block font-semibold text-ink">{t}</span><span className="text-dim">{d}</span></li>)}
        </ul>
      </div>
    </div>
  );
}
