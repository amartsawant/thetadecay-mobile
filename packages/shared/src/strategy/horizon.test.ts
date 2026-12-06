import { describe, expect, it } from 'vitest';
import { payoffStats } from '../pricing';
import type { LegSpec, StrategyDefinition } from './definition';
import { strategyHorizon } from './horizon';
import { strategyShape } from './shape';

const leg = (over: Partial<LegSpec>): LegSpec => ({
  id: 'CE',
  side: 'sell',
  optionType: 'CE',
  lots: 1,
  expiry: { kind: 'monthly' },
  strike: { method: 'atm', otmSteps: 0 },
  ...over,
});

const def = (legs: LegSpec[], exits: Partial<StrategyDefinition['exits']> = {}) =>
  ({
    schemaVersion: 1,
    name: 'x',
    legs,
    entry: { time: '09:20' },
    exits: { stopLoss: { kind: 'premium_pct', bps: 5_000 }, ...exits },
    defaultMode: 'automatic',
    adjustments: [],
  }) satisfies StrategyDefinition;

describe('strategyHorizon', () => {
  it('a strategy that closes at a time of day is daily, whatever its expiry', () => {
    expect(strategyHorizon(def([leg({})], { timeExit: '15:15' }))).toBe('daily');
    expect(
      strategyHorizon(def([leg({ expiry: { kind: 'nearest_weekly' } })], { timeExit: '15:15' })),
    ).toBe('daily');
  });

  it('a weekly expiry on any leg makes it weekly; otherwise monthly', () => {
    expect(
      strategyHorizon(def([leg({}), leg({ id: 'PE', expiry: { kind: 'next_weekly' } })])),
    ).toBe('weekly');
    expect(strategyHorizon(def([leg({ expiry: { kind: 'nth', n: 2 } })]))).toBe('monthly');
    expect(
      strategyHorizon(def([leg({ expiry: { kind: 'monthly_dte', minDays: 40, maxDays: 50 } })])),
    ).toBe('monthly');
  });
});

describe('strategyShape', () => {
  it('a short straddle peaks at the made-up spot with two break-evens', () => {
    const s = strategyShape(def([leg({}), leg({ id: 'PE', optionType: 'PE' })]));
    expect(s).not.toBeNull();
    if (!s) return;
    expect(s.legs.map((l) => l.strikePaise)).toEqual([s.spotPaise, s.spotPaise]);
    expect(payoffStats(s.legs)?.breakEvensPaise).toHaveLength(2);
  });

  it('places a wing beyond its leg, on the far side for each option type', () => {
    const s = strategyShape(
      def([
        leg({}),
        leg({ id: 'W', side: 'buy', strike: { method: 'beyond_leg', legId: 'CE', steps: 4 } }),
        leg({ id: 'PE', optionType: 'PE' }),
        leg({
          id: 'PW',
          side: 'buy',
          optionType: 'PE',
          strike: { method: 'beyond_leg', legId: 'PE', steps: 4 },
        }),
      ]),
    );
    const [ce, cw, pe, pw] = s?.legs ?? [];
    expect((cw?.strikePaise ?? 0) - (ce?.strikePaise ?? 0)).toBe(20_000);
    expect((pe?.strikePaise ?? 0) - (pw?.strikePaise ?? 0)).toBe(20_000);
  });

  it('cannot draw a fixed strike, which only means something on a real index', () => {
    expect(strategyShape(def([leg({ strike: { method: 'fixed', strikePaise: 2_400_000 } })]))).toBe(
      null,
    );
  });
});
