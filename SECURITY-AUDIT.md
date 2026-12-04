# COUPON security audit

Branch `security`, cut from `origin/main` at f8668c1. Prepared for Elvolution before the public launch.

Scope: every on-chain program under `program/programs/` (coupon_perps, coupon_vault and its
Token-2022 transfer hook, coupon_market, coupon_predict, coupon_floor, coupon_faucet, the shared
`coupon_common` crate), the Next.js app (API routes, headers, secrets, wallet flows), and a
read-only review of the feature branches `pools`, `pro`, `settle`, `profile` and `studio`.

Severity scale: Critical (direct theft of pooled funds by anyone), High (theft or loss under
realistic conditions, or a privileged role that can take funds), Medium (griefing, value leak,
or a bounded loss), Low (hardening), Info.

## Summary

| Severity | Found on main | Fixed on this branch | Open on main | Found on other branches |
| --- | --- | --- | --- | --- |
| Critical | 1 | 1 | 0 | 3 (term, pro_common, studio floor v2) |
| High | 8 | 7 | 1 (F-1 coupon_floor, being rewritten on `studio`) | 3 |
| Medium | 8 | 7 | 1 (M-6 init front-run, deploy procedure) | 6 |
| Low / Info | 12 | 4 | 8 (operational, listed below) | 16 |

Test results on this branch:

- `cd program && cargo test`: all crates green, including the new market and vault unit tests.
- `cd program/tests-perps && cargo test` (LiteSVM against the built `coupon_perps.so`): 24 passed,
  8 of them new regression tests.
- `bun test test`: 24 passed (includes the new `test/security.test.ts`).
- `bunx tsc --noEmit`: clean. `bun run build`: succeeds.
- `bun run lint` cannot run: ESLint is not installed in the repo (see L-11).
- Production client bundle scanned after build: no API keys, RPC keys, keeper secrets or key
  arrays.

The program fixes only take effect after the programs are rebuilt and redeployed. Nothing was
deployed or pushed.

## Findings on main, fixed on this branch

### C-1 Critical: coupon_market trade pays out of a substituted reserve (fixed)
`trade` and `init_pool` accepted any token account owned by the pool PDA with the right mint as
`pool_d` / `pool_u`. An attacker could create a second account owned by the pool (Token-2022
lets anyone open an account for any owner), seed it with 1 unit, pass it as the reserve, get a
wildly skewed constant-product quote, and be paid from the real reserve passed in the other
slot. That drains every pool.
Fix: `check_reserves` requires `pool_d == ata(pool, mint)` and `pool_u == ata(pool, usdc)`
(`program/programs/coupon_market/src/lib.rs`, `reserve_keys_ok`). The app already uses the ATAs,
so no client change is needed.
Tests: `substituted_reserve_is_rejected`, `ata_matches_the_associated_token_program`,
`why_the_reserve_check_matters` (coupon_market unit tests).

### H-1 High: vault transfer hook trusts a forged source (fixed)
The hook `execute` accepted any account as the source. Another Token-2022 mint whose hook points
at coupon_vault, or a direct call, could pass a victim's position and wipe their accrued income.
Fix: `hook_source_ok` requires the source to be a d-token account of this mint with the
TransferHookAccount `transferring` flag set, which only Token-2022 sets during a real transfer.
Tests: `hook_accepts_a_real_d_transfer`, `hook_rejects_a_source_of_another_mint`,
`hook_rejects_a_direct_call_outside_a_transfer` (coupon_vault unit tests).

### H-2 High: an owner can block their own liquidation (fixed)
`liquidate` paid the remainder to the owner's USDC account and required it to be valid. Closing
it, freezing it or turning on MemoTransfer made every liquidation fail, so bad debt fell on LPs.
Fix: the owner account is no longer required. If it cannot receive (`can_receive` in
`coupon_common`), the remainder stays as margin in the emptied position, withdrawable with
`remove_collateral`.
Test: `owner_cannot_block_liquidation_by_closing_their_usdc_account`.

### H-3 High: Pyth print selection (fixed)
Pyth pull updates are permissionless, so any trader can post any verified print inside
`max_age`. Without ordering, a trader could open or close on an older, better print, or a
liquidator could use an older, worse one.
Fix: `check_monotonic` requires `publish_time >= market.last_price_ts` on open, close,
remove_collateral, liquidate, execute_order and the LP NAV read.
Test: `older_pyth_print_is_rejected_after_a_newer_one`.

### H-4 High: keeper can inflate dividends (fixed for bound markets)
`book_dividend` let the keeper raise the multiplier by up to 10% per call, any number of times,
crediting longs from shorts and LPs. A compromised keeper could drain the pool in minutes.
Fix: new admin instruction `set_dividend_mint` (ix 15) binds a market to its xStock mint; on a
bound market the booked multiplier can never exceed the mint's own ScaledUiAmount multiplier.
Remaining: devnet markets stay unbound because the keeper reads mainnet mints. Every mainnet
market must be bound at creation.
Test: `bound_market_books_no_more_than_the_mint_multiplier`.

### H-5 High: stale take profit or stop loss fires on a new position (fixed)
An order left from a closed position stayed live and could close a later position of the same
owner, market and side at an unintended price.
Fix: `execute_order` drops a TP/SL when the position is empty or opened after the order was
created (`pos.opened_ts > o.created`), refunding rent.
Test: `old_take_profit_does_not_fire_on_a_new_position`.
Note: the `pro` branch solves the same problem with a position epoch, which is stronger. Keep
the epoch on merge; this check remains useful for v1 orders without an epoch.

### M-1 Medium: pre-funded PDA denial of service (fixed)
`create_account` fails if the address already holds lamports, so anyone could send 1 lamport to
a user's future position, drip or vault-position PDA and block it forever.
Fix: `coupon_common::create_pda` tops up, then `allocate` + `assign` when the address is
pre-funded, and refuses only initialized accounts (`is_uninit`). Applied in perps, vault
(`open_pos`, hook, `settle`), faucet and market.
Test: `prefunded_position_address_cannot_block_opening`.

### M-2 Medium: LP share inflation, perps and market (fixed)
A first depositor could mint 1 share, donate to the vault and round later depositors to zero.
Fix: perps requires a first LP deposit of at least `MIN_LP_SUPPLY` (1 LP) and never lets supply
fall below it except to zero. coupon_market locks `MIN_LP_LOCKED` (1,000) on `init_pool` and
`remove_liquidity` keeps it.
Test: `lp_supply_cannot_be_walked_down_to_dust`.

### M-3 Medium: Weekend Guard free option (fixed)
Stock perps paused liquidations while the US cash session was closed but still allowed opens,
limit-open fills and margin withdrawal, which is a free option against LPs over the weekend gap.
Fix: `check_session` makes equity markets close only outside the session (open, LIMIT_OPEN
fills, remove_collateral on open positions return `HoursClosed` 111).
Test: `stock_perps_are_reduce_only_outside_the_us_session`.

### M-4 Medium: unbounded risk parameters (fixed)
`set_params` and `add_market` accepted any values. A typo or compromised admin could set
maintenance above initial margin (instant liquidation of everyone), a funding rate that
overflows and freezes markets, or a zero OI cap.
Fix: `validate_params` and `validate_leverage` (open fee at most 1%, liq fee at most 5% and at
most maint, maint 0.1% to 20%, maint x leverage below 100%, max_age 5 to 300 s, confidence cap
at most 5%, funding at most 1%/h, leverage 1 to 50). Error `BadParams` 112.
Test: `risk_params_are_bounded`.

### M-5 Medium: take profit filled across a wide confidence band (fixed)
TPs ignored the confidence cap, so a TP could fill on a print with a huge band at the trader's
favour. Stop losses still ignore it so exits always work; TP and limit orders respect it.

### L-1 Low: rounding toward the trader (fixed)
Short PnL rounded the buy-back cost down and funding used truncating division. `side_pnl` now
rounds the short's cost up and `funding_owed` floors (`div_euclid`), both in favour of the pool.

### L-2 Low: vault x account not pinned (fixed)
`position` and `claim` accepted any vault-owned x account. `check_vault_x` requires
`ata(auth, x)`.

### App fixes
| Id | Severity | Issue | Fix |
| --- | --- | --- | --- |
| A-1 | High | `/api/perps/rpc` was an open RPC proxy using the paid RPC key: unlimited calls, any method, unfiltered `getProgramAccounts` | 300 req/min per IP, 64 KB body cap, batch at most 20, `getProgramAccounts` needs filters and is capped at 30/min |
| A-2 | High | `/api/perps/faucet` and `/api/predict/gas` could be drained by a script | faucet 3/h per IP; gas 3 per 6 h per IP plus a global 300/day cap |
| A-3 | Medium | no security headers | `next.config.ts`: CSP (`frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`), X-Frame-Options DENY, nosniff, Referrer-Policy, HSTS 2 years, Permissions-Policy (camera self only), COOP |
| A-4 | Medium | upstream errors returned verbatim could leak RPC keys in URLs | `safeError` scrubs `api-key=`, `user:pass@` and `/v2/<key>` |
| A-5 | Low | keeper secret compared with `!==` (timing) | `secretEquals` with `timingSafeEqual` |
| A-6 | Low | `/api/jup` passed unvalidated params upstream | base58 mint and wallet checks, integer amount, slippage 1 to 5000 bps, rate limit |

Test: `test/security.test.ts` (rate limiter window, error scrubbing, constant-time compare,
header set).

Verified with no change needed: no secrets in git history; `.env*` and `.keys/` are ignored;
server-only modules (keeper keys, RPC key) are not imported into client components; the
production client bundle contains no keys; wallet sends go through `sendPolling` with
`skipPreflight: false`, so every transaction is simulated by the RPC before it is sent, and the
wallet adapters simulate again on signing.

## Findings on main, not fixed here

### F-1 High (Critical once funded): coupon_floor trust and solvency
File: `program/programs/coupon_floor/src/lib.rs`. Not edited here to avoid conflicting with the
rewrite on `studio`.
- `pay_shortfall` (L190) is admin only and the admin supplies the actual dividend (`actual`,
  L203). Cover holders depend entirely on the admin, and the admin can pay any amount up to the
  vault. It also has no maturity check and does not check that `user_usdc` belongs to `p.owner`,
  so the payout can go to any account.
- `buy_floor` (L164) only compares the vault to the cover being bought, not the sum of all open
  covers, so the reserve can be sold many times over.
- `floor_micro`, `shares` and `maturity` are user chosen with only a 5% minimum fee (L29, L120),
  so buyers can pick floors far above the expected dividend (adverse selection).
- Local `create_pda` (L106) has the pre-fund DoS from M-1.
Fix: the `studio` branch rewrite (reviewed below) addresses the first, second and fourth points
partly; the pricing point is still open there.

### M-6 Medium: init front-running in every program
`init_config` in each program is first caller wins. Between deploy and init, anyone can
initialize with their own admin. Fix: deploy and init in one transaction from the deploy script,
or require the signer to be the program's upgrade authority (read the ProgramData account).

### Low / Info, open
- L-3: vault `bump` admin instruction moves the multiplier for testing. Feature gate it out of
  mainnet builds.
- L-4: vault `m_final` is frozen at the first read after maturity; document or read at a fixed
  timestamp.
- L-5: coupon_faucet must never be deployed to mainnet.
- L-6: perps, vault and floor use Token-2022 for USDC. Mainnet USDC is a legacy SPL Token mint.
  This is a mainnet blocker: the programs need SPL Token support (or a wrapped stable).
- I-1: weekends are already covered by Pyth staleness; US market holidays are not modelled by
  `us_cash_open`. Add a holiday table or treat a stale feed as closed.
- I-2: rate limits are per server instance. On Vercel add firewall rules (per-IP limits on
  `/api/perps/rpc`, `/api/perps/faucet`, `/api/predict/gas`, `/api/jup`).
- I-3: CSP is limited to the directives that cannot break wallets. A full CSP with nonces for
  `script-src` and an explicit `connect-src` list should follow.
- L-11: ESLint is not installed, so `bun run lint` fails. Add `eslint` and `eslint-config-next`.

## Other branches: issues for their builders

These worktrees were read only. Each item gives file:line and the fix.

### pools (`/workspace/coupon-pools`)

| Sev | Where | Issue | Fix |
| --- | --- | --- | --- |
| Critical | `program/programs/coupon_term/src/lib.rs:360-362` (trade) and `:253-255` (init_pool) | reserves `pool_d`, `pool_u`, `pool_x` checked only by owner and mint, same drain as C-1 | require `ata(pool, mint)` for each reserve, or store the reserve keys in the pool at init and compare |
| High | `coupon_term/src/lib.rs:296` set_terms | keeper sets `face` with no per-update bound or delay, which reprices the pool instantly | cap the change per update (for example 5%), add a minimum interval, or derive face from the mint multiplier |
| Medium | `coupon_farm/src/lib.rs:403` sweep, `:348-352` | permissionless sweep plus `undistributed` credited to the first staker: stake just before a sweep, take the rewards, leave | stream rewards over a period (rate x time) or require a minimum stake age before rewards accrue |
| Medium | `coupon_earn/src/lib.rs:384, 390, 404, 500` | `harvest` is permissionless and zaps with `min_out = 1` and `min_lp = 1`, so it can be sandwiched | keeper only, with a min_out from a bounded slippage of the pool spot or oracle |
| Medium | `coupon_earn/src/lib.rs` deposit/withdraw | share price excludes pending farm rewards, so a deposit right before harvest captures them | harvest (or accrue pending rewards into NAV) inside deposit and withdraw |
| Low | `coupon_farm/src/lib.rs:313`, `coupon_earn/src/lib.rs:435` | `lamports() == 0` init check, pre-fund DoS | use `coupon_common::is_uninit` and the new `create_pda` from this branch |
| Low | `coupon_farm/src/lib.rs:285-286` init_farm, `coupon_earn/src/lib.rs:304-306` Core::new | vaults checked by owner and mint, not as ATAs | require `ata(vault_auth, mint)` |
| Low | `coupon_earn/src/lib.rs:394-404` zap | uses full idle balances, absorbing anyone's dust or donations into the zap | track expected balances and zap only harvested amounts |
| Low | `coupon_earn/src/lib.rs:520` | a closed or frozen fee recipient account blocks harvest | skip the fee or accrue it when the recipient cannot receive (`can_receive`) |
| Low | `coupon_farm` | `source` tags on sweeps are self reported | treat as display only, or restrict sweep to the keeper |
| Info | `coupon_earn` market CPI | after C-1 the market requires the pool ATAs as reserves; the earn CPI must pass them | confirm the account lists in the earn CPI builder use `ata(pool, mint)` |
| Low | `src/app/api/keeper/route.ts` | compares the bearer secret with `!==` and runs term and farm steps with the admin key | use `secretEquals` from `src/lib/security.ts`; use a separate keeper key with only keeper powers |

### pro (`/workspace/coupon-pro`)

| Sev | Where | Issue | Fix |
| --- | --- | --- | --- |
| Critical | `program/pro/pro_common/src/lib.rs:84-91` spot_price; used by `coupon_lend` poke `:909` | reserves checked only by owner and mint. A fake 1-unit reserve gives a huge spot; permissionless `poke` plus `step_price` walks the risk price up 10% per hour until the lend pool can be borrowed dry | require `res_tok == ata(pool, mint)` and `res_usdc == ata(pool, usdc)` in `spot_price` (`pro_common` already has `ata`) |
| High | `coupon_lend` pricing | even with real reserves, a constant-product spot is manipulable with flash liquidity or thin pools | anchor to Pyth (the xStock feeds), use the pool only as a bounded secondary, cap borrow per market by pool depth |
| Medium | `program/pro/coupon_desk/src/lib.rs:412-415` fill | sliced (recurring, TWAP) orders with no limit price are keeper only but filled at whatever `min_out` the keeper passes, so the fill can be sandwiched or the keeper can pass 1 | enforce an on-chain slippage bound per slice (for example max bps from Pyth or from the prior fill), or require a limit price |
| Low | `coupon_desk` fill | limit orders can be filled by anyone in many tiny slices | confirm `price_floor` rounds up (in the owner's favour) and set a minimum fill size |
| Low | `coupon_lend/src/lib.rs:503` | `lamports() == 0` init check | `is_uninit` plus the new `create_pda` |
| Medium | `program/programs/coupon_perps` `update_trail` | uses any print in `max_age` with no ordering, so the high water mark can be set from a cherry-picked print | apply this branch's `check_monotonic` (publish_time at least `last_price_ts`) in `update_trail` and `execute_order` |
| Info | `coupon_perps` diff (+334 lines) | will conflict with this branch in `execute_order`, `liquidate`, `close`, `place_order` and `create_pda` | merge `security` first, then rebase `pro` on it; keep the epoch logic and the monotonic, session and `can_receive` checks |
| Low | `src/app/api/pro/keeper/route.ts:17` | bearer secret compared with `!==` | `secretEquals` |

The pro perps additions otherwise look sound: trailing stops never move backwards, sibling
cancellation checks owner, market, side, kind and PDA, and `prune_order` only closes orders
whose position is empty or replaced.

### settle (`/workspace/coupon-settle`)

| Sev | Where | Issue | Fix |
| --- | --- | --- | --- |
| High | `src/lib/predict/oracle.ts` `dexSettlement` (fallback) | settles a market from the last 1-minute GeckoTerminal close of the two deepest USDC pools with only $5k of reserves. A trader can move a thin pool at the end minute and settle in their favour; the close can also be up to 60 minutes old | settle from Pyth only; if a fallback is kept, require much deeper pools, a TWAP over 15 to 30 minutes, agreement between pools within a set band, a maximum age, and otherwise delay or void the market |
| Low | `src/app/api/predict/keeper/route.ts:18` | bearer secret compared with `!==` | `secretEquals` |
| Info | `scripts/predict-keeper-daemon.sh` | resolver key read from `.keys/resolver.json` on the box | keep the file mode 600, move to a hardware or managed key for mainnet |

The route correctly refuses to run without `CRON_SECRET` and checks that the resolver key
matches the on-chain resolver.

### profile (`/workspace/coupon-profile`)

No security issues found. Photos are checked for `image/*` and size, re-encoded through a canvas
to JPEG, and kept in localStorage only; nothing is uploaded. Info: validate the stored picture
string is `preset:<id>` or `data:image/jpeg` before rendering it. The camera needs
`Permissions-Policy: camera=(self)`, which this branch already sets.

### studio (`/workspace/coupon-studio`), coupon_floor v2 (uncommitted, reviewed as of now)

The rewrite fixes the trust problems of F-1: the dividend comes from the xStock mint's
multiplier rise, settlement is permissionless and pays only the cover owner (`check_ta` against
`cv.owner`), and `outstanding` tracks the maximum payout of every open cover with
`withdraw_excess` held above it. Remaining:

| Sev | Where | Issue | Fix |
| --- | --- | --- | --- |
| Critical | `program/programs/coupon_floor/src/lib.rs:459` buy_cover, `:540-555` settle, `MIN_TERM` `:63`, `min_fee` `:279` | "no rise by maturity pays the full floor" plus a 1 hour minimum term and a 5% minimum fee: buy a cover maturing in 1 hour between dividends, pay 5%, collect 100% of the floor. Repeat until the reserve is gone. Same for a floor set far above a declared dividend | price covers on chain: per-series maximum floor and a fee rate set by the admin from the declared dividend; only pay the no-dividend case if maturity is after the series' expected ex-date plus a grace period; minimum term covering the next ex-date |
| Medium | settle | any multiplier rise (for example a split or a corporate action) counts as a dividend | cap the per-event rise accepted as a dividend, or have the keeper attest the event type within bounds |
| Low | `:320-322` local `create_pda` | pre-fund DoS (M-1) | use `coupon_common::create_pda` from this branch (the crate is already a dependency) |
| Low | `post_price` | keeper-attested share price, bounded by `max_move_bps` but rebased freely after 7 days | read the Pyth feed for the share price instead, or narrow the rebase window |

## Before mainnet: external audit and remaining work

1. A professional audit of all programs, including the new ones on the other branches
   (farm, earn, term, lend, desk, floor v2, the pro perps orders), after the fixes above land.
2. SPL Token (legacy) USDC support in perps, vault, floor and market (L-6).
3. Deploy and initialize atomically, or gate init on the upgrade authority (M-6).
4. Admin, keeper and resolver keys in a multisig or managed signer, with separate keys per role
   and a rotation plan; upgrade authority in a multisig with a timelock.
5. Bind every perps market to its xStock mint (`set_dividend_mint`) at creation (H-4).
6. Feature gate the vault `bump` instruction; never deploy coupon_faucet (L-3, L-5).
7. Edge rate limits (Vercel firewall or WAF) on the public API routes; a full CSP with nonces.
8. ESLint in the repo and in CI.
9. Fuzzing of the perps math (funding, PnL, liquidation thresholds) and of the market and term
   AMMs, plus invariant tests (vault balance at least collateral + escrow + LP NAV).
10. Economic review: floor pricing, term `face` bounds, lend price source, farm reward
    streaming, Weekend Guard holiday calendar.
11. Monitoring and alerts on keeper actions, oracle staleness and vault balance invariants, and
    a pause runbook.
