# Coupon time to payout pricing

A dividend coupon (`d` token) collects the dividends of one xStock until the coupon's maturity. Its fair
value today is the payouts it still collects, discounted for the wait:

    price = face / (1 + r)^t

`face` = expected USDC per coupon still to be paid before maturity, `t` = years to the value weighted
payout date, `r` = the yield the market asks. Further out = cheaper; the price converges to `face` as
the payout date nears, like a bond converging to par.

## What existed before

* `coupon_market` (inside `coupon_vault`) is a plain constant product pool (x*y=k). Its price has no
  notion of time: a coupon 300 days from its payout and one 3 days away trade on the same curve.
* `server-data.ts` quotes `fair = xPrice x trailing 12 month yield`, with bid/ask at flat discounts.
  No discounting by time to payout.
* So the app showed no "pays in" date or implied yield, and the d pools can drift far from the
  discounted payouts (on devnet today the AAPL-D/USDC pool trades at about $0.97 against $0.63 of
  projected payouts, an implied yield of about -63% over 160 days).

## What was built

* **`coupon_term` program** (devnet `9ySvwUnaS63yth22GucnB4fLYzr9KsAqugxP7SioeNG7`), a new program so the
  shared `coupon_vault` / `coupon_market` deployment is untouched. One pool per coupon (PDA
  `["tpool", d_mint]`) holding coupons and USDC, LP token, 0.30% fee kept in the pool.
* **Curve**: the rate anchored logit curve used by Notional and Pendle, in 1e18 fixed point (exp/ln
  implemented in integer math for SBF):
  * `p = pt / (pt + usdc)` with `pt = coupons x face` (the coupons' value at payout)
  * `scalar = scalarRoot x YEAR / t`
  * `exchangeRate(p) = ln(p / (1 - p)) / scalar + anchor`, where `anchor` is solved each trade so the
    rate at the current proportion equals `e^(lnImpliedRate x t / YEAR)`; this keeps the implied rate
    continuous over time, so prices drift toward face without trades
  * trade price = `face / exchangeRate` at the post trade proportion; after each trade
    `lnImpliedRate = ln(exchangeRate) x YEAR / t` is stored
  * guards: proportion <= 0.96, exchange rate >= 1 (never priced above face)
* **Terms** (`face`, value weighted `payoutTs`, `nextTs`) are projected from each stock's own dividend
  history (cadence and size, up to maturity) in `src/lib/term/core.ts` and posted on chain by the
  keeper (`set_terms`, rate kept continuous, bounded: at least 6 h apart, face within ±5% per update
  or -60% after a payout date, payout moved at most 30 days; see `docs/pools-security.md`). Reserves must
  be the pool's own associated token accounts. `claim_income` (permissionless) claims the dividends
  earned by the coupons the pool holds; LPs receive them pro rata on remove.
* **Instructions**: init_config, init_pool, sell, buy (exact out), add, remove, set_terms,
  claim_income, set_keeper.
* **App**: `/app/coupons` (every coupon: price, pays in, implied yield) and `/app/coupons/[symbol]`
  (convergence chart, payout schedule, Buy = lock yield, Sell early = cash out at a discount, add /
  remove liquidity, activity). "Pays in X days · Implied yield Y%" also shows on the d pool rows and
  detail (with the constant product pool's own implied yield), the convert desk coupon details, the
  asset page, the split page and portfolio coupon lines. Implied yield is always derived from a
  trading price: `(face / price)^(1/t) - 1`.
* **Keeper**: `/api/keeper` (daily cron) runs `runTermKeeper`: claims income once a payout date
  passes and reposts terms when the projection drifts > 0.5% or the payout date moves > 1 day.

## Worked example (LiteSVM fork test, `program/tests-term`)

Face 0.78 USDC per coupon, implied 8%, scalarRoot 20, pool seeded with 1,000 coupons and 700 USDC.
Selling one coupon at different times to payout (after the 0.30% fee), against the closed form
`0.78 / 1.08^(t/365) x 0.997`:

| days to payout | sell 1 coupon | closed form |
|---|---|---|
| 270 | 0.734569 | 0.734624 |
| 150 | 0.753416 | 0.753449 |
| 90 | 0.763022 | 0.763042 |
| 30 | 0.772748 | 0.772756 |
| 7 | 0.776511 | 0.776513 |
| 1 | 0.777495 | 0.777496 |

Flow moves the rate: selling 50 coupons paid 37.5930 USDC and moved the implied yield 8.000% to
8.545%; buying 10 coupons 30 days later cost 7.6180 USDC and moved it to 8.434%. After a dividend bump
the pool claimed 1,049,222,266 raw xStock of income and an LP received it on remove.

Tests: 4 fork tests (worked example, rate continuity and flow, LP reserves + fees + income, guards)
and 3 math unit tests, all passing.

## Devnet proofs (`docs/term-proofs.devnet.json`)

Seven pools (SPY, MSFT, QQQ, AAPL, META, GOOGL, NVDA coupons) seeded at an 8% discount rate;
TSLA and AMZN have no dividend projected before maturity, so they have no pool. On the AAPL pool:
sell 2 coupons (8.00% -> 8.52%), buy 1 (-> 8.26%), add, claim income, remove 50%, keeper set_terms.
Quoted amounts from the app's float mirror matched the chain to the micro USDC.
