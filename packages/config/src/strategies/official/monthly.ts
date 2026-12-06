// Official monthly strategies added 30 Nov 2026 (amar's ok on the strategy tabs plan).
// PLACEHOLDER VALUES from common options practice, marked `unapproved`: the "enter about 45
// days out, take half the credit, close at 21 days" style. Not tested and not advice. Values
// change in the admin panel from here on; never add a version here.
import type { ExpirySelector, StrategyDefinition } from '@optiq/shared';
import { ATM, beyond, delta, leg, official } from './legs';

const MONTHLY: ExpirySelector = { kind: 'monthly_dte', minDays: 40, maxDays: 50 };
const TIMING: Pick<StrategyDefinition, 'entry'> = {
  entry: { time: '09:30', days: { kind: 'days_to_expiry', min: 40, max: 50 } },
};
const CLOSE_AT_21 = { daysToExpiryExit: { days: 21, time: '09:30' } };

export const MONTHLY_IRON_CONDOR = official('official-monthly-iron-condor', {
  name: 'Monthly iron condor',
  description:
    'Sells a call and a put near 0.16 delta on the monthly expiry 40 to 50 days away, buys a wing 4 strikes beyond each, and closes at 21 days to expiry.',
  legs: [
    leg('CE', 'sell', 'CE', MONTHLY, delta(1_600)),
    leg('PE', 'sell', 'PE', MONTHLY, delta(1_600)),
    leg('CEwing', 'buy', 'CE', MONTHLY, beyond('CE', 4)),
    leg('PEwing', 'buy', 'PE', MONTHLY, beyond('PE', 4)),
  ],
  ...TIMING,
  // Loss of 2x the net credit; profit of half of it.
  exits: {
    stopLoss: { kind: 'premium_pct', bps: 20_000 },
    profitTarget: { kind: 'premium_pct', bps: 5_000 },
    ...CLOSE_AT_21,
  },
  defaultMode: 'automatic',
  adjustments: [],
});

export const MONTHLY_IRON_BUTTERFLY = official('official-monthly-iron-butterfly', {
  name: 'Monthly iron butterfly',
  description:
    'Sells the at-the-money call and put on the monthly expiry 40 to 50 days away, buys a wing 10 strikes beyond each, and closes at 21 days to expiry.',
  legs: [
    leg('CE', 'sell', 'CE', MONTHLY, ATM),
    leg('PE', 'sell', 'PE', MONTHLY, ATM),
    leg('CEwing', 'buy', 'CE', MONTHLY, beyond('CE', 10)),
    leg('PEwing', 'buy', 'PE', MONTHLY, beyond('PE', 10)),
  ],
  ...TIMING,
  // Loss of half the net credit; profit of a quarter of it.
  exits: {
    stopLoss: { kind: 'premium_pct', bps: 5_000 },
    profitTarget: { kind: 'premium_pct', bps: 2_500 },
    ...CLOSE_AT_21,
  },
  defaultMode: 'automatic',
  adjustments: [],
});

export const MONTHLY_BULL_PUT_SPREAD = official('official-monthly-bull-put-spread', {
  name: 'Monthly bull put spread',
  description:
    'Sells a put near 0.30 delta on the monthly expiry 40 to 50 days away and buys a put 4 strikes lower. For a mildly rising or flat index. Closes at 21 days to expiry.',
  legs: [
    leg('PE', 'sell', 'PE', MONTHLY, delta(3_000)),
    leg('PEwing', 'buy', 'PE', MONTHLY, beyond('PE', 4)),
  ],
  ...TIMING,
  exits: {
    stopLoss: { kind: 'premium_pct', bps: 20_000 },
    profitTarget: { kind: 'premium_pct', bps: 5_000 },
    ...CLOSE_AT_21,
  },
  defaultMode: 'automatic',
  adjustments: [],
});

export const MONTHLY_BEAR_CALL_SPREAD = official('official-monthly-bear-call-spread', {
  name: 'Monthly bear call spread',
  description:
    'Sells a call near 0.30 delta on the monthly expiry 40 to 50 days away and buys a call 4 strikes higher. For a mildly falling or flat index. Closes at 21 days to expiry.',
  legs: [
    leg('CE', 'sell', 'CE', MONTHLY, delta(3_000)),
    leg('CEwing', 'buy', 'CE', MONTHLY, beyond('CE', 4)),
  ],
  ...TIMING,
  exits: {
    stopLoss: { kind: 'premium_pct', bps: 20_000 },
    profitTarget: { kind: 'premium_pct', bps: 5_000 },
    ...CLOSE_AT_21,
  },
  defaultMode: 'automatic',
  adjustments: [],
});
