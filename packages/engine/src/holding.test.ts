import { OFFICIAL_STRATEGIES } from '@optiq/config';
import { describe, expect, it } from 'vitest';
import {
  hasUncappedLoss,
  holdingReason,
  INTRADAY_CLOSE,
  isIntraday,
  suggestedHolding,
  withHolding,
} from '@optiq/shared';

const def = (code: string) => {
  const s = OFFICIAL_STRATEGIES.find((x) => x.code === code);
  if (!s) throw new Error(code);
  return s.definition;
};

describe('intraday or carry', () => {
  it('suggests intraday for daily strategies and carry for weekly and monthly ones', () => {
    for (const s of OFFICIAL_STRATEGIES) {
      const daily = s.code.startsWith('official-daily-');
      expect(suggestedHolding(s.definition), s.code).toBe(daily ? 'intraday' : 'carry');
      expect(holdingReason(s.definition).length).toBeGreaterThan(20);
    }
  });

  it('intraday adds the 15:15 close; carry turns a daily close into an expiry-day close', () => {
    const condor = def('official-weekly-iron-condor');
    expect(withHolding(condor, 'intraday').exits.timeExit).toBe(INTRADAY_CLOSE);
    expect(withHolding(condor, 'carry').exits).toEqual(condor.exits);
    const straddle = def('official-daily-920-straddle');
    const carried = withHolding(straddle, 'carry');
    expect(carried.exits.timeExit).toBeUndefined();
    expect(carried.exits.expirySquareOff).toBe('15:15');
    expect(isIntraday(carried)).toBe(false);
    expect(withHolding(straddle, null)).toBe(straddle);
  });

  it('marks a naked short as loss not capped, and a condor or spread as capped', () => {
    expect(hasUncappedLoss(def('official-45dte-positional'))).toBe(true);
    expect(hasUncappedLoss(def('official-weekly-short-strangle'))).toBe(true);
    expect(hasUncappedLoss(def('official-monthly-iron-condor'))).toBe(false);
    expect(hasUncappedLoss(def('official-monthly-bull-put-spread'))).toBe(false);
    expect(hasUncappedLoss(def('official-weekly-long-straddle'))).toBe(false);
  });
});
