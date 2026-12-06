// Official strategy: 45 DTE positional. PLACEHOLDER VALUES, marked `unapproved`.
// The owner has not given parameters yet (decision register rows 1 to 4). These are starting
// points from common options practice, approved only as placeholders in the Phase 4 plan. They
// are not tested and not advice. Distances use % of spot because the engine has no delta yet.
import type { ConfigStrategy } from '../test-strategy';

export const POSITIONAL_45DTE: ConfigStrategy = {
  code: 'official-45dte-positional',
  version: 1,
  status: 'unapproved',
  availability: 'everyone',
  definition: {
    schemaVersion: 1,
    name: '45 DTE positional',
    description:
      'Sells a call and a put about 4% out of the money on the monthly expiry 40 to 50 days away, and manages the position until 21 days before expiry.',
    legs: [
      {
        id: 'CE',
        side: 'sell',
        optionType: 'CE',
        lots: 1,
        expiry: { kind: 'monthly_dte', minDays: 40, maxDays: 50 },
        strike: { method: 'otm_pct', bps: 400 },
      },
      {
        id: 'PE',
        side: 'sell',
        optionType: 'PE',
        lots: 1,
        expiry: { kind: 'monthly_dte', minDays: 40, maxDays: 50 },
        strike: { method: 'otm_pct', bps: 400 },
      },
    ],
    entry: { time: '09:30', days: { kind: 'days_to_expiry', min: 40, max: 50 } },
    exits: {
      // Loss of 2x the premium collected; profit of half of it.
      stopLoss: { kind: 'premium_pct', bps: 20_000 },
      profitTarget: { kind: 'premium_pct', bps: 5_000 },
      daysToExpiryExit: { days: 21, time: '09:30' },
    },
    defaultMode: 'approval',
    adjustments: [
      {
        id: 'rollPut',
        name: 'Call premium doubled: roll the put closer',
        enabled: true,
        priority: 1,
        cooldownMinutes: 60,
        maxRuns: 2,
        trigger: { kind: 'premium_multiple', legId: 'CE', multiplePct: 200 },
        action: { kind: 'roll_leg', legId: 'PE' },
      },
      {
        id: 'rollCall',
        name: 'Put premium doubled: roll the call closer',
        enabled: true,
        priority: 2,
        cooldownMinutes: 60,
        maxRuns: 2,
        trigger: { kind: 'premium_multiple', legId: 'PE', multiplePct: 200 },
        action: { kind: 'roll_leg', legId: 'CE' },
      },
    ],
  },
};
