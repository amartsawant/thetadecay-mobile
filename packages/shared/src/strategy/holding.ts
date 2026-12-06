// Intraday or carry (amar, 1 Dec 2026): how long a run may hold its legs. Intraday closes
// everything at 15:15 IST on the day it enters; carry holds overnight and exits by the
// strategy's own rules, and never enters an expiry that falls the same day. A strategy with a daily time exit is intraday by design; when carried,
// that daily close becomes a close at the same time on expiry day. The suggestion describes how
// the strategy works; it never says one choice does better.
import { z } from 'zod';
import type { StrategyDefinition } from './definition';

export const holdingSchema = z.enum(['intraday', 'carry']);
export type Holding = z.infer<typeof holdingSchema>;

/** The intraday close: the usual broker square-off time for intraday positions. */
export const INTRADAY_CLOSE = '15:15';

/** Closes the same day by its own rules: a daily time exit, or entry only on expiry day. */
export function isIntraday(def: StrategyDefinition): boolean {
  const d = def.entry.days;
  return def.exits.timeExit !== undefined || (d?.kind === 'days_to_expiry' && d.max === 0);
}

/** The holding a run starts with unless the user picks the other one. */
export function suggestedHolding(def: StrategyDefinition): Holding {
  return isIntraday(def) ? 'intraday' : 'carry';
}

/** One line on why the suggestion fits this strategy, from how it is built. */
export function holdingReason(def: StrategyDefinition): string {
  const d = def.entry.days;
  if (d?.kind === 'days_to_expiry' && d.max === 0) {
    return 'It enters on expiry day, when its contracts expire the same afternoon.';
  }
  if (def.exits.timeExit !== undefined) {
    return `Built to collect one day's time decay and close by ${def.exits.timeExit}. Holding overnight adds gap risk its stops are not set for.`;
  }
  if (def.legs.every((l) => l.side === 'buy')) {
    return 'It needs a large move, which can take days. It already has its own exit before expiry.';
  }
  return 'It earns from time decay over several days. Closing each evening gives that up and pays charges again.';
}

/** The definition a run uses with this holding; undefined keeps the strategy as written. */
export function withHolding(
  def: StrategyDefinition,
  holding: Holding | undefined | null,
): StrategyDefinition {
  if (!holding) return def;
  const exits = { ...def.exits };
  if (holding === 'intraday') {
    if (!exits.timeExit || exits.timeExit > INTRADAY_CLOSE) exits.timeExit = INTRADAY_CLOSE;
    return { ...def, exits };
  }
  const carried = skipTodaysExpiry(def);
  const daily = exits.timeExit;
  if (daily === undefined) return carried;
  delete exits.timeExit;
  if (!exits.expirySquareOff && !exits.daysToExpiryExit) exits.expirySquareOff = daily;
  return { ...carried, exits };
}

/**
 * Carry means holding overnight, so an expiry that falls on the entry day is passed over for the
 * next one (owner decision, 1 Dec 2026). A strategy that only enters on expiry day keeps its
 * expiry: skipping it would mean it never enters.
 */
function skipTodaysExpiry(def: StrategyDefinition): StrategyDefinition {
  const d = def.entry.days;
  if (d?.kind === 'days_to_expiry' && d.max === 0) return def;
  return {
    ...def,
    legs: def.legs.map((l) => ({ ...l, expiry: { ...l.expiry, skipToday: true } })),
  };
}

/**
 * More lots sold than bought of some option type and expiry: that loss is not capped (a naked
 * short). A strangle is; an iron condor or a spread is not.
 */
export function hasUncappedLoss(def: StrategyDefinition): boolean {
  const same = (a: StrategyDefinition['legs'][number], b: StrategyDefinition['legs'][number]) =>
    a.optionType === b.optionType && JSON.stringify(a.expiry) === JSON.stringify(b.expiry);
  const sold = def.legs.filter((l) => l.side === 'sell');
  const bought = def.legs.filter((l) => l.side === 'buy');
  const soldLots = (l: StrategyDefinition['legs'][number]) =>
    sold.filter((s) => same(s, l)).reduce((n, s) => n + s.lots, 0);
  const boughtLots = (l: StrategyDefinition['legs'][number]) =>
    bought.filter((b) => same(b, l)).reduce((n, b) => n + b.lots, 0);
  return sold.some((s) => boughtLots(s) < soldLots(s));
}
