// Official weekly strategies added 30 Nov 2026 (amar's ok on the strategy tabs plan).
// PLACEHOLDER VALUES from common options practice, marked `unapproved`. Not tested and not
// advice. They need an index with weekly contracts (Nifty and Sensex today, not Bank Nifty);
// the expiry weekday comes from the instrument master, never from code. Values change in the
// admin panel from here on; never add a version here.
import type { EntrySpec, ExpirySelector } from '@optiq/shared';
import { ATM, beyond, leg, official, otmPct } from './legs';

const WEEKLY: ExpirySelector = { kind: 'nearest_weekly' };
const ENTRY: EntrySpec = { time: '09:30', days: { kind: 'days_to_expiry', min: 3, max: 6 } };

export const WEEKLY_IRON_CONDOR = official('official-weekly-iron-condor', {
  name: 'Weekly iron condor',
  description:
    'Sells a call and a put about 1.5% out of the money on the nearest weekly expiry, 3 to 6 days before it, buys a wing 4 strikes beyond each, and squares off on expiry day.',
  legs: [
    leg('CE', 'sell', 'CE', WEEKLY, otmPct(150)),
    leg('PE', 'sell', 'PE', WEEKLY, otmPct(150)),
    leg('CEwing', 'buy', 'CE', WEEKLY, beyond('CE', 4)),
    leg('PEwing', 'buy', 'PE', WEEKLY, beyond('PE', 4)),
  ],
  entry: ENTRY,
  // Loss equal to the net credit; profit of half of it.
  exits: {
    stopLoss: { kind: 'premium_pct', bps: 10_000 },
    profitTarget: { kind: 'premium_pct', bps: 5_000 },
    expirySquareOff: '15:00',
  },
  defaultMode: 'automatic',
  adjustments: [],
});

export const WEEKLY_IRON_BUTTERFLY = official('official-weekly-iron-butterfly', {
  name: 'Weekly iron butterfly',
  description:
    'Sells the at-the-money call and put on the nearest weekly expiry, 3 to 6 days before it, buys a wing 8 strikes beyond each, and squares off on expiry day.',
  legs: [
    leg('CE', 'sell', 'CE', WEEKLY, ATM),
    leg('PE', 'sell', 'PE', WEEKLY, ATM),
    leg('CEwing', 'buy', 'CE', WEEKLY, beyond('CE', 8)),
    leg('PEwing', 'buy', 'PE', WEEKLY, beyond('PE', 8)),
  ],
  entry: ENTRY,
  // Loss of half the net credit; profit of 30% of it.
  exits: {
    stopLoss: { kind: 'premium_pct', bps: 5_000 },
    profitTarget: { kind: 'premium_pct', bps: 3_000 },
    expirySquareOff: '15:00',
  },
  defaultMode: 'automatic',
  adjustments: [],
});

export const WEEKLY_STRADDLE_LEG_STOPS = official('official-weekly-straddle-leg-stops', {
  name: 'Weekly short straddle, stop on each leg',
  description:
    'Sells the at-the-money call and put on the nearest weekly expiry, 2 to 6 days before it. Each leg closes on its own if it rises 30%; everything squares off on expiry day.',
  legs: [leg('CE', 'sell', 'CE', WEEKLY, ATM), leg('PE', 'sell', 'PE', WEEKLY, ATM)],
  entry: { time: '09:30', days: { kind: 'days_to_expiry', min: 2, max: 6 } },
  exits: {
    // The combined stop is the backstop: a loss equal to the premium collected.
    stopLoss: { kind: 'premium_pct', bps: 10_000 },
    expirySquareOff: '15:00',
    legExits: [
      { legId: 'CE', stopLossBps: 3_000 },
      { legId: 'PE', stopLossBps: 3_000 },
    ],
  },
  defaultMode: 'automatic',
  adjustments: [],
});
