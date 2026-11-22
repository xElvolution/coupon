# Coupon perps

`program/programs/coupon_perps` is a native Rust Solana program for USDC margined
perpetuals on Solana xStocks (NVDAx, SPYx, TSLAx, AAPLx, QQQx, MSFTx, GOOGLx, METAx,
AMZNx). Status: tested locally on LiteSVM and a local validator. Not deployed to devnet yet
(the deploy needs about 2 to 3 devnet SOL on the deployer key, and live Pyth updates need
a Hermes API key).

## Design

- Isolated margin per position, up to 20x per market (`max_lev`), open interest cap per side.
- Price: a Pyth `PriceUpdateV2` account owned by the Pyth receiver
  (`rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`), Full verification only. Prices older than
  `max_age` or with confidence above `max_conf` bps are rejected for opens and collateral
  withdrawals. Fills are at mid plus or minus confidence (worse side for the taker).
  Closes, liquidations and take profit / stop loss ignore the confidence cap so a position
  can always be exited.
- Funding: skew based. Each hour the heavier side pays the lighter side
  `fund_bps_hour * (L - S) / (L + S)` of notional, accrued into per side indexes.
- Dividends: xStocks pass dividends through a growing share multiplier. When the multiplier
  rises (`book_dividend`, keeper or admin only, max 10% per step, must increase) the
  dividend is credited to longs and charged to shorts through the same funding indexes, so a
  long perp tracks holding the xStock including its dividend.
- Liquidation when equity falls below `maint` bps of notional; the liquidator gets
  `liq_fee`, the rest goes back to the owner, any shortfall is absorbed by the LP pool.
- Orders: limit, take profit and stop loss are on chain order accounts with escrowed
  collateral and fee; any keeper can execute them once the trigger is reached.
- LP pool: USDC deposits mint LP shares at NAV, where
  NAV = vault - trader collateral - order escrow - unrealized trader PnL. Withdrawals keep a
  reserve of collateral + escrow + positive trader PnL + 10% of open interest.

Instructions: 0 init_config, 1 add_market, 2 set_params, 3 deposit_lp, 4 withdraw_lp,
5 open, 6 close, 7 add_collateral, 8 remove_collateral, 9 liquidate, 10 place_order,
11 cancel_order, 12 execute_order, 13 update_funding, 14 book_dividend.
Errors 100 to 110: StalePrice, WideConfidence, Leverage, OpenInterest, NotLiquidatable,
NotTriggered, Liquidatable, PoolLiquidity, Paused, BadOrder, UnverifiedPrice.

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

## Devnet (pending)

1. Fund the deployer with about 3 devnet SOL and deploy `coupon_perps.so`.
2. Set `PYTH_API_KEY`; the keeper then posts real Pyth updates through the receiver.
3. Run setup for devnet against the devnet Coupon USDC and set
   `NEXT_PUBLIC_PERPS_CLUSTER=devnet`.
