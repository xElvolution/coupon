# Coupon perps

`program/programs/coupon_perps` is a native Rust Solana program for USDC margined
perpetuals on Solana xStocks (NVDAx, SPYx, TSLAx, AAPLx, QQQx, MSFTx, GOOGLx, METAx,
AMZNx) plus crypto markets (SOL). Status: deployed to Solana devnet at
`FBwcLHjTVrhZZkyntCqDAEqe4mq6RrRBhYY3xuWbaLNg`, with the SOL-PERP market live on the real Pyth
SOL/USD receiver account. xStock markets are listed on devnet once their Pyth accounts are kept
fresh there (see Devnet below).

## Design

- Isolated margin per position, up to 20x per market (`max_lev`), open interest cap per side.
- Price: a Pyth `PriceUpdateV2` account owned by the Pyth receiver
  (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`), Full verification only. Prices older than
  `max_age` or with confidence above `max_conf` bps are rejected for opens and collateral
  withdrawals. Fills are at mid plus or minus confidence (worse side for the taker).
  Closes, liquidations and stop losses ignore the confidence cap so a position can always be
  exited; take profits wait for a print inside the cap. Every state change must use a print at
  least as new as the last one the market used (`last_price_ts`), so nobody can pick an older
  verified print from inside the `max_age` window.
- Funding: skew based. Each hour the heavier side pays the lighter side
  `fund_bps_hour * (L - S) / (L + S)` of notional, accrued into per side indexes.
- Dividends: xStocks pass dividends through a growing share multiplier. When the multiplier
  rises (`book_dividend`, keeper or admin only, max 10% per step, must increase, and once a
  market is bound to its xStock mint with `set_dividend_mint`, never above that mint's own
  multiplier) the
  dividend is credited to longs and charged to shorts through the same funding indexes, so a
  long perp tracks holding the xStock including its dividend.
- Liquidation when equity falls below `maint` bps of notional; the liquidator gets
  `liq_fee`, the rest goes back to the owner, any shortfall is absorbed by the LP pool. If the
  owner's USDC account cannot receive (closed, frozen, memo required) the rest stays as margin
  in the empty position and the owner withdraws it with `remove_collateral`.
- Weekend Guard: while the US cash session is closed, stock markets are close only (no opens,
  no limit-open fills, no margin withdrawals from open positions) because liquidations pause.
- Orders: limit, take profit and stop loss are on chain order accounts with escrowed
  collateral and fee; any keeper can execute them once the trigger is reached. A take profit or
  stop loss placed before the position was closed and opened again is dropped, never filled.
- LP pool: USDC deposits mint LP shares at NAV, where
  NAV = vault - trader collateral - order escrow - unrealized trader PnL. Withdrawals keep a
  reserve of collateral + escrow + positive trader PnL + 10% of open interest. LP supply is
  either zero or at least 1 LP (first deposit at least 1 USDC), which blocks share inflation.
- Risk parameters are bounded on chain (fees, maintenance below the initial margin of max
  leverage, `max_age` 5 to 300 s, confidence cap at most 5%, funding at most 1%/h).

Instructions: 0 init_config, 1 add_market, 2 set_params, 3 deposit_lp, 4 withdraw_lp,
5 open, 6 close, 7 add_collateral, 8 remove_collateral, 9 liquidate, 10 place_order,
11 cancel_order, 12 execute_order, 13 update_funding, 14 book_dividend, 15 set_dividend_mint.
Errors 100 to 112: StalePrice, WideConfidence, Leverage, OpenInterest, NotLiquidatable,
NotTriggered, Liquidatable, PoolLiquidity, Paused, BadOrder, UnverifiedPrice, HoursClosed,
BadParams.

## Tests

```
cd program
cargo-build-sbf --manifest-path programs/coupon_perps/Cargo.toml
cd tests-perps && cargo test
```

16 LiteSVM tests (Pyth accounts are written directly with the receiver as owner): PnL and
fee round trip, short with confidence fills, slippage, 20x cap and collateral moves, stale,
wide, unverified and fake owner prices, skew funding, balanced book, dividends, liquidation,
underwater liquidation, limit, cancel, take profit and stop loss, partial close, LP NAV and
reserve, open interest cap.

## Local stack

`program/local-price-feed` is a tiny program loaded at the Pyth receiver address on a local
validator only. It writes Full verified `PriceUpdateV2` accounts, so coupon_perps runs
unchanged. The keeper feeds it real xStock prices from Jupiter every 2 seconds.

```
scripts/perps-local.sh                       # solana-test-validator with both programs
bun scripts/perps-keeper.ts setup            # local USDC, config, 9 markets, seed LP
bun scripts/perps-keeper.ts all              # price feed + liquidations, orders, funding, dividends
NEXT_PUBLIC_PERPS_CLUSTER=local bun run dev  # app; /app/perps has a local USDC faucet
```

Candles on the terminal are real xStock spot candles from GeckoTerminal.

## Devnet

| | |
|---|---|
| Program | `FBwcLHjTVrhZZkyntCqDAEqe4mq6RrRBhYY3xuWbaLNg` (upgrade authority: the Coupon deployer) |
| Collateral | Coupon devnet USDC `AsGSH7q37BC9Zd8P7iUxtka64dv9LimCJVysSeTZE7av` (Token-2022, coupon_faucet) |
| SOL-PERP | market `FwQakgF8aEhCK57ahKuuub9AJq6T9CEw6wLvFSdPyb6C`, Pyth SOL/USD account `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` (Pyth sponsored push feed, Full verification, about every 30 s) |
| LP pool | seeded with 250,000 test USDC |
| Keeper | `7WFRcBsFwAxDKKV9FU5SHUZR5afB3m5ygjTNqbmQ5mwG` |

Prices are the real Pyth receiver accounts; nothing writes to them. `max_age` is 90 s on devnet.
A market is only listed when its Pyth account on devnet is fresh, because LP deposits and
withdrawals value the pool at every listed market's price. Today the xStock accounts on devnet
are stale (Pyth no longer sponsors them), so the xStock markets wait for a Pyth Pro / Hermes key
and a price pusher that posts their updates.

```
PERPS_CLUSTER=devnet bun scripts/perps-keeper.ts setup         # config, every fresh market, LP seed
PERPS_CLUSTER=devnet bun scripts/perps-keeper.ts list NVDAx    # list one more market once its feed is fresh
PERPS_CLUSTER=devnet bun scripts/perps-keeper.ts watch         # liquidations, orders, funding, dividends
PERPS_CLUSTER=devnet bun scripts/perps-e2e.ts                  # end to end check, writes docs/perps-proofs.devnet.json
```

The app reads the devnet registry by default (`NEXT_PUBLIC_PERPS_CLUSTER=local` switches back to
the local stack). On devnet the Get test USDC button mints 10,000 Coupon test USDC through the
coupon_faucet admin (server keys: `COUPON_ADMIN_KEY`, `COUPON_PERPS_ADMIN_KEY`).

Every devnet signature from the end to end check (LP deposit and withdraw, market open and close,
collateral moves, limit, take profit and stop loss filled by the keeper, a cancelled order, a
keeper liquidation, funding) is in `docs/perps-proofs.devnet.json`.
