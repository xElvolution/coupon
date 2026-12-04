# Security fixes on `pro` (audit: coupon-sec/SECURITY-AUDIT.md, pro section)

`pro` is rebased onto `security` (b1e5ec8). Its perps changes (monotonic Pyth prints, session
checks, `can_receive` liquidation payout, prefunded-PDA-safe `create_pda`, bounded params,
dividend mint binding) are kept. Where both branches dropped stale TP/SL orders, the position epoch
is used; orders placed before epochs existed fall back to security's open-time rule. Instruction
tags after the merge: 15 set_dividend_mint, 16 update_trail, 17 prune_order, 18 edit_order.

| Sev | Finding | Fix | Regression |
| --- | --- | --- | --- |
| Critical | `pro_common::spot_price` trusted any token account with the right mint and owner, so a fake 1 unit reserve plus permissionless `poke` walked the lend risk price up | `pool_reserves` requires the pool's associated token accounts; `check_trade_slice` uses it too | unit `spot_price_rejects_a_reserve_that_is_not_the_pools_ata`; devnet: poke and borrow with a fake $1M reserve rejected (error 1) |
| High | Lending priced from pool spot only | Per market oracle account (`set_oracle`, ix 15): the xStock Pyth feed, coupon cap (bps of the stock price), max age, max confidence, pool depth cap. Coupon price = min(pool, risk price, cap); the risk price itself is clamped to the cap, the share price to [stock - cap, stock]; the whole market borrows against at most `depth_bps` of the coupon pool's USDC. No fresh, fully verified Pyth price: nothing is priced (errors 52-56) | unit `pyth_reader_checks_owner_feed_age_confidence_and_verification`, `coupon_and_share_prices_stay_inside_the_pyth_bounds` (200 hourly pumps never pass the cap), `depth_cap_limits_the_whole_market`; devnet: another stock's Pyth account rejected, cap tightened under the pool refuses a borrow that fit |
| Medium | Desk TWAP / recurring slices filled at the keeper's `min_out` | Fill reads the coupon_lend market (owner, PDA and vault market checked, poked within 1 h) and refuses any slice more than 3% worse than its Pyth bounded risk price, whatever `min_out` says. Limit fills: floor rounds up, minimum fill 1% of the order | unit `keeper_slices_cannot_fill_far_from_the_reference`; devnet: front run +8%, keeper slice with min_out 1 refused (11), slices fill after the back run |
| Medium | Perps `update_trail` accepted any print inside max age | `check_monotonic` in `update_trail`, `execute_order`, trailing `place_order` and `edit_order`; `update_trail` marks the market's last print (market is writable) | LiteSVM `trailing_mark_only_moves_on_the_newest_print` (36 perps tests pass); devnet perps orders e2e rerun |
| Low | Keeper / alerts cron secret compared with `!==` | `cronAuthorized` (constant time `secretEquals`) | `test/cron-auth.test.ts`, including a scan that no API route compares the authorization header directly |
| Low | lend lender init used `lamports() == 0` | `is_uninit` | covered by the lender deposit in the e2e |

Devnet note: Pyth stopped pushing the xStock feeds on devnet about 67 days ago and Hermes now needs
an API key, so the devnet lend build (`--features devnet`) allows a max age up to 200 days and the
markets are set to 150 days. Mainnet builds cap max age at 300 s (setup uses 120 s). SPYx and QQQx
have no devnet Pyth account, so borrowing there is off on devnet.

Known limit: the desk's slice reference is the lend risk price, which follows the pool by at most
10% an hour. A TWAP that moves a thin pool more than 3% in total within an hour waits for the
reference or for arbitrage, by design (refuse rather than overpay).
