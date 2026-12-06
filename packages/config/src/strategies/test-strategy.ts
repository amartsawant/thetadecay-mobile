// A TEST strategy for development and the automated tests only. It is not one of the three
// official strategies, its values are made up, and it must never be offered to users as a
// ready-made strategy: `availability: 'development'` keeps it out of production builds.
// Official strategy parameters come only from the owner (decision register rows 1 to 4).
import type { StrategyDefinition } from '@optiq/shared';

export type ConfigStrategy = {
  code: string;
  version: number;
  status: 'test' | 'unapproved' | 'approved';
  availability: 'development' | 'everyone';
  /**
   * Who approved this version's values, and when (YYYY-MM-DD). Required for `approved`; a
   * hard-rules test refuses an approved strategy without it. A stored version is frozen, so
   * approving means adding a new version with `status: 'approved'` and this record.
   */
  approval?: { by: string; on: string };
  definition: StrategyDefinition;
};

export const TEST_STRATEGY: ConfigStrategy = {
  code: 'test-short-straddle',
  version: 1,
  status: 'test',
  availability: 'development',
  definition: {
    schemaVersion: 1,
    name: 'Test short straddle (not an official strategy)',
    description:
      'Development only. Sells the at-the-money call and put and rolls the tested side after a move. Values are made up.',
    legs: [
      {
        id: 'CE',
        side: 'sell',
        optionType: 'CE',
        lots: 1,
        expiry: { kind: 'nearest_weekly' },
        strike: { method: 'atm', otmSteps: 0 },
      },
      {
        id: 'PE',
        side: 'sell',
        optionType: 'PE',
        lots: 1,
        expiry: { kind: 'nearest_weekly' },
        strike: { method: 'atm', otmSteps: 0 },
      },
    ],
    entry: { time: '09:30' },
    exits: {
      stopLoss: { kind: 'premium_pct', bps: 3_000 },
      timeExit: '15:15',
      expirySquareOff: '15:00',
    },
    defaultMode: 'automatic',
    adjustments: [
      {
        id: 'rollUp',
        name: 'Roll the call after a rise',
        enabled: true,
        priority: 1,
        cooldownMinutes: 10,
        maxRuns: 3,
        trigger: { kind: 'spot_move', direction: 'up', distance: { unit: 'steps', steps: 2 } },
        action: { kind: 'roll_leg', legId: 'CE' },
      },
      {
        id: 'rollDown',
        name: 'Roll the put after a fall',
        enabled: true,
        priority: 2,
        cooldownMinutes: 10,
        maxRuns: 3,
        trigger: { kind: 'spot_move', direction: 'down', distance: { unit: 'steps', steps: 2 } },
        action: { kind: 'roll_leg', legId: 'PE' },
      },
    ],
  },
};
