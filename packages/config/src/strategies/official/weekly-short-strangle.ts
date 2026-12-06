// Official strategy: weekly short strangle. PLACEHOLDER VALUES, marked `unapproved`.
// The owner has not given parameters yet (decision register rows 1 to 4). These are starting
// points from common options practice, approved only as placeholders in the Phase 4 plan. They
// are not tested and not advice. Needs an index with weekly contracts (not Bank Nifty today).
import type { ConfigStrategy } from '../test-strategy';

export const WEEKLY_SHORT_STRANGLE: ConfigStrategy = {
  code: 'official-weekly-short-strangle',
  version: 1,
  status: 'unapproved',
  availability: 'everyone',
  definition: {
    schemaVersion: 1,
    name: 'Weekly short strangle',
    description:
      'Sells a call and a put about 1.5% out of the money on the nearest weekly expiry, 3 to 6 days before it, and squares off on expiry day.',
    legs: [
      {
        id: 'CE',
        side: 'sell',
        optionType: 'CE',
        lots: 1,
        expiry: { kind: 'nearest_weekly' },
        strike: { method: 'otm_pct', bps: 150 },
      },
      {
        id: 'PE',
        side: 'sell',
        optionType: 'PE',
        lots: 1,
        expiry: { kind: 'nearest_weekly' },
        strike: { method: 'otm_pct', bps: 150 },
      },
    ],
    entry: { time: '09:30', days: { kind: 'days_to_expiry', min: 3, max: 6 } },
    exits: {
      // Loss equal to the premium collected; profit of half of it.
      stopLoss: { kind: 'premium_pct', bps: 10_000 },
      profitTarget: { kind: 'premium_pct', bps: 5_000 },
      expirySquareOff: '15:00',
    },
    defaultMode: 'approval',
    adjustments: [
      {
        id: 'rollPut',
        name: 'Call premium doubled: roll the put closer',
        enabled: true,
        priority: 1,
        cooldownMinutes: 30,
        maxRuns: 2,
        trigger: { kind: 'premium_multiple', legId: 'CE', multiplePct: 200 },
        action: { kind: 'roll_leg', legId: 'PE' },
      },
      {
        id: 'rollCall',
        name: 'Put premium doubled: roll the call closer',
        enabled: true,
        priority: 2,
        cooldownMinutes: 30,
        maxRuns: 2,
        trigger: { kind: 'premium_multiple', legId: 'PE', multiplePct: 200 },
        action: { kind: 'roll_leg', legId: 'CE' },
      },
    ],
  },
};
