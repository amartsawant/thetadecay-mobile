// When a strategy may enter: its time and day filter, then its entry conditions (index level,
// net premium, at-the-money IV) on the legs it would trade now. A condition that cannot be
// checked on fresh prices is not met, so the entry waits rather than guess.
import { pricingRate } from '@optiq/config';
import {
  impliedVol,
  istDate,
  istTime,
  optionKey,
  yearsToExpiry,
  type EntryCondition,
  type StrategyDefinition,
  type Weekday,
} from '@optiq/shared';
import { freshPrice } from './market';
import { atmIndex, daysBetween, selectExpiry, type ResolvedLeg } from './strikes';
import type { MarketView } from './types';

const WEEKDAYS: readonly (Weekday | 'SUN' | 'SAT')[] = [
  'SUN',
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
];

function weekday(date: string): string {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? '';
}

/** Does the day filter allow an entry on this IST date, given the expiries listed then? */
export function entryDayAllowed(
  def: StrategyDefinition,
  expiries: MarketView['expiries'],
  date: string,
): boolean {
  const days = def.entry.days;
  if (days?.kind === 'weekdays') return days.weekdays.some((d) => d === weekday(date));
  if (days?.kind === 'days_to_expiry') {
    const first = def.legs[0];
    const expiry = first ? selectExpiry(expiries, first.expiry, date) : undefined;
    if (!expiry) return false;
    const dte = daysBetween(date, expiry.date);
    return dte >= days.min && dte <= days.max;
  }
  return true;
}

/** Is it the entry time on an allowed day, and before the time exit? */
export function entryDue(def: StrategyDefinition, market: MarketView): boolean {
  const time = istTime(market.now);
  if (time < def.entry.time) return false;
  if (def.exits.timeExit && time >= def.exits.timeExit) return false;
  return entryDayAllowed(def, market.expiries, istDate(market.now));
}

/**
 * After the capital check refuses an entry, the entry waits this long before it is tried
 * again, so a strategy that cannot afford its legs does not retry (and journal) every second.
 */
export const ENTRY_RETRY_MS = 5 * 60_000;

/** Is a refused entry still waiting out its retry delay? */
export function entryRetryWaiting(
  refused: { at: number } | null | undefined,
  now: number,
): boolean {
  return !!refused && now - refused.at < ENTRY_RETRY_MS;
}

const passes = (op: 'above' | 'below', value: number, level: number): boolean =>
  op === 'above' ? value > level : value < level;

/** Net premium per lot set, per unit: sold legs' prices minus bought legs', times lots. */
export function netPremium(legs: readonly ResolvedLeg[], market: MarketView): number | undefined {
  let total = 0;
  for (const l of legs) {
    const price = freshPrice(market, l.instrumentKey);
    if (price === undefined) return undefined;
    total += (l.spec.side === 'sell' ? 1 : -1) * price * l.spec.lots;
  }
  return total;
}

/**
 * At-the-money implied volatility on the first leg's expiry, in basis points (1500 = 15%):
 * the average of the call's and put's, each solved from its price by Black-Scholes.
 */
export function atmIvBps(
  legs: readonly ResolvedLeg[],
  market: MarketView,
  index: string,
  spotPaise: number,
): number | undefined {
  const listing = legs[0]?.expiry;
  const strike = listing?.strikesPaise[atmIndex(listing.strikesPaise, spotPaise)];
  if (!listing || strike === undefined) return undefined;
  const vols: number[] = [];
  for (const kind of ['CE', 'PE'] as const) {
    const price = freshPrice(market, optionKey(index, listing.date, strike, kind));
    if (price === undefined) continue;
    const vol = impliedVol(price / 100, {
      kind,
      spot: spotPaise / 100,
      strike: strike / 100,
      years: yearsToExpiry(listing.date, market.now),
      rate: pricingRate(),
    });
    if (vol !== null) vols.push(vol);
  }
  if (vols.length === 0) return undefined;
  return Math.round((vols.reduce((s, v) => s + v, 0) / vols.length) * 10_000);
}

/** Every entry condition holds on fresh prices for the legs it would trade now. */
export function conditionsMet(
  conditions: readonly EntryCondition[],
  legs: readonly ResolvedLeg[],
  market: MarketView,
  index: string,
  spotPaise: number,
): boolean {
  return conditions.every((c) => {
    if (c.kind === 'spot_level') return passes(c.op, spotPaise, c.paise);
    if (c.kind === 'premium_level') {
      const premium = netPremium(legs, market);
      return premium !== undefined && passes(c.op, premium, c.paise);
    }
    const iv = atmIvBps(legs, market, index, spotPaise);
    return iv !== undefined && passes(c.op, iv, c.ivBps);
  });
}
