import { describe, expect, it } from 'vitest';
import type { StrategyDefinition } from './definition';
import { validateDefinition } from './validate';

const limits = { maxLegs: 6, maxRules: 10, maxLots: 10 };

const good: StrategyDefinition = {
  schemaVersion: 1,
  name: 'Iron fly test',
  legs: [
    {
      id: 'SC',
      side: 'sell',
      optionType: 'CE',
      lots: 1,
      expiry: { kind: 'nearest_weekly' },
      strike: { method: 'atm', otmSteps: 0 },
    },
    {
      id: 'SP',
      side: 'sell',
      optionType: 'PE',
      lots: 1,
      expiry: { kind: 'nearest_weekly' },
      strike: { method: 'atm', otmSteps: 0 },
    },
    {
      id: 'BC',
      side: 'buy',
      optionType: 'CE',
      lots: 1,
      expiry: { kind: 'nearest_weekly' },
      strike: { method: 'beyond_leg', legId: 'SC', steps: 4 },
    },
  ],
  entry: { time: '09:30' },
  exits: { stopLoss: { kind: 'paise', paise: 500_000 }, timeExit: '15:15' },
  defaultMode: 'approval',
  adjustments: [
    {
      id: 'r1',
      name: 'Roll the call',
      enabled: true,
      priority: 1,
      cooldownMinutes: 10,
      maxRuns: 2,
      trigger: { kind: 'spot_near_short_strike', steps: 1 },
      action: { kind: 'roll_leg', legId: 'SC' },
    },
  ],
};

const hedge = good.legs[2] as StrategyDefinition['legs'][number];
const rule1 = good.adjustments[0] as StrategyDefinition['adjustments'][number];

function codes(input: unknown): string[] {
  const r = validateDefinition(input, limits);
  return r.ok ? [] : r.issues.map((i) => i.code);
}

describe('strategy validation', () => {
  it('accepts a valid strategy', () => {
    expect(validateDefinition(good, limits).ok).toBe(true);
  });

  it('refuses a strategy with no stop loss', () => {
    const exits = { timeExit: good.exits.timeExit };
    expect(codes({ ...good, exits })).toContain('schema');
  });

  it('refuses unknown fields-of-menu values and code-like input', () => {
    expect(
      codes({ ...good, legs: [{ ...good.legs[0], strike: { method: 'eval', js: '1' } }] }),
    ).toContain('schema');
    expect(codes({ ...good, schemaVersion: 2 })).toContain('schema');
  });

  it('refuses a hedge beyond a leg that does not exist or is a different type', () => {
    const legs = [...good.legs];
    legs[2] = { ...hedge, strike: { method: 'beyond_leg', legId: 'XX', steps: 2 } };
    expect(codes({ ...good, legs })).toContain('unknown_leg');
    legs[2] = { ...hedge, strike: { method: 'beyond_leg', legId: 'SP', steps: 2 } };
    expect(codes({ ...good, legs })).toContain('hedge_type_mismatch');
  });

  it('refuses two rules with the same priority', () => {
    const r2 = { ...rule1, id: 'r2' };
    expect(codes({ ...good, adjustments: [good.adjustments[0], r2] })).toContain('priority_clash');
  });

  it('refuses a rule that can never fire', () => {
    const buys = good.legs.map((l) => ({ ...l, side: 'buy' as const }));
    expect(codes({ ...good, legs: buys })).toContain('never_fires');
    const late = { ...rule1, trigger: { kind: 'time_of_day', time: '15:20' } };
    expect(codes({ ...good, adjustments: [late] })).toContain('never_fires');
  });

  it('refuses rules acting on missing legs, too many lots and an exit before entry', () => {
    const bad = { ...rule1, action: { kind: 'close_leg', legId: 'NOPE' } };
    expect(codes({ ...good, adjustments: [bad] })).toContain('unknown_leg');
    const big = good.legs.map((l) => ({ ...l, lots: 4 }));
    expect(codes({ ...good, legs: big })).toContain('too_many_lots');
    expect(codes({ ...good, exits: { ...good.exits, timeExit: '09:00' } })).toContain(
      'exit_before_entry',
    );
  });

  it('refuses more legs or rules than the limits allow', () => {
    expect(validateDefinition(good, { ...limits, maxLegs: 2 }).ok).toBe(false);
    expect(validateDefinition(good, { ...limits, maxRules: 0 }).ok).toBe(false);
  });
});

describe('layer 2 checks', () => {
  const codes = (def: StrategyDefinition): string[] => {
    const r = validateDefinition(def, limits);
    return r.ok ? [] : r.issues.map((i) => i.code);
  };
  const rule = (
    id: string,
    priority: number,
    action: StrategyDefinition['adjustments'][number]['action'],
    trigger: StrategyDefinition['adjustments'][number]['trigger'] = {
      kind: 'spot_near_short_strike',
      steps: 1,
    },
  ) => ({ id, name: id, enabled: true, priority, cooldownMinutes: 0, maxRuns: 1, trigger, action });

  it('blocks a rule that acts on a leg a higher priority closes on the same condition', () => {
    const def = {
      ...good,
      adjustments: [
        rule('A', 1, { kind: 'close_leg', legId: 'SC' } as const),
        rule('B', 2, { kind: 'roll_leg', legId: 'SC' } as const),
      ],
    };
    expect(codes(def)).toEqual(['rule_conflict']);
    // On different conditions they do not clash.
    def.adjustments[1] = rule(
      'B',
      2,
      { kind: 'roll_leg', legId: 'SC' },
      { kind: 'time_of_day', time: '11:00' },
    );
    expect(codes(def)).toEqual([]);
  });

  it('blocks adding and removing lots on the same condition, and the same action twice', () => {
    expect(
      codes({
        ...good,
        adjustments: [
          rule('A', 1, { kind: 'scale', direction: 'up', lots: 1 }),
          rule('B', 2, { kind: 'scale', direction: 'down', lots: 1 }),
        ],
      }),
    ).toEqual(['rule_conflict']);
    expect(
      codes({
        ...good,
        adjustments: [rule('A', 1, { kind: 'recenter' }), rule('B', 2, { kind: 'recenter' })],
      }),
    ).toEqual(['rule_conflict']);
  });

  it('blocks a loss rule the stop loss always beats, and per-leg exits that cannot work', () => {
    const loss = rule(
      'A',
      1,
      { kind: 'exit_all' },
      {
        kind: 'combined_pnl',
        when: 'loss_at_least',
        paise: 600_000,
      },
    );
    expect(codes({ ...good, adjustments: [loss] })).toEqual(['never_fires']);
    expect(
      codes({
        ...good,
        adjustments: [],
        exits: {
          ...good.exits,
          legExits: [
            { legId: 'XX', stopLossBps: 5_000 },
            { legId: 'SC', targetBps: 15_000 },
          ],
        },
      }),
    ).toEqual(['unknown_leg', 'never_fires']);
  });
});
