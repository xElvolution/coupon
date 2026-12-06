"use client";
import { useState } from "react";
import { PSheet } from "./kit";

const TOPICS = {
  pools: {
    title: "How liquidity pools work",
    body: [
      ["Provide both sides", "A pool holds a token and USDC. You add both at the current pool price and receive LP tokens for your share of the pool."],
      ["Earn trading fees", "Every swap pays 0.30%. The fee stays inside the pool, so each LP token is backed by a little more token and USDC after every trade. You collect it when you remove liquidity."],
      ["Impermanent loss", "If the price moves, the pool rebalances: you end up with more of the side that fell. Compared with simply holding, that can cost you value. Fees offset it; they do not always cover it."],
      ["Withdraw any time", "Remove part or all of your LP to get your share of both reserves back. Stake LP in a Farm to also earn protocol USDC."],
    ],
  },
  farms: {
    title: "How farms work",
    body: [
      ["Stake LP, earn USDC", "Stake the LP tokens of a pool. Farms pay real protocol revenue in USDC: perps trading and liquidation fees, prediction fees and floor premiums. No new tokens are printed."],
      ["Streamed over 7 days", "Each sweep of revenue is paid out per second over the next 7 days, split across stakers by their share of the farm each second. Staking just before a sweep earns only the seconds you are staked. Claim any time."],
      ["The rate is historical", "The reward rate shown is the USDC actually distributed over the last 30 days against what is staked now. With no distributions, or with nothing staked, the rate is 0.00%."],
      ["Built for what comes next", "Every stake carries a boost weight, so a future governance token, staking and boosts can plug in without moving positions."],
    ],
  },
  earn: {
    title: "How Earn vaults work",
    body: [
      ["One tap", "Deposit USDC or the share token. The vault swaps half, adds liquidity and stakes the LP in the pool's Farm in a single transaction."],
      ["Auto compounding", "The vault keeper calls harvest: it claims the farm's streamed USDC, swaps half, adds liquidity and restakes. It sets a minimum LP from a fresh quote, so a pool moved against it makes the harvest fail instead of compounding at a bad price."],
      ["Shares", "You hold vault shares. New shares are priced at the vault's full value, including rewards earned but not yet compounded, so a deposit right before a harvest cannot take them. APY is realised from harvest history only."],
      ["Withdraw", "Burn shares to unstake, remove liquidity and receive the token and USDC, plus your share of rewards not yet compounded. A performance fee field exists and is 0 today."],
    ],
  },
  coupons: {
    title: "How fixed yield coupons work",
    body: [
      ["A coupon is a future payout", "One coupon collects the dividends of one xStock until its maturity. Its value today is those payouts discounted for the wait: price = expected payouts / (1 + r)^t, with t the years to the payout date and r the yield the market asks."],
      ["Further out is cheaper", "The longer the wait, the bigger the discount. As the payout date nears the price rises toward the full payout, the same way a bond converges to face value."],
      ["Implied yield", "The pool quotes a price; the yield is read back from it: (payouts / price)^(1/t) - 1. Buying locks that yield if the dividends are paid as projected. Selling cashes the payouts out early at that discount."],
      ["Worked example", "AAPL coupon, 0.78 USDC of payouts, 8% yield: 270 days out it trades near 0.7346, 90 days out 0.7630, 30 days out 0.7727, the day before 0.7775. Selling 50 coupons into a 1,000 coupon pool moves the yield from 8.00% to 8.55%; buyers pull it back."],
      ["The curve", "A rate anchored logit curve (as in Pendle and Notional) keeps the implied rate continuous over time, so prices drift toward the payout without trades, and trades move the rate, not just the price. The 0.30% fee and the dividends the pool collects go to LPs."],
      ["Where the payouts come from", "Expected payouts are projected from each stock's own dividend history (cadence and size) up to the coupon's maturity. A keeper refreshes them on chain as dates pass; companies can change dividends."],
    ],
  },
} as const;

export function HowItWorks({ topic, label = "How it works" }: { topic: keyof typeof TOPICS; label?: string }) {
  const [open, setOpen] = useState(false);
  const t = TOPICS[topic];
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={label} className="inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-surface-2 text-[12.5px] font-semibold text-dim hover:text-ink sm:w-auto sm:px-3">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.01" strokeLinecap="round" /></svg><span className="hidden sm:inline">{label}</span>
      </button>
      <PSheet open={open} onClose={() => setOpen(false)} title={t.title}>
        <div className="space-y-3 pb-1">
          {t.body.map(([h, b]) => (
            <div key={h}><div className="text-[14px] font-semibold text-ink">{h}</div><p className="mt-0.5 text-[13px] leading-relaxed text-dim">{b}</p></div>
          ))}
        </div>
        <button onClick={() => setOpen(false)} className="mt-4 h-11 w-full rounded-full bg-surface-3 text-[14px] font-semibold text-ink">Got it</button>
      </PSheet>
    </>
  );
}
