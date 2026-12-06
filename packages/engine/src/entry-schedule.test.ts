// A refused entry waits before it is tried again, and nextEntry() names the next day a waiting
// strategy's rules allow an entry.
import { OFFICIAL_STRATEGIES } from '@optiq/config';
import type { StrategyDefinition } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { ENTRY_RETRY_MS } from './entry';
import { nextEntry } from './entry-schedule';
import { evaluate } from './evaluate';
import { at, EXPIRIES, LOT, market, readyState, STRIKES } from './testing';

function official(code: string): StrategyDefinition {
  const s = OFFICIAL_STRATEGIES.find((x) => x.code === code);
  if (!s) throw new Error(code);
  return s.definition;
}

const SPOT = 2_400_000;
const LISTING = EXPIRIES.map((date) => ({ date, lotSize: LOT, strikesPaise: STRIKES }));

describe('a refused entry', () => {
  const def = official('official-daily-920-straddle');
  const now = at('10:00', '2026-11-30');

  it('is not tried again until the retry delay has passed', () => {
    const state = readyState(def);
    state.entryRefused = { at: now - 60_000, reason: 'r', neededPaise: 2, limitPaise: 1 };
    expect(evaluate(def, state, market(SPOT, now)).intents).toEqual([]);
    state.entryRefused.at = now - ENTRY_RETRY_MS;
    expect(evaluate(def, state, market(SPOT, now)).intents[0]?.kind).toBe('enter');
  });
});

describe('nextEntry', () => {
  it('a weekly strangle 3 to 6 days out waits from Monday (1 day out) to Wednesday', () => {
    const def = official('official-weekly-short-strangle');
    expect(nextEntry(def, LISTING, at('09:20', '2026-11-30'))).toEqual({
      date: '2026-12-02',
      time: '09:30',
      today: false,
    });
  });

  it('a strategy with no day filter enters today, or the next weekday after its time exit', () => {
    const def = official('official-daily-920-straddle');
    expect(nextEntry(def, LISTING, at('09:00', '2026-11-30'))).toEqual({
      date: '2026-11-30',
      time: '09:20',
      today: true,
    });
    // Friday after the 15:15 exit: the next weekday is Monday.
    expect(nextEntry(def, LISTING, at('15:20', '2026-12-04'))?.date).toBe('2026-12-07');
  });

  it('an expiry-day strategy waits for the next listed expiry', () => {
    const def = official('official-daily-expiry-strangle');
    expect(nextEntry(def, LISTING, at('09:00', '2026-12-02'))?.date).toBe('2026-12-08');
  });

  it('is null when no listed expiry ever fits', () => {
    const def = official('official-45dte-positional');
    expect(nextEntry(def, LISTING, at('09:00', '2026-11-30'))).toBeNull();
  });
});
