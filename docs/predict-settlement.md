# Predict settlement: why markets sat on "Settling", and the fix

Checked on Fri Dec 4 2026, 09:30 WAT, against the Coupon Resolver `CKhG6skXC8ezBGMKWnpK4Dfn2Qx1mdAkEGVSqKuZ91u3`
(authority of every Coupon market on the pm-AMM program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, devnet).

## Root cause, in plain words

Four price markets ended between Nov 24 and Nov 27 and were never settled. Three things stacked up:

1. **The resolver waited for a Pyth price that could never arrive.** A price market only settled on the
   first Pyth print at or after its end time. The resolver had two ways to read Pyth: Hermes, which now
   answers `401 unauthorized` without an API key (no `PYTH_API_KEY` is set anywhere), and the Pyth push
   accounts on Solana mainnet, accepted only within 120 s of the end. The xStock push accounts stopped
   updating (SPYx, NVDAx and TSLAx last published Nov 11, AAPLx Nov 16, MSFTx Sep 12), so every check
   returned "no print" and the keeper logged `waiting for a Pyth print` and moved on, forever.
   The pm-AMM program does not read an oracle itself: `resolve_market` is authority only, so the
   settlement rule lives entirely in our keeper.
2. **Nothing ran the resolver.** `scripts/predict-keeper.ts resolve|watch` was a manual command. The only
   Vercel cron (`/api/keeper`) runs the dividend vault keeper, not Predict, and no box loop was running.
   Even with a good price, nobody would have sent the transaction.
3. **The UI had no end state for "ended but unresolved".** `statusOf` returned `awaiting` for any ended,
   unresolved market and the cards printed "settling" with no reason, no ETA and no limit.

Permissions were fine (the resolver key matches the market authority) and there was no program bug.

## Every Predict market

Source: `scripts/predict-markets.json` (seed list), `src/lib/predict/registry.devnet.json`, and the onchain
registry (all program accounts with `authority = Coupon Resolver`, 443 byte layout). Times in UTC.

| Market | Question | End | State before | Why not settled | State now |
|---|---|---|---|---|---|
| `GobnBjDGDVpa1wuyBsEKCrriSVbXsUC8tmw767KtXNn6` | TSLAx above $350 | Nov 24 21:00 | ended, unresolved | stale Pyth push (last Nov 11), no Hermes key, no keeper run | **Settled YES** at $384.72 |
| `6VhgWGjVfFamkqS2eVHjVV5wKEQWmgQJ34gkvYwWoj59` | NVDAx above $130 | Nov 25 21:00 | ended, unresolved | same | **Settled YES** at $149.32 |
| `AYPZhMifGBKjpdwxbe4bwxiyQwTDwsSbiXs6K9J7UZzx` | AAPLx above $350 | Nov 26 21:00 | ended, unresolved | same (push last Nov 16) | **Settled YES** at $358.14 |
| `BfVZoewmS6ojpP9P47nQh9898YGTDzHeZsK9TR78dWLS` | SPYx above $700 | Nov 27 21:00 | ended, unresolved | same | **Settled YES** at $735.35 |
| `AanqpH8HVrQd5uEKrREtFJKYnNSwenaxJzdNc9X3HzP5` | SPYx pays a dividend by Nov 22 05:40 | Nov 22 | settled NO (Nov 22) | n/a | settled NO |
| `GKv7u5WHhPaqumTQJkQHV8Hxp9kR8HtwSPgDM7hGRqC8` | AAPLx pays a dividend by Nov 22 05:49 | Nov 22 | settled NO (Nov 22) | n/a | settled NO |
| `1cV3BwchMbUg65hRRLTEviAWFRzARz5G4CEAwfiX6a9` | MSFTx above $500 | Dec 4 21:00 | live | not ended | live, keeper settles it at the end |
| `GaWYh6UojpHQK78yS8kSzZrTi13tto8zZziSyiemgF8U` | NVDAx dividend by Dec 31 | Dec 31 23:00 | live | not ended | live |
| `7TzCG3kECjiWZsZxvYyXaJieQoqNhkqqWs2XBxGmrxf3` | GOOGLx dividend by Dec 20 | Dec 20 23:00 | live | not ended | live |
| `6f57dcMav8QPYDt1SFFpgYvwd29U8aNvsSYi8F88SYCQ` | QQQx dividend by Dec 31 | Dec 31 23:00 | live | not ended | live |
| `2dWLFxG4ouzK7USW7TtXdxefDxN5KJ6cZtPhipzEkAJ8` | METAx dividend by Dec 24 | Dec 24 23:00 | live | not ended | live |
| `4iy89PiVECDvr3KQWwtfYKaT19R3Aytezyef1NZ4S8hB` | SPYx dividend by Dec 31 | Dec 31 23:00 | live | not ended | live |
| `4atFJ1m4G4AdvwaCbs5umdRUvki5FgjvBMSkX8cYcNwu` | SPYx above $730 | Dec 4 21:00 | new (rollover) | | live |
| `8YquBg8yXTqRT87dP3aAPTD1ktEtPYkTuYuVPBqaiHfP` | NVDAx above $145 | Dec 4 21:00 | new (rollover) | | live |
| `BPsoFsghkxmJujLMGxdAMg53618WfYJkyA1rz4RYwmSP` | AAPLx above $345 | Dec 4 21:00 | new (rollover) | | live |
| `CATzxvm3rbkjHHGGCgGei91PAWqiCPQbZNdTCnbuNXqY` | TSLAx above $415 | Dec 4 21:00 | new (rollover) | | live |

The dividend markets already settled correctly: they read the xStock Token-2022 multiplier on mainnet,
which is always available. Only price markets were stuck.

## The fix

### Settlement rule (src/lib/predict/settle.ts, oracle.ts)

For a price market that ended at `T`:

1. **Pyth first.** The first Pyth print with publish time at or after `T` (Hermes when `PYTH_API_KEY` is
   set, or the mainnet push account if it published within 120 s of `T`). If one exists it always wins.
2. **Grace.** For 15 min after `T` the keeper only retries Pyth.
3. **Fallback, manipulation resistant, never a fake.** Only when Pyth has nothing, the keeper may settle on
   a **30 min TWAP ending at `T`** of real xStock trades on Solana mainnet:
   - only USDC pools with at least **$150k of reserves** (the three deepest are read), never thin pools;
   - per pool, a time weighted average of 1 minute closes over the 30 minutes before `T` (quiet minutes
     carry the last price; nothing at or after `T` is used);
   - each pool needs at least **10 traded minutes** in the window and a last trade **no older than 10 min**
     before `T`;
   - at least **two** pools must qualify and agree **within 2%**; the result is their median;
   - the TWAP must be at least **1% away from the strike**. Closer than that, it waits for Pyth.
   Moving a 30 min TWAP across two $150k+ pools means holding the price off market for half an hour in
   both pools, which is far more costly than any devnet market payout. A one minute spike moves it by
   1/30 of the spike, and the 1% strike margin and the 2% agreement check catch what is left.
4. **Otherwise wait and alert.** If neither exists the market stays unresolved, the keeper retries every
   5 min and the watchdog raises an alert after 30 min (UI: "Result delayed"). It never settles on a
   guess. The real cure for this case is a Pyth API key (`PYTH_API_KEY`), which gives Hermes signed prints
   at any past timestamp.

Security review note: the first version of this fix used the last 1 minute close in pools with as little
as $5k of reserves. That was movable by a trader and was replaced by the rule above before merge. The four
stuck markets were settled with that first rule on Dec 4; rechecked with the TWAP rule (Dec 4, from the
same pools): SPYx TWAP $733.88 (YES), NVDAx $148.35 (YES), TSLAx $384.10 (YES), the same outcomes. AAPLx
(Nov 26, US Thanksgiving, thin trading) would not qualify under the new rule (no pool had 10 traded
minutes), so today it would have waited for Pyth; its settlement at $358.14 against a $350 strike stands
onchain and is disclosed here.

The side is `YES` when the settlement price is above the strike. Every resolve transaction carries a Memo
instruction (`coupon-resolve:{side, source, value, observedAt, ref}`) signed by the resolver, so the price,
its time and the exact pools are public onchain. The app reads that memo, so settlement data shows up even
for markets that are not in the JSON registry.

The four stuck markets settled 2 to 15 percent above their strikes. Their original rule text named Pyth only; no Pyth print at the end time exists, and the
memo records the fallback source openly. The live MSFTx market and every new market carry the full rule.

Dividend markets are unchanged: the effective ScaledUiAmount multiplier of the real xStock mint on
mainnet at the end versus its value when the market opened.

### Keeper (src/lib/predict/keeper.ts)

One idempotent `tick`:

1. **Resolve** every ended, unresolved resolver market (chain is the source of truth, the JSON registry
   only adds metadata) with the rule above, memo attached.
2. **Reclaim** the resolver's seed liquidity from settled markets: `claim_lp_residuals` then
   `claim_winnings` (withdrawals are closed after resolution, `MarketAlreadyResolved`), so rollovers fund
   themselves.
3. **Rollover** (below).
4. **Watchdog**: any market more than 30 min past its end and unresolved is an `ALERT OVERDUE` line, as is
   resolver SOL under 0.05 or mUSDC under one seed (40).

The Vercel route compares `CRON_SECRET` in constant time (`src/lib/predict/secret.ts`).

Runners:

- **Box loop, every 5 min** (primary): `scripts/predict-keeper-daemon.sh start|stop|status` runs
  `bun scripts/predict-keeper.ts watch`, restarts it if it dies, and writes
  `/workspace/coupon-keeper-logs/predict.log`, `predict-alerts.log` (alerts only) and `last-tick.json`.
  Key: `COUPON_RESOLVER_KEY_FILE` (the resolver key in `.keys/`), never printed.
- **Vercel cron** `/api/predict/keeper`, daily at 21:15 UTC right after the US close (backstop; Hobby
  plans allow daily crons only). Needs `CRON_SECRET` and `COUPON_RESOLVER_KEY` in the Vercel env. Without
  the key it runs dry and still reports overdue markets (HTTP 207 when anything is overdue).
- Manual: `bun scripts/predict-keeper.ts tick | resolve | dry`.

### Rollover schedule

- **Weekly**: one price market per name for SPYx, NVDAx, AAPLx, TSLAx, MSFTx, ending Friday 21:00 UTC
  (22:00 WAT, the US close). If the next Friday close is under 6 h away it rolls to the following week.
- **Daily**: SPYx, every weekday 21:00 UTC (skipped when it is the same time as the weekly).
- Strike: the live xStock price (Jupiter price API, the app's own quote source) rounded to $5
  (to $1 under $100), so each opens near 50/50. Seed 40 mUSDC at 50%.
- Idempotent: a name that already has an unresolved price market ending within an hour of the target is
  skipped. Every creation is logged with its signature.
- Dividend markets stay long dated and are added by hand (`seed` / `add`).

### UI states (src/lib/predict/settle.ts `phaseOf`, src/components/predict)

| State | When | Shown |
|---|---|---|
| Live | more than 1 h to the end | "ends Dec 11" |
| Closing soon | last hour | "closing soon", "Trading closes in about N min" |
| Resolving | ended, under 30 min | reason ("Reading the Pyth print at the end time", then "Checking the 30 min xStock TWAP across deep pools") and "result in about N min" (next 5 min keeper tick) |
| Result delayed | ended, over 30 min, still unresolved | "No valid price yet, the resolver retries in about N min" (and the watchdog has alerted) |
| Settled | resolved | outcome, source, price vs strike, settle tx; winners get **Claim N USDC**; losers see "Your N shares did not win this one" |
| Claimed | this wallet has a `ClaimWinnings` tx on the market | "Claimed N USDC" with the receipt link |

There is no open ended "Settling" anywhere any more.

### Fees

Every USDC leg of a swap pays the 2% pm-AMM fee, split 50% to the protocol DAO and 50% to the market
creator. The creator of every Coupon market is the Coupon Resolver, so its mUSDC account
(`573DG7JQLbUd7yBwTffhju5VpunGzn7insL6HAkG4hre`) receives 1% of every trade. The e2e proof shows two
10 mUSDC buys paying exactly 0.2 mUSDC to it.

## Prod note

Settlement is onchain data on devnet, not a deploy. Production reads the same markets, so prod already
shows the four markets as settled now that the transactions landed. What prod still needs from the
`settle` branch is the new UI states, Claimed, the memo source display and the rollover markets list
(prod lists registry markets only).

## Merge note for the light-ui work

The light-ui branch moves the market page into `src/components/predict/MarketView.tsx`. When merging,
keep their file and apply two edits there: render `<SettlePanel m={m} me={t.owner?.toBase58()} ... />` from
`src/components/predict/SettlePanel.tsx` instead of the inline `SettlePanel`, and use `phaseFor(m, wallet)`
for the header line instead of the `awaiting ... settling` text. In the list page use `phaseFor` for the
card's status text.
