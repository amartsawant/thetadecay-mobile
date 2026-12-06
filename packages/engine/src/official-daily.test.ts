// The official daily (intraday) strategies (placeholder values) through the engine: they enter
// at their morning time on the nearest expiry, the expiry-day ones only on expiry day, and
// everything closes at 15:15.
import { OFFICIAL_STRATEGIES } from '@optiq/config';
import { optionKey, type StrategyDefinition } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate';
import { at, INDEX, market, readyState } from './testing';

function official(code: string): StrategyDefinition {
  const s = OFFICIAL_STRATEGIES.find((x) => x.code === code);
  if (!s) throw new Error(code);
  return s.definition;
}

const SPOT = 2_400_000;

describe('9:20 short straddle', () => {
  const def = official('official-daily-920-straddle');

  it('waits until 09:20, then sells the at-the-money pair on the nearest expiry', () => {
    const early = evaluate(def, readyState(def), market(SPOT, at('09:19', '2026-11-30')));
    expect(early.intents).toEqual([]);
    const r = evaluate(def, readyState(def), market(SPOT, at('09:20', '2026-11-30')));
    const enter = r.intents[0];
    expect(enter?.kind).toBe('enter');
    if (enter?.kind !== 'enter') return;
    expect(enter.orders.map((o) => o.instrumentKey)).toEqual([
      optionKey(INDEX, '2026-12-01', SPOT, 'CE'),
      optionKey(INDEX, '2026-12-01', SPOT, 'PE'),
    ]);
  });

  it('does not enter after the 15:15 time exit', () => {
    const r = evaluate(def, readyState(def), market(SPOT, at('15:16', '2026-11-30')));
    expect(r.intents).toEqual([]);
  });
});

describe('expiry-day strategies', () => {
  for (const code of ['official-daily-expiry-strangle', 'official-daily-expiry-long-strangle']) {
    it(`${code} does not enter the day before expiry`, () => {
      const def = official(code);
      const r = evaluate(def, readyState(def), market(SPOT, at(def.entry.time, '2026-11-30')));
      expect(r.intents).toEqual([]);
    });

    it(`${code} enters on expiry day, on the expiring contracts`, () => {
      const def = official(code);
      const r = evaluate(def, readyState(def), market(SPOT, at(def.entry.time, '2026-12-01')));
      const enter = r.intents[0];
      expect(enter?.kind).toBe('enter');
      if (enter?.kind !== 'enter') return;
      expect(enter.orders.every((o) => o.instrumentKey.includes('2026-12-01'))).toBe(true);
    });
  }
});
