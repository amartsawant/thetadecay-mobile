// The index price must be within the feed's limit; an option leg may go quiet for longer
// (owner decision, 2 Dec 2026), so a leg that simply has not traded does not hold adjustments.
import { spotKey } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { freshPrice, freshnessLimit } from './market';
import type { MarketView } from './types';

const NOW = Date.UTC(2026, 11, 2, 5, 0, 0);
const SPOT = spotKey('NIFTY');
const LEG = 'NIFTY|2026-12-08|2600000|CE';

function view(spotAgeMs: number, legAgeMs: number, legLimit?: number): MarketView {
  return {
    now: NOW,
    sessionOpen: true,
    freshnessLimitMs: 5_000,
    ...(legLimit === undefined ? {} : { legFreshnessLimitMs: legLimit }),
    spotKey: SPOT,
    expiries: [],
    quotes: {
      [SPOT]: { pricePaise: 2_559_635, exchangeTs: NOW - spotAgeMs },
      [LEG]: { pricePaise: 4_500, exchangeTs: NOW - legAgeMs },
    },
  };
}

describe('freshness limits', () => {
  it('keeps a leg that has not traded for a minute while the index is live', () => {
    const m = view(500, 60_000, 120_000);
    expect(freshPrice(m, SPOT)).toBe(2_559_635);
    expect(freshPrice(m, LEG)).toBe(4_500);
  });

  it('treats a leg as stale past its own limit', () => {
    expect(freshPrice(view(500, 120_001, 120_000), LEG)).toBeUndefined();
  });

  it('treats the index as stale past the feed limit, whatever the leg limit', () => {
    expect(freshPrice(view(5_001, 500, 120_000), SPOT)).toBeUndefined();
  });

  it('uses the one limit for everything when no leg limit is set', () => {
    const m = view(500, 6_000);
    expect(freshnessLimit(m, LEG)).toBe(5_000);
    expect(freshPrice(m, LEG)).toBeUndefined();
  });
});
