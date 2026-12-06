// Property tests for the rules the whole product leans on: no duplicate adjustments, risk exits
// always win, limits are respected, stale data never acts, and the same input gives the same
// output. Each runs the engine over random spot paths with a broker that fills at the quote.
import { TEST_STRATEGY } from '@optiq/config';
import { spotKey, type StrategyDefinition } from '@optiq/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compileTriggers } from './compile';
import { evaluate } from './evaluate';
import { RISK_EXITS } from './exits';
import { checkTrigger } from './triggers';
import { at, INDEX, market, readyState, STEP, step } from './testing';
import type { Intent } from './types';

const base: StrategyDefinition = TEST_STRATEGY.definition;
const SPOT = 2_400_000;

function baseRule(i: number): StrategyDefinition['adjustments'][number] {
  const r = base.adjustments[i];
  if (!r) throw new Error(`test strategy has no rule ${i}`);
  return r;
}

// A strategy with every trigger kind, wide stops and short cooldowns, so rules fire often.
const busy: StrategyDefinition = {
  ...base,
  exits: { stopLoss: { kind: 'paise', paise: 2_000_000 } },
  adjustments: [
    { ...baseRule(0), cooldownMinutes: 1, maxRuns: 4 },
    { ...baseRule(1), cooldownMinutes: 1, maxRuns: 4 },
    {
      id: 'hedge',
      name: 'Hedge the call',
      enabled: true,
      priority: 3,
      cooldownMinutes: 2,
      maxRuns: 2,
      trigger: { kind: 'spot_near_short_strike', steps: 0 },
      action: { kind: 'add_hedge', legId: 'CE', steps: 4, lots: 1 },
    },
    {
      id: 'pnl',
      name: 'Exit on a loss',
      enabled: true,
      priority: 4,
      cooldownMinutes: 0,
      maxRuns: 1,
      trigger: { kind: 'combined_pnl', when: 'loss_at_least', paise: 1_500_000 },
      action: { kind: 'exit_all' },
    },
  ],
};

/** A spot path: one price a minute from 09:30, moving up to 3 strikes a step. */
const path = fc.array(fc.integer({ min: -3 * STEP, max: 3 * STEP }), {
  minLength: 1,
  maxLength: 60,
});

function minute(i: number): number {
  return at('09:30') + i * 60_000;
}

function run(def: StrategyDefinition, moves: number[], maxLots = 10): Intent[][] {
  let s = readyState(def, { maxLots, maxLossPaise: 3_000_000 });
  let spot = SPOT;
  const out: Intent[][] = [];
  moves.forEach((d, i) => {
    spot = Math.min(Math.max(spot + d, 2_250_000), 2_550_000);
    const r = step(def, s, market(spot, minute(i)));
    s = r.state;
    out.push(r.intents);
  });
  return out;
}

describe('engine properties', () => {
  it('no duplicate adjustments: unique keys, cooldown and max runs respected', () => {
    fc.assert(
      fc.property(path, (moves) => {
        const steps = run(busy, moves);
        const keys = steps.flat().map((i) => i.key);
        expect(new Set(keys).size).toBe(keys.length);
        for (const rule of busy.adjustments) {
          const fired = steps
            .map((intents, i) => ({
              i,
              hit: intents.some((x) => x.kind === 'adjust' && x.ruleId === rule.id),
            }))
            .filter((x) => x.hit)
            .map((x) => x.i);
          expect(fired.length).toBeLessThanOrEqual(rule.maxRuns);
          for (let k = 1; k < fired.length; k++) {
            expect((fired[k] ?? 0) - (fired[k - 1] ?? 0)).toBeGreaterThanOrEqual(
              rule.cooldownMinutes,
            );
          }
        }
      }),
    );
  });

  it('at most one order batch per evaluation, and risk exits never share it with a rule', () => {
    fc.assert(
      fc.property(path, (moves) => {
        for (const intents of run(busy, moves)) {
          const batches = intents.filter((i) =>
            ['enter', 'adjust', 'propose', 'exit'].includes(i.kind),
          );
          expect(batches.length).toBeLessThanOrEqual(1);
          const exit = batches[0];
          if (exit?.kind === 'exit' && RISK_EXITS.includes(exit.reason)) {
            expect(intents.some((i) => i.kind === 'adjust')).toBe(false);
          }
        }
      }),
    );
  });

  it('risk exit always wins when its loss is reached, whatever the rules say', () => {
    fc.assert(
      fc.property(fc.integer({ min: 8, max: 14 }), fc.constantFrom(1, -1), (n, dir) => {
        const s = step(
          busy,
          readyState(busy, { maxLossPaise: 1_000_000 }),
          market(SPOT, at('09:30')),
        ).state;
        const r = evaluate(busy, s, market(SPOT + dir * n * STEP, at('09:31')));
        expect(r.intents.map((i) => i.kind)).toEqual(['exit']);
        expect(RISK_EXITS).toContain((r.intents[0] as Extract<Intent, { kind: 'exit' }>).reason);
      }),
    );
  });

  it('the lot cap is never exceeded', () => {
    fc.assert(
      fc.property(path, fc.integer({ min: 2, max: 4 }), (moves, cap) => {
        let s = readyState(busy, { maxLots: cap, maxLossPaise: 3_000_000 });
        let spot = SPOT;
        moves.forEach((d, i) => {
          spot += d;
          s = step(busy, s, market(spot, minute(i))).state;
          const lots = s.positions.filter((p) => p.open).reduce((a, p) => a + p.lots, 0);
          expect(lots).toBeLessThanOrEqual(cap);
        });
      }),
    );
  });

  it('stale prices never produce an order', () => {
    fc.assert(
      fc.property(path, fc.nat({ max: 59 }), (moves, staleAt) => {
        let s = readyState(busy, { maxLossPaise: 3_000_000 });
        let spot = SPOT;
        moves.forEach((d, i) => {
          spot += d;
          const stale = i === staleAt;
          const m = market(spot, minute(i), stale ? { staleKeys: [spotKey(INDEX)] } : {});
          const r = step(busy, s, m);
          if (stale) expect(r.intents.every((x) => x.kind === 'alert')).toBe(true);
          s = r.state;
        });
      }),
    );
  });

  it('determinism: the same input always gives the same output and never mutates it', () => {
    fc.assert(
      fc.property(path, (moves) => {
        let s = readyState(busy, { maxLossPaise: 3_000_000 });
        let spot = SPOT;
        moves.forEach((d, i) => {
          spot += d;
          const m = market(spot, minute(i));
          const frozen = JSON.stringify(s);
          const a = evaluate(busy, s, m);
          const b = evaluate(busy, s, m);
          expect(a).toEqual(b);
          expect(JSON.stringify(s)).toBe(frozen);
          s = step(busy, s, m).state;
        });
      }),
    );
  });

  it('compiled spot levels agree with the trigger check', () => {
    fc.assert(
      fc.property(fc.integer({ min: -8 * STEP, max: 8 * STEP }), (d) => {
        const s = step(base, readyState(base), market(SPOT + 1_234, at('09:30'))).state;
        const m = market(SPOT + 1_234 + d, at('09:31'));
        const { levels } = compileTriggers(base, s, m);
        for (const rule of base.adjustments) {
          const lv = levels.find((l) => l.ruleId === rule.id);
          const price = SPOT + 1_234 + d;
          const woken =
            (lv?.above !== undefined && price >= lv.above) ||
            (lv?.below !== undefined && price <= lv.below);
          expect(woken).toBe(checkTrigger(rule.trigger, s, m).met);
        }
      }),
    );
  });
});
