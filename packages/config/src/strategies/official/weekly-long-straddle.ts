// Official strategy: weekly long straddle. PLACEHOLDER VALUES, marked `unapproved`.
// The owner has not given parameters yet (decision register rows 1 to 4). These are starting
// points from common options practice, approved only as placeholders in the Phase 4 plan. They
// are not tested and not advice. It has no adjustment rules. Needs weekly contracts.
import type { ConfigStrategy } from '../test-strategy';

export const WEEKLY_LONG_STRADDLE: ConfigStrategy = {
  code: 'official-weekly-long-straddle',
  version: 1,
  status: 'unapproved',
  availability: 'everyone',
  definition: {
    schemaVersion: 1,
    name: 'Weekly long straddle',
    description:
      'Buys the at-the-money call and put on the nearest weekly expiry, 2 to 4 days before it, and closes by 15:00 the day before expiry. No adjustments.',
    legs: [
      {
        id: 'CE',
        side: 'buy',
        optionType: 'CE',
        lots: 1,
        expiry: { kind: 'nearest_weekly' },
        strike: { method: 'atm', otmSteps: 0 },
      },
      {
        id: 'PE',
        side: 'buy',
        optionType: 'PE',
        lots: 1,
        expiry: { kind: 'nearest_weekly' },
        strike: { method: 'atm', otmSteps: 0 },
      },
    ],
    entry: { time: '09:30', days: { kind: 'days_to_expiry', min: 2, max: 4 } },
    exits: {
      // Loss of 30% of the premium paid; profit of 30% of it.
      stopLoss: { kind: 'premium_pct', bps: 3_000 },
      profitTarget: { kind: 'premium_pct', bps: 3_000 },
      daysToExpiryExit: { days: 1, time: '15:00' },
    },
    defaultMode: 'automatic',
    adjustments: [],
  },
};
