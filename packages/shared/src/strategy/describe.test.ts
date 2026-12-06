import { describe, expect, it } from 'vitest';
import type { LegSpec } from './definition';
import { describeLeg, describeTrigger } from './describe';

const leg = (strike: LegSpec['strike']): LegSpec => ({
  id: 'A',
  side: 'sell',
  optionType: 'CE',
  lots: 1,
  expiry: { kind: 'nearest_weekly' },
  strike,
});

describe('describing price-picked strikes and the net delta trigger', () => {
  it('names the target delta and premium in plain words', () => {
    expect(describeLeg(leg({ method: 'target_delta', deltaBps: 2_500 }))).toContain(
      'the strike nearest 0.25 delta',
    );
    expect(describeLeg(leg({ method: 'target_premium', premiumPaise: 8_050 }))).toContain(
      'the strike priced nearest ₹80.5',
    );
  });

  it('says which way the net delta has to pass its limit', () => {
    const t = (direction: 'up' | 'down' | 'either') =>
      describeTrigger({ kind: 'net_delta', direction, deltaBps: 3_000 });
    expect(t('up')).toBe('the net delta rises to +0.30 or more');
    expect(t('down')).toBe('the net delta falls to -0.30 or less');
    expect(t('either')).toBe('the net delta moves beyond ±0.30');
  });
});
