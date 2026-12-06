// When a waiting strategy can next enter: the first IST date (today included) on which its day
// filter allows an entry and every leg finds an expiry, at its entry time. For the "why has it
// not entered" line on a strategy that is Ready. Weekends are skipped; exchange holidays are not
// known here, so the date is the next possible day, not a promise.
import { istDate, istTime, type StrategyDefinition } from '@optiq/shared';
import { entryDayAllowed } from './entry';
import { selectExpiry } from './strikes';
import type { ExpiryListing } from './types';

/** How far ahead to look: past the furthest monthly window a definition can ask for. */
const LOOK_AHEAD_DAYS = 130;

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function weekend(date: string): boolean {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

export type NextEntry = { date: string; time: string; today: boolean };

export function nextEntry(
  def: StrategyDefinition,
  expiries: readonly ExpiryListing[],
  now: number,
): NextEntry | null {
  const today = istDate(now);
  const time = istTime(now);
  for (let i = 0; i <= LOOK_AHEAD_DAYS; i++) {
    const date = addDays(today, i);
    if (weekend(date)) continue;
    if (i === 0 && def.exits.timeExit && time >= def.exits.timeExit) continue;
    // On a later day, contracts that expired before it are gone.
    const listed = expiries.filter((e) => e.date >= date);
    if (!def.legs.every((l) => selectExpiry(listed, l.expiry, date))) continue;
    if (!entryDayAllowed(def, listed, date)) continue;
    return { date, time: def.entry.time, today: i === 0 };
  }
  return null;
}
