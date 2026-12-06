# @optiq/engine

The pure rules engine, shared by live strategy shards and backtests. If live and backtest ran
different code, backtest results would mean nothing, so there is exactly one engine.

## What it does

| File                      | Owns                                                                                   |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `evaluate.ts`             | `evaluate(definition, state, market) -> { state, intents }`: the one decision function |
| `commands.ts`             | Start, pause, resume, stop, emergency exit and the rest of the lifecycle               |
| `lifecycle.ts`            | The instance state machine: every allowed move is one row in `TRANSITIONS`             |
| `fills.ts`                | Applying fills and rejections, the partial-fill policy, expiry settlement              |
| `triggers.ts`, `exits.ts` | Adjustment triggers, and exits in precedence order                                     |
| `orders.ts`, `strikes.ts` | Order requests with idempotency keys; expiry and strike resolution                     |
| `compile.ts`              | Wake-up levels for the shard's trigger index (a hint only; evaluate re-checks)         |
| `index-check.ts`          | The index step of validation (does this index list the expiry and strike?)             |

The strategy definition schema and the logic validator live in `@optiq/shared` (`strategy/`), so
the web app validates with the same code.

## Rules it enforces

- One evaluation does at most one thing: an entry, an exit, or one adjustment.
- Nothing happens outside the session. Stale or missing prices never act: they raise one alert.
- Risk exits (max loss, stop loss) beat every adjustment rule. While paused or waiting for
  recovery only risk exits fire.
- A rule fires once per crossing (armed latch), respects its cooldown and max runs, and the
  highest priority wins when several fire together.
- One order batch at a time. A rejected leg is retried once; if that fails too, the legs not
  yet filled are cancelled and the instance moves to Recovery required ("Needs your help").
- Every intent and leg order has a deterministic idempotency key, so a restart that replays the
  same input produces the same keys, never new orders.
- Stop closes every open leg; Emergency exit also cancels unfilled legs. On stale prices the
  exit waits for the first fresh price instead of filling at an old one.

## What it must never do

- Touch a database, the network, timers, randomness or the system clock. `tests/hard-rules.test.ts`
  checks this. Time and prices are inputs.
- Run user-supplied code. Strategies are validated JSON from fixed menus.
- Know any index. Lot sizes, expiries and strikes come from the `MarketView`.

## Not decided yet (placeholders)

- P&L for exits and triggers is before charges; the ledger (Phase 3 PR B) adds charges.
- Days to expiry are calendar days. Delta-based strikes and triggers wait for a Greeks source.
- Expiry settlement uses the closing spot as an estimate of the exchange settlement price.

## How to test

`pnpm test` from the repo root. `src/testing.ts` has a synthetic index and a broker that fills
at the quote. Property tests (fast-check) cover no duplicate adjustments, risk exit always wins,
the lot cap, stale data and determinism.
