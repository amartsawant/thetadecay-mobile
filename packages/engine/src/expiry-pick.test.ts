// Carry passes over an expiry that falls today, and a run may pick the nearest, next or monthly
// expiry when its strategy has one plain expiry choice (amar, 1 Dec 2026).
import { OFFICIAL_STRATEGIES } from '@optiq/config';
import { canPickExpiry, runDefinition, type StrategyDefinition } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { entryDue } from './entry';
import { nextEntry } from './entry-schedule';
import { resolveLegs, selectExpiry } from './strikes';
import { at, EXPIRIES, LOT, market, STRIKES } from './testing';

const official = (code: string): StrategyDefinition => {
  const s = OFFICIAL_STRATEGIES.find((x) => x.code === code);
  if (!s) throw new Error(code);
  return s.definition;
};
const LISTING = EXPIRIES.map((date) => ({ date, lotSize: LOT, strikesPaise: STRIKES }));
const SPOT = 2_400_000;
const sel = (def: StrategyDefinition) => def.legs[0]?.expiry ?? { kind: 'nth' as const, n: 6 };
// 1 Dec 2026 is an expiry day in the test listing.
const EXPIRY_DAY = '2026-12-01';

describe('carry on an expiry day', () => {
  const straddle = official('official-daily-920-straddle');

  it('uses the next expiry, so the trade can be held overnight', () => {
    const carried = runDefinition(straddle, { holding: 'carry' });
    const legs = resolveLegs(carried.legs, market(SPOT, at('09:20', EXPIRY_DAY)), 'NIFTY', SPOT);
    expect(legs.ok && legs.legs.map((l) => l.expiry.date)).toEqual(['2026-12-08', '2026-12-08']);
  });

  it('intraday keeps the expiry that falls today', () => {
    const intraday = runDefinition(straddle, { holding: 'intraday' });
    const sel = intraday.legs[0]?.expiry;
    expect(sel && selectExpiry(LISTING, sel, EXPIRY_DAY)?.date).toBe(EXPIRY_DAY);
  });

  it('on a day that is not an expiry, carry keeps the nearest expiry', () => {
    const sel = runDefinition(straddle, { holding: 'carry' }).legs[0]?.expiry;
    expect(sel && selectExpiry(LISTING.slice(1), sel, '2026-12-02')?.date).toBe('2026-12-08');
  });

  it('an expiry-day-only strategy keeps its expiry when carried, so it still enters', () => {
    const def = official('official-daily-expiry-strangle');
    const carried = runDefinition(def, { holding: 'carry' });
    expect(carried.legs[0]?.expiry.skipToday).toBeUndefined();
    expect(entryDue(carried, market(SPOT, at('09:30', EXPIRY_DAY)))).toBe(true);
  });
});

describe('expiry pick', () => {
  it('is offered for daily strategies, not for days-to-expiry ones', () => {
    expect(canPickExpiry(official('official-daily-920-straddle'))).toBe(true);
    expect(canPickExpiry(official('official-weekly-iron-condor'))).toBe(false);
    expect(canPickExpiry(official('official-45dte-positional'))).toBe(false);
    expect(canPickExpiry(official('official-daily-expiry-strangle'))).toBe(false);
  });

  it('moves every leg to the picked expiry, and leaves a fixed rule alone', () => {
    const straddle = official('official-daily-920-straddle');
    const next = runDefinition(straddle, { expiryPick: 'next' });
    for (const l of next.legs)
      expect(selectExpiry(LISTING, l.expiry, EXPIRY_DAY)?.date).toBe('2026-12-08');
    const monthly = runDefinition(straddle, { expiryPick: 'monthly' });
    expect(selectExpiry(LISTING, sel(monthly), EXPIRY_DAY)?.date).toBe('2026-12-29');
    const condor = official('official-weekly-iron-condor');
    expect(runDefinition(condor, { expiryPick: 'monthly' }).legs).toEqual(condor.legs);
  });

  it('next with carry on an expiry day counts from the next listed expiry', () => {
    const def = runDefinition(official('official-daily-920-straddle'), {
      expiryPick: 'next',
      holding: 'carry',
    });
    expect(selectExpiry(LISTING, sel(def), EXPIRY_DAY)?.date).toBe('2026-12-15');
    expect(nextEntry(def, LISTING, at('09:00', EXPIRY_DAY))?.today).toBe(true);
  });
});
