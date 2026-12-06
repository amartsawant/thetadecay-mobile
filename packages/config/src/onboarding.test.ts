import { describe, expect, it } from 'vitest';
import { STARTING_CAPITAL, checkStartingCapital } from './onboarding';

describe('starting capital', () => {
  it('accepts every preset and the default', () => {
    for (const p of [...STARTING_CAPITAL.presetsPaise, STARTING_CAPITAL.defaultPaise]) {
      expect(checkStartingCapital(p)).toEqual({ ok: true });
    }
  });

  it('rejects values outside the range, off-step values and fractions', () => {
    expect(checkStartingCapital(STARTING_CAPITAL.minPaise - STARTING_CAPITAL.stepPaise)).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
    expect(checkStartingCapital(STARTING_CAPITAL.maxPaise + STARTING_CAPITAL.stepPaise)).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
    expect(checkStartingCapital(STARTING_CAPITAL.defaultPaise + 50)).toEqual({
      ok: false,
      reason: 'bad_step',
    });
    expect(checkStartingCapital(500000.5)).toEqual({ ok: false, reason: 'bad_step' });
  });
});
