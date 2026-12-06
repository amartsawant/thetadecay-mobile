// Live and backtest parity for the layer 2 actions: on the same end-of-day markets, the live
// engine (evaluate plus fills, as a shard runs it) and the backtest replay trade exactly the
// same contracts, sides and quantities, day by day. Values are made up.
import { paperModel, TEST_STRATEGY } from '@optiq/config';
import type { ActionSpec, StrategyDefinition } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { backtestDays, readyState, step } from '../testing';
import { INDEX } from '../testing';
import { dayMarket } from './market';
import { createBacktest } from './run';

const SPOT = 2_400_000;
const WEEK = ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01'];
// Flat on entry day, then two strikes up, so a "spot moves up 2 strikes" rule fires once.
const DAYS = backtestDays(WEEK.map((d, i) => [d, i === 0 ? SPOT : SPOT + 10_000] as const));

const withAction = (action: ActionSpec): StrategyDefinition => ({
  ...TEST_STRATEGY.definition,
  exits: { stopLoss: { kind: 'premium_pct', bps: 30_000 }, expirySquareOff: '15:00' },
  adjustments: [
    {
      id: 'R1',
      name: 'After a rise',
      enabled: true,
      priority: 1,
      cooldownMinutes: 0,
      maxRuns: 1,
      trigger: { kind: 'spot_move', direction: 'up', distance: { unit: 'steps', steps: 2 } },
      action,
    },
  ],
});

const ACTIONS: ActionSpec[] = [
  { kind: 'recenter' },
  { kind: 'shift_sold', direction: 'with_move', steps: 1 },
  { kind: 'add_wings', steps: 4 },
  { kind: 'scale', direction: 'up', lots: 1 },
  { kind: 'roll_expiry' },
];

describe('layer 2 actions trade the same live and in backtests', () => {
  for (const action of ACTIONS) {
    it(action.kind, () => {
      const def = withAction(action);
      const bt = createBacktest(def, {
        index: INDEX,
        exchange: 'NSE',
        capitalPaise: 50_000_000,
        maxLossPaise: 50_000_000,
        lots: 1,
        maxLots: 10,
        withAdjustments: true,
        model: paperModel(),
      });
      let live = readyState(def, { maxLossPaise: 50_000_000, capitalPaise: 50_000_000 });
      const liveTrades: string[] = [];
      for (const day of DAYS) {
        bt.step(day);
        const m = dayMarket(day, INDEX).market;
        for (let pass = 0; pass < 6; pass++) {
          const r = step(def, live, m);
          live = r.state;
          const batch = r.intents.find(
            (i) => i.kind === 'enter' || i.kind === 'adjust' || i.kind === 'exit',
          );
          if (!batch || !('orders' in batch)) break;
          for (const o of batch.orders)
            liveTrades.push(`${day.date} ${o.instrumentKey} ${o.side} ${o.quantity}`);
          if (['completed', 'stopped'].includes(live.status)) break;
        }
        if (['completed', 'stopped'].includes(live.status)) break;
      }
      const result = bt.finish();
      const btTrades = result.fills.map(
        (f) => `${f.date} ${f.instrumentKey} ${f.side} ${f.quantity}`,
      );
      expect(result.trades[0]?.adjustments).toBe(1);
      expect(btTrades).toEqual(liveTrades);
    });
  }
});
