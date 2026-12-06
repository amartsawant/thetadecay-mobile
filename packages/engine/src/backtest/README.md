# Backtest replay (`runBacktest` via `createBacktest`)

Replays imported history through the same `evaluate()` the live shards use, with the same paper fill, charge and margin functions. Pure: no clock, randomness or I/O, so the same days always give the same result. The caller (the backtest worker) reads days from the history store and hands them over one at a time, oldest first.

- **One check a day, at the 15:30 close** (Phase 5 decision 1). `dayMarket()` turns a day into one `MarketView` with every price stamped at the close.
- **Prices**: the day's close; a contract that did not trade uses the settlement price and is counted as estimated (decision 3). A contract with no row is a missing price, so the engine's stale-price rule holds (no action) and the day is counted.
- **Approval** strategies run as automatic: every proposal is approved at the same close (decision 2).
- **Without adjustments**: `withoutAdjustments()` switches every rule off; exits and risk rules still apply.
- **Cycles**: when a cycle ends, a fresh state is entered by the strategy's own entry rule on a later day. Each cycle is one trade.
- **Expiry**: open legs expiring on or before the day settle at intrinsic value against the closing spot, as live.
- **Order batch that cannot finish** closes the cycle at the next prices (`order_failed`).
- The capital and margin check mirrors the shard's; refusals are counted in `refusedForCapital`.

`summarise()` builds the figures (net after charges, win rate, drawdown, adjusted trades). Tests: `backtest.test.ts` (with a fast-check property); live parity: `apps/worker/src/backtest/parity.test.ts`.
