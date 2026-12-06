// Official daily (intraday) strategies added 30 Nov 2026 (amar's ok on the strategy tabs plan).
// PLACEHOLDER VALUES from common options practice, marked `unapproved`. Not tested and not
// advice. Each enters in the morning (or on expiry day) and closes everything by 15:15. They
// use the nearest listed expiry of any kind, so they can run on every supported index; the
// expiry-day ones run only when that expiry is today. One day per start, then Start again.
import type { ExpirySelector } from '@optiq/shared';
import { ATM, beyond, delta, leg, official } from './legs';

const NEAREST: ExpirySelector = { kind: 'nth', n: 1 };
const EXPIRY_DAY = { kind: 'days_to_expiry', min: 0, max: 0 } as const;

export const DAILY_920_STRADDLE = official('official-daily-920-straddle', {
  name: '9:20 short straddle',
  description:
    'At 09:20 sells the at-the-money call and put on the nearest expiry. Each leg closes on its own if it rises 25%; whatever is open closes at 15:15.',
  legs: [leg('CE', 'sell', 'CE', NEAREST, ATM), leg('PE', 'sell', 'PE', NEAREST, ATM)],
  entry: { time: '09:20' },
  exits: {
    // The combined stop is the backstop: a loss of half the premium collected.
    stopLoss: { kind: 'premium_pct', bps: 5_000 },
    timeExit: '15:15',
    legExits: [
      { legId: 'CE', stopLossBps: 2_500 },
      { legId: 'PE', stopLossBps: 2_500 },
    ],
  },
  defaultMode: 'automatic',
  adjustments: [],
});

export const DAILY_IRON_BUTTERFLY = official('official-daily-iron-butterfly', {
  name: 'Intraday iron butterfly',
  description:
    'At 09:20 sells the at-the-money call and put on the nearest expiry and buys a wing 6 strikes beyond each. Closes at 15:15.',
  legs: [
    leg('CE', 'sell', 'CE', NEAREST, ATM),
    leg('PE', 'sell', 'PE', NEAREST, ATM),
    leg('CEwing', 'buy', 'CE', NEAREST, beyond('CE', 6)),
    leg('PEwing', 'buy', 'PE', NEAREST, beyond('PE', 6)),
  ],
  entry: { time: '09:20' },
  exits: { stopLoss: { kind: 'premium_pct', bps: 3_000 }, timeExit: '15:15' },
  defaultMode: 'automatic',
  adjustments: [],
});

export const DAILY_920_STRANGLE = official('official-daily-920-strangle', {
  name: '9:20 short strangle',
  description:
    'At 09:20 sells a call and a put near 0.20 delta on the nearest expiry. Takes half the premium as profit, or closes at 15:15.',
  legs: [
    leg('CE', 'sell', 'CE', NEAREST, delta(2_000)),
    leg('PE', 'sell', 'PE', NEAREST, delta(2_000)),
  ],
  entry: { time: '09:20' },
  exits: {
    stopLoss: { kind: 'premium_pct', bps: 5_000 },
    profitTarget: { kind: 'premium_pct', bps: 5_000 },
    timeExit: '15:15',
  },
  defaultMode: 'automatic',
  adjustments: [],
});

export const DAILY_EXPIRY_STRANGLE = official('official-daily-expiry-strangle', {
  name: 'Expiry-day short strangle',
  description:
    'On expiry day only, at 09:30 sells a call and a put near 0.15 delta on the expiring contracts. Each leg closes on its own if it rises 50%; the rest closes at 15:15.',
  legs: [
    leg('CE', 'sell', 'CE', NEAREST, delta(1_500)),
    leg('PE', 'sell', 'PE', NEAREST, delta(1_500)),
  ],
  entry: { time: '09:30', days: EXPIRY_DAY },
  exits: {
    stopLoss: { kind: 'premium_pct', bps: 10_000 },
    timeExit: '15:15',
    legExits: [
      { legId: 'CE', stopLossBps: 5_000 },
      { legId: 'PE', stopLossBps: 5_000 },
    ],
  },
  defaultMode: 'automatic',
  adjustments: [],
});

export const DAILY_EXPIRY_LONG_STRANGLE = official('official-daily-expiry-long-strangle', {
  name: 'Expiry-day long strangle',
  description:
    'On expiry day only, at 13:30 buys a call and a put near 0.10 delta on the expiring contracts, for a large late move. High risk: these often expire worthless. Closes at 15:15.',
  legs: [
    leg('CE', 'buy', 'CE', NEAREST, delta(1_000)),
    leg('PE', 'buy', 'PE', NEAREST, delta(1_000)),
  ],
  entry: { time: '13:30', days: EXPIRY_DAY },
  // Loss of half the premium paid; profit of twice it.
  exits: {
    stopLoss: { kind: 'premium_pct', bps: 5_000 },
    profitTarget: { kind: 'premium_pct', bps: 20_000 },
    timeExit: '15:15',
  },
  defaultMode: 'automatic',
  adjustments: [],
});
