// The three official strategies (placeholder values) run through the engine, and the schema
// additions they need: the monthly-DTE expiry selector and the days-to-expiry exit.
import { OFFICIAL_STRATEGIES } from '@optiq/config';
import { optionKey, spotKey, type StrategyDefinition } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { checkDefinitionForIndex } from './index-check';
import { evaluate } from './evaluate';
import { at, INDEX, LOT, market, optionPrice, readyState, step, STRIKES } from './testing';
import type { MarketView, Quote } from './types';

function official(code: string): StrategyDefinition {
  const s = OFFICIAL_STRATEGIES.find((x) => x.code === code);
  if (!s) throw new Error(code);
  return s.definition;
}

const SPOT = 2_400_000;
const MONTHLIES = ['2026-12-29', '2027-01-26', '2027-02-23'];

/** A listing with monthly expiries only (no weeklies), quoted for every expiry. */
function monthlyMarket(spot: number, now: number): MarketView {
  const quotes: Record<string, Quote> = {};
  quotes[spotKey(INDEX)] = { pricePaise: spot, exchangeTs: now - 100 };
  for (const expiry of MONTHLIES) {
    for (const strike of STRIKES) {
      for (const type of ['CE', 'PE'] as const) {
        quotes[optionKey(INDEX, expiry, strike, type)] = {
          pricePaise: optionPrice(spot, strike, type),
          exchangeTs: now - 100,
        };
      }
    }
  }
  return {
    now,
    sessionOpen: true,
    freshnessLimitMs: 5_000,
    spotKey: spotKey(INDEX),
    expiries: MONTHLIES.map((date) => ({ date, lotSize: LOT, strikesPaise: STRIKES })),
    quotes,
  };
}

describe('weekly short strangle', () => {
  const def = official('official-weekly-short-strangle');

  it('enters 3 to 6 days before expiry, about 1.5% out of the money each side', () => {
    expect(evaluate(def, readyState(def), market(SPOT, at('09:30', '2026-11-30'))).intents).toEqual(
      [],
    );
    const r = evaluate(def, readyState(def), market(SPOT, at('09:30', '2026-11-26')));
    const enter = r.intents[0];
    expect(enter?.kind).toBe('enter');
    if (enter?.kind !== 'enter') return;
    expect(enter.orders.map((o) => o.instrumentKey)).toEqual([
      optionKey(INDEX, '2026-12-01', 2_435_000, 'CE'),
      optionKey(INDEX, '2026-12-01', 2_365_000, 'PE'),
    ]);
  });

  it('cannot be placed on an index with no weekly contracts', () => {
    const issues = checkDefinitionForIndex(def, monthlyMarket(SPOT, 0).expiries);
    expect(issues.map((i) => i.code)).toEqual(['no_expiry', 'no_expiry']);
  });
});

describe('45 DTE positional', () => {
  const def = official('official-45dte-positional');

  it('picks the monthly expiry 40 to 50 days away', () => {
    const r = evaluate(def, readyState(def), monthlyMarket(SPOT, at('09:30', '2026-12-10')));
    const enter = r.intents[0];
    expect(enter?.kind).toBe('enter');
    if (enter?.kind !== 'enter') return;
    expect(enter.orders.every((o) => o.instrumentKey.includes('2027-01-26'))).toBe(true);
  });

  it('waits when no monthly expiry is in the window', () => {
    const r = evaluate(def, readyState(def), monthlyMarket(SPOT, at('09:30', '2026-12-20')));
    expect(r.intents).toEqual([]);
  });

  it('is placeable on a monthly-only index', () => {
    expect(checkDefinitionForIndex(def, monthlyMarket(SPOT, 0).expiries)).toEqual([]);
  });

  it('closes everything at 21 days to expiry', () => {
    const s = step(def, readyState(def), monthlyMarket(SPOT, at('09:30', '2026-12-10'))).state;
    expect(s.status).toBe('running');
    const early = evaluate(def, s, monthlyMarket(SPOT, at('09:30', '2027-01-04')));
    expect(early.intents.filter((i) => i.kind === 'exit')).toEqual([]);
    const r = evaluate(def, s, monthlyMarket(SPOT, at('09:30', '2027-01-05')));
    expect(r.intents.find((i) => i.kind === 'exit')).toMatchObject({ reason: 'days_to_expiry' });
  });
});

describe('weekly long straddle', () => {
  const def = official('official-weekly-long-straddle');

  it('has no adjustment rules and closes at 15:00 the day before expiry', () => {
    expect(def.adjustments).toEqual([]);
    const s = step(def, readyState(def), market(SPOT, at('09:30', '2026-11-27'))).state;
    expect(s.status).toBe('running');
    const before = evaluate(def, s, market(SPOT, at('14:59', '2026-11-30')));
    expect(before.intents.filter((i) => i.kind === 'exit')).toEqual([]);
    const r = evaluate(def, s, market(SPOT, at('15:00', '2026-11-30')));
    expect(r.intents.find((i) => i.kind === 'exit')).toMatchObject({ reason: 'days_to_expiry' });
  });
});

describe('lot multiplier', () => {
  it('multiplies every leg on entry', () => {
    const def = official('official-weekly-short-strangle');
    const r = evaluate(
      def,
      readyState(def, { lotMultiplier: 3 }),
      market(SPOT, at('09:30', '2026-11-26')),
    );
    const enter = r.intents[0];
    if (enter?.kind !== 'enter') throw new Error('no entry');
    expect(enter.orders.map((o) => [o.lots, o.quantity])).toEqual([
      [3, 3 * LOT],
      [3, 3 * LOT],
    ]);
  });
});
