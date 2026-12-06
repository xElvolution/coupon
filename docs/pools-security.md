# Pools, Farms, Earn and Fixed yield: security fixes

Fixes for the `pools` findings in the December 4 audit (`SECURITY-AUDIT.md` on the `security` branch).
`coupon_farm`, `coupon_earn` and `coupon_term` were upgraded in place on devnet. Their account layouts did
not change size: new fields sit in bytes that were zero padding before, so existing farms, vaults and
pools carry on. `coupon_market` and `coupon_vault` were not touched.

| Program | Id | Upgrade tx |
| --- | --- | --- |
| coupon_farm | `GF92Y5n8YmRNboqhZpr5cLx9gq2516rdZETHP9QAefFP` | `33FAAQ83SzsEQDqsvNAqPibStXXB6f2gQo94ch1WJwRUSUxraaW1Gj5hqGQjET5P9zTKaK46RhJ2eVxeawfK34Qw` |
| coupon_earn | `EoPPTari2qAxrg2EZGDRWMie2UCBzKEKJvJwLM4ZqWpR` | `49M2Dcv5VjUSyd7kNV6s3DHCV46Xqtw9AF1QeYDStWGof94rWX4rgZwNnX8bCpTWirZzLuQqoTV5CnSbMTVLFgF8` |
| coupon_term | `9ySvwUnaS63yth22GucnB4fLYzr9KsAqugxP7SioeNG7` | `4Rd4LYhL1UaYmaXeEEAKnN4pggtqeEkM1HZLhMnS8EkXPvdUTXaWVuazSuL1zkQhQMJZgzrDV2SU1QwoXrSUF9d1` |

## Findings and fixes

| Sev | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| Critical | `coupon_term` trade and init_pool accepted any pool-owned account as a reserve | `check_reserves`: `pool_d`, `pool_u`, `pool_x` must equal `ata(pool, mint)` in init_pool, every trade, and claim_income | `tests-term`: `fake_reserve_accounts_are_rejected`, `fake_reserves_are_rejected_at_init` |
| High | keeper `set_terms` could change face by any amount at any time | updates at least 6 h apart (`TermsTooSoon`, 0x67); face within ±5% per update, down to -60% only once a payout date has passed; payout date moved at most 30 days; next payout never earlier (`TermsStep`, 0x68). The implied rate stays continuous across an update. The keeper (`src/lib/term/keeper.ts` `stepTerms`) walks toward the calendar value inside these bounds | `tests-term`: `keeper_terms_updates_are_bounded_and_spaced`; `test/pools-security.test.ts` (keeper mirror) |
| Medium | farm: stake just before a sweep, take it, leave | rewards stream: a sweep is paid per second over 7 days (`reward_rate`, `period_finish`, Synthetix style). Every stake, unstake and claim first accrues the stream. Revenue released while nobody is staked is restreamed, not handed to the next staker | `tests-farm`: `staking_right_before_a_sweep_cannot_take_it`, `pro_rata_rewards_stream_from_swept_usdc`, `pending_survives_unstake_and_restake`; unit `stake_just_before_a_sweep_earns_only_its_seconds`, `released_while_empty_is_streamed_again` |
| Medium | earn harvest was permissionless with `min_out = 1` (sandwichable) | `harvest(min_lp)`: the admin or the vault's keeper only (`set_keeper`, ix 6). The keeper quotes `min_lp` off chain right before sending (`harvestMinLp`: the zapped USDC at the pool's LP price, less 2%), so a moved pool reverts with `Slippage` | `tests-earn`: `harvest_is_keeper_only_and_bounded_by_min_lp` |
| Medium | earn share price excluded pending rewards | deposits are priced at NAV = staked LP + pending farm USDC + idle USDC (as LP at the pool price); withdraw claims the farm and pays the withdrawer's pro rata share of rewards not yet compounded | `tests-earn`: `deposit_before_harvest_does_not_take_pending_rewards`, `withdraw_pays_rewards_not_yet_compounded` |
| Low | 1 lamport pre-fund blocked PDA creation | `coupon_common::create_pda` from `security` b1e5ec8 (tops up, allocates and assigns a pre-funded address) and `is_uninit` | `prefunded_pool_address_cannot_block_init` (term), `prefunded_stake_address_cannot_block_staking` (farm), `prefunded_position_address_cannot_block_deposit` (earn) |
| Low | vault token accounts checked by owner and mint only | farm vaults must be `ata(farm, mint)`; earn `v_usdc`, `v_mint`, `v_lp` must be `ata(vault, mint)`, and the pool reserves passed to the market CPI must be `ata(pool, mint)` (also covers the Info item) | `farm_vaults_must_be_its_token_accounts` (farm), `vault_accounts_must_be_canonical_and_donations_are_not_zapped` (earn) |
| Low | zap absorbed anyone's dust or donations | the zap uses only the amounts the instruction brought (balances measured before and after), donations stay idle | `vault_accounts_must_be_canonical_and_donations_are_not_zapped` |
| Low | a closed or frozen fee account blocked harvest | the fee is skipped (`fee skipped` log) when `can_receive` fails | `a_fee_account_that_cannot_receive_does_not_block_harvest` |
| Low | sweep `source` tags are self reported | display only: farm APR uses the USDC actually swept and paid, not the tags | n/a |
| Low | `/api/keeper` compared the bearer secret with `!==` and used the admin key for everything | `secretEquals` (constant time, `src/lib/security.ts` from `security`); Earn harvests are signed by `COUPON_KEEPER_KEY` when set, a key the admin registers per vault with `set_keeper` and that can do nothing else | `test/pools-security.test.ts` |

## Tests

- `program/tests-term` (LiteSVM, devnet fixtures): 8 pass. `coupon_term` unit: 3.
- `program/tests-farm`: 7 pass. `coupon_farm` unit: 4.
- `program/tests-earn` (forks the live AAPLx pool and the deployed market): 9 pass. `coupon_earn` unit: 3.
- `coupon_common` unit: 11. `bun test test/pools-security.test.ts`: 8.

Run: `cd program/tests-farm && cargo test`, `cd program/tests-earn && cargo test`,
`cd program/tests-term && CARGO_TARGET_DIR=../tests-farm/target cargo test`.

## Devnet proofs

`docs/security-proofs.devnet.json` (`scripts/security-proofs.ts`): real transactions on the upgraded
programs (a streamed sweep and claim, `set_keeper` to a dedicated keeper key, a deposit at NAV, a keeper
harvest with a quoted `min_lp`, a withdraw that pays uncompounded rewards, a term trade), and attacks
run with `simulateTransaction` against the same live programs, each rejected with the expected error.
