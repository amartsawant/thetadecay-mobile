// The replay on made-up end-of-day data: deterministic, the same entries with and without
// adjustments, equity that adds up to the trades, and the capital check and labels honoured.
import { paperModel, TEST_STRATEGY } from '@optiq/config';
import { optionKey, type StrategyDefinition } from '@optiq/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { otmStepsOf, resolveLegs } from '../strikes';
import { backtestDays, INDEX, STRIKES } from '../testing';
import { dayMarket } from './market';
import { createBacktest } from './run';
import type { BacktestDay, BacktestResult, BacktestSettings } from './types';

// The development test strategy, made end-of-day friendly: no intraday time exit, entry any
// day, a wide stop, square-off on expiry day. Values are made up.
const DEF: StrategyDefinition = {
  ...TEST_STRATEGY.definition,
  exits: { stopLoss: { kind: 'premium_pct', bps: 30_000 }, expirySquareOff: '15:00' },
  adjustments: TEST_STRATEGY.definition.adjustments.map((a) => ({ ...a, cooldownMinutes: 0 })),
};

const SPOT = 2_400_000;
const WEEK = ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01'];

function settings(over: Partial<BacktestSettings> = {}): BacktestSettings {
  return {
    index: INDEX,
    exchange: 'NSE',
    capitalPaise: 50_000_000,
    maxLossPaise: 50_000_000,
    lots: 1,
    maxLots: 10,
    withAdjustments: true,
    model: paperModel(),
    ...over,
  };
}

function run(days: readonly BacktestDay[], over: Partial<BacktestSettings> = {}): BacktestResult {
  const bt = createBacktest(DEF, settings(over));
  for (const d of days) bt.step(d);
  return bt.finish();
}

const flat = backtestDays(WEEK.map((d) => [d, SPOT] as const));
// A rise of six strikes the day after entry, then flat to expiry.
const rising = backtestDays(WEEK.map((d, i) => [d, i === 0 ? SPOT : SPOT + 30_000] as const));

describe('backtest replay', () => {
  it('enters at the close, squares off on expiry day, and the equity adds up', () => {
    const r = run(flat);
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({
      entryDate: '2026-11-25',
      exitDate: '2026-12-01',
      exitReason: 'expiry_square_off',
      adjustments: 0,
      estimatedPrices: false,
    });
    expect(r.curve.map((p) => p.date)).toEqual(WEEK);
    const trade = r.trades[0];
    expect(r.summary.endingEquityPaise).toBe(50_000_000 + (trade?.netPaise ?? 0));
    expect(r.summary.chargesPaise).toBe(trade?.chargesPaise);
    expect(r.summary.chargesPaise).toBeGreaterThan(0);
  });

  it('runs the adjustment only in the run with adjustments, from identical entries', () => {
    const withAdj = run(rising);
    const without = run(rising, { withAdjustments: false });
    expect(withAdj.trades[0]?.entryDate).toBe(without.trades[0]?.entryDate);
    expect(withAdj.trades[0]?.adjustments).toBeGreaterThan(0);
    expect(withAdj.summary.adjustedTrades).toBe(1);
    expect(without.summary.adjustments).toBe(0);
    expect(withAdj.summary.netPaise).not.toBe(without.summary.netPaise);
  });

  it('gives the same result for the same input', () => {
    expect(run(rising)).toEqual(run(rising));
  });

  it('flags settlement prices of contracts that did not trade', () => {
    const atm = STRIKES.find((s) => s === SPOT) ?? SPOT;
    const keys = new Set([optionKey(INDEX, '2026-12-01', atm, 'CE')]);
    const r = run(
      backtestDays(
        WEEK.map((d) => [d, SPOT] as const),
        keys,
      ),
    );
    expect(r.trades[0]?.estimatedPrices).toBe(true);
    expect(r.summary.estimatedPrices).toBeGreaterThan(0);
  });

  it('refuses entries the capital cannot cover', () => {
    const r = run(flat, { capitalPaise: 10_000 });
    expect(r.trades).toEqual([]);
    expect(r.summary.refusedForCapital).toBeGreaterThan(0);
    expect(r.summary.endingEquityPaise).toBe(10_000);
  });

  it('lists a trade still open at the end, marked at the last close, without counting it', () => {
    const r = run(flat.slice(0, 3));
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({ exitDate: null, exitReason: 'period_end' });
    expect(r.summary.trades).toBe(0);
    expect(r.summary.endingEquityPaise).toBe(50_000_000 + (r.trades[0]?.netPaise ?? 0));
  });

  it('refuses days out of order', () => {
    const bt = createBacktest(DEF, settings());
    bt.step(flat[1] as BacktestDay);
    expect(() => bt.step(flat[0] as BacktestDay)).toThrow(/in order/);
  });

  it('property: equity always equals capital plus every trade, and repeats exactly', () => {
    const moves = fc.array(fc.integer({ min: -8, max: 8 }), { minLength: 5, maxLength: 5 });
    fc.assert(
      fc.property(moves, fc.boolean(), (steps, withAdjustments) => {
        let spot = SPOT;
        const days = backtestDays(
          WEEK.map((d, i) => {
            spot += (steps[i] ?? 0) * 5_000;
            return [d, spot] as const;
          }),
        );
        const a = run(days, { withAdjustments });
        const total = a.trades.reduce((sum, t) => sum + t.netPaise, 0);
        expect(a.summary.endingEquityPaise).toBe(50_000_000 + total);
        expect(a.summary.maxDrawdownPaise).toBeGreaterThanOrEqual(0);
        expect(run(days, { withAdjustments })).toEqual(a);
      }),
      { numRuns: 40 },
    );
  });
});

// The backtest picks delta and premium strikes with the same code the live shard uses, from the
// day's closes (Black-Scholes delta, as no provider Greeks exist in end-of-day files).
describe('price-picked strikes in backtests', () => {
  const byPrice = (strike: StrategyDefinition['legs'][number]['strike']): StrategyDefinition => ({
    ...DEF,
    legs: DEF.legs.map((l) => ({ ...l, strike })),
  });
  for (const strike of [
    { method: 'target_delta', deltaBps: 2_500 },
    { method: 'target_premium', premiumPaise: 8_000 },
  ] as const) {
    it(`${strike.method} resolves as it does live and trades like the same fixed strikes`, () => {
      const def = byPrice(strike);
      const first = flat[0];
      if (!first) throw new Error('no day');
      const live = resolveLegs(def.legs, dayMarket(first, INDEX).market, INDEX, SPOT);
      expect(live.ok).toBe(true);
      if (!live.ok) return;
      const steps = live.legs.map((l) =>
        otmStepsOf(l.expiry.strikesPaise, l.strikePaise, SPOT, l.spec.optionType),
      );
      expect(steps.every((n) => n > 0)).toBe(true);
      const fixed: StrategyDefinition = {
        ...DEF,
        legs: DEF.legs.map((l, i) => ({
          ...l,
          strike: { method: 'atm', otmSteps: steps[i] ?? 0 },
        })),
      };
      const bt = createBacktest(def, settings({ withAdjustments: false }));
      const ref = createBacktest(fixed, settings({ withAdjustments: false }));
      for (const d of flat) {
        bt.step(d);
        ref.step(d);
      }
      const a = bt.finish();
      expect(a.trades).toHaveLength(1);
      expect(a).toEqual(ref.finish());
    });
  }
});
