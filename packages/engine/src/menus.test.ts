// Phase 6 layer 2 menus in the live engine: entry conditions, same-day re-entry, the trailing
// stop, per-leg exits, and the new adjustment actions. Values are made up.
import type { ActionSpec, StrategyDefinition } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { atmIvBps } from './entry';
import { evaluate } from './evaluate';
import { resolveLegs } from './strikes';
import { at, INDEX, market, readyState, STEP, step } from './testing';
import type { InstanceState, Intent } from './types';

const SPOT = 2_400_000;
const leg = (id: 'CE' | 'PE', side: 'buy' | 'sell') => ({
  id,
  side,
  optionType: id,
  lots: 1,
  expiry: { kind: 'nearest_weekly' as const },
  strike: { method: 'atm' as const, otmSteps: 0 },
});
const straddle = (
  side: 'buy' | 'sell',
  over: Partial<StrategyDefinition> = {},
): StrategyDefinition => ({
  schemaVersion: 1,
  name: 'Menus test',
  legs: [leg('CE', side), leg('PE', side)],
  entry: { time: '09:30' },
  exits: { stopLoss: { kind: 'paise', paise: 4_000_000 }, timeExit: '15:15' },
  defaultMode: 'automatic',
  adjustments: [],
  ...over,
});

function enter(def: StrategyDefinition, spot = SPOT, time = '09:30'): InstanceState {
  const r = step(def, readyState(def), market(spot, at(time)));
  expect(r.state.status).toBe('running');
  return r.state;
}

const orders = (intents: Intent[]) =>
  intents.flatMap((i) =>
    i.kind === 'enter' || i.kind === 'adjust' || i.kind === 'exit' ? i.orders : [],
  );

describe('entry conditions', () => {
  it('waits for the index level, then enters', () => {
    const def = straddle('sell', {
      entry: { time: '09:30', conditions: [{ kind: 'spot_level', op: 'above', paise: 2_450_000 }] },
    });
    expect(evaluate(def, readyState(def), market(SPOT, at('09:30'))).intents).toEqual([]);
    const r = evaluate(def, readyState(def), market(SPOT + 12 * STEP, at('09:31')));
    expect(r.intents.map((i) => i.kind)).toEqual(['enter']);
  });

  it('checks the net premium of the legs it would trade (₹150 + ₹150 here)', () => {
    const at930 = market(SPOT, at('09:30'));
    const cond = (op: 'above' | 'below') =>
      straddle('sell', {
        entry: { time: '09:30', conditions: [{ kind: 'premium_level', op, paise: 25_000 }] },
      });
    expect(evaluate(cond('above'), readyState(cond('above')), at930).intents).toHaveLength(1);
    expect(evaluate(cond('below'), readyState(cond('below')), at930).intents).toEqual([]);
  });

  it('checks the at-the-money IV, solved from the call and put prices', () => {
    const m = market(SPOT, at('09:30', '2026-11-30'));
    const def = straddle('sell');
    const legs = resolveLegs(def.legs, m, INDEX, SPOT);
    if (!legs.ok) throw new Error('legs');
    const iv = atmIvBps(legs.legs, m, INDEX, SPOT) ?? 0;
    expect(iv).toBeGreaterThan(500);
    const cond = (op: 'above' | 'below') =>
      straddle('sell', {
        entry: { time: '09:30', conditions: [{ kind: 'iv_level', op, ivBps: iv - 100 }] },
      });
    expect(evaluate(cond('above'), readyState(cond('above')), m).intents).toHaveLength(1);
    expect(evaluate(cond('below'), readyState(cond('below')), m).intents).toEqual([]);
  });
});

describe('trailing stop and re-entry', () => {
  const def = straddle('buy', {
    entry: { time: '09:30', reEntry: { maxPerDay: 1 } },
    exits: {
      stopLoss: { kind: 'paise', paise: 4_000_000 },
      timeExit: '15:15',
      trailingStop: {
        activateAt: { kind: 'paise', paise: 300_000 },
        trail: { kind: 'paise', paise: 200_000 },
      },
    },
  });

  it('follows the high, exits on the pull-back, and enters again once that day', () => {
    let s = enter(def);
    // Five strikes up: a ₹7,500 profit, above the ₹3,000 that starts the trail.
    s = step(def, s, market(SPOT + 5 * STEP, at('10:00'))).state;
    expect(s.peakPnlPaise).toBe(750_000);
    // Back to three strikes up: ₹4,500, ₹3,000 off the high, more than the ₹2,000 trail.
    const out = step(def, s, market(SPOT + 3 * STEP, at('10:30')));
    expect(out.intents.find((i) => i.kind === 'exit')).toMatchObject({ reason: 'trailing_stop' });
    expect(out.state.status).toBe('ready');
    expect(out.state.cycleBasePaise).toBe(out.state.realisedPnlPaise);
    // Enters again at the new at-the-money, with the cycle P&L starting from zero.
    const again = step(def, out.state, market(SPOT + 3 * STEP, at('10:31')));
    expect(again.state.status).toBe('running');
    expect(again.state.peakPnlPaise ?? null).toBeNull();
    // A second pull-back the same day completes the run: one re-entry a day.
    let t = step(def, again.state, market(SPOT + 8 * STEP, at('11:00'))).state;
    t = step(def, t, market(SPOT + 6 * STEP, at('11:30'))).state;
    expect(t.status).toBe('completed');
  });

  it('never re-enters after the max loss', () => {
    const s = enter({ ...def, legs: def.legs.map((l) => ({ ...l, side: 'sell' as const })) });
    const sold = { ...def, legs: def.legs.map((l) => ({ ...l, side: 'sell' as const })) };
    const r = step(
      sold,
      { ...s, config: { ...s.config, maxLossPaise: 100_000 } },
      market(SPOT + 6 * STEP, at('10:00')),
    );
    expect(r.intents.find((i) => i.kind === 'exit')).toMatchObject({ reason: 'max_loss' });
    expect(r.state.status).toBe('completed');
  });
});

describe('per-leg exits', () => {
  it('closes only the leg whose own loss reached its stop, and keeps running', () => {
    const def = straddle('sell', {
      exits: {
        stopLoss: { kind: 'paise', paise: 4_000_000 },
        timeExit: '15:15',
        legExits: [{ legId: 'CE', stopLossBps: 5_000 }],
      },
    });
    const s = enter(def);
    // Two strikes up: the call is ₹230 against ₹150 at entry, a 53% loss.
    const r = step(def, s, market(SPOT + 2 * STEP, at('10:00')));
    expect(r.intents.find((i) => i.kind === 'exit')).toMatchObject({ reason: 'leg_stop_loss' });
    expect(orders(r.intents).map((o) => [o.legId, o.effect])).toEqual([['CE', 'close']]);
    expect(r.state.status).toBe('running');
    expect(r.state.positions.filter((p) => p.open).map((p) => p.legId)).toEqual(['PE']);
  });
});

describe('new actions', () => {
  const withRule = (action: ActionSpec): StrategyDefinition =>
    straddle('sell', {
      adjustments: [
        {
          id: 'R1',
          name: 'At ten',
          enabled: true,
          priority: 1,
          cooldownMinutes: 0,
          maxRuns: 1,
          trigger: { kind: 'time_of_day', time: '10:00' },
          action,
        },
      ],
    });
  const fire = (action: ActionSpec, spot = SPOT + 2 * STEP) => {
    const def = withRule(action);
    return step(def, enter(def), market(spot, at('10:00')));
  };
  const open = (s: InstanceState) =>
    s.positions.filter((p) => p.open).map((p) => [p.legId, p.strikePaise, p.lots, p.expiry]);

  it('re-centres every leg on the new at-the-money strike', () => {
    const r = fire({ kind: 'recenter' });
    expect(open(r.state)).toEqual([
      ['CE', SPOT + 2 * STEP, 1, '2026-12-01'],
      ['PE', SPOT + 2 * STEP, 1, '2026-12-01'],
    ]);
  });

  it('shifts the sold legs in the direction the index moved', () => {
    const r = fire({ kind: 'shift_sold', direction: 'with_move', steps: 1 });
    expect(open(r.state).map((p) => p[1])).toEqual([SPOT + STEP, SPOT + STEP]);
  });

  it('adds wings beyond each sold leg: a straddle becomes an iron fly', () => {
    const r = fire({ kind: 'add_wings', steps: 4 });
    expect(open(r.state)).toEqual([
      ['CE', SPOT, 1, '2026-12-01'],
      ['PE', SPOT, 1, '2026-12-01'],
      ['CEW', SPOT + 4 * STEP, 1, '2026-12-01'],
      ['PEW', SPOT - 4 * STEP, 1, '2026-12-01'],
    ]);
    // Once winged, a second run has nothing to do.
    const def = withRule({ kind: 'add_wings', steps: 4 });
    expect(
      evaluate(
        { ...def, adjustments: def.adjustments.map((a) => ({ ...a, maxRuns: 5 })) },
        r.state,
        market(SPOT, at('10:05')),
      ).intents,
    ).toEqual([]);
  });

  it('scales lots up at the same strikes (one position, average price) and back down', () => {
    const up = fire({ kind: 'scale', direction: 'up', lots: 1 }, SPOT);
    expect(open(up.state)).toEqual([
      ['CE', SPOT, 2, '2026-12-01'],
      ['PE', SPOT, 2, '2026-12-01'],
    ]);
    expect(up.state.positions.find((p) => p.legId === 'CE')?.quantity).toBe(100);
    const def = withRule({ kind: 'scale', direction: 'down', lots: 1 });
    const down = step(
      {
        ...def,
        adjustments: def.adjustments.map((a) => ({
          ...a,
          id: 'R2',
          trigger: { kind: 'time_of_day' as const, time: '10:30' },
        })),
      },
      up.state,
      market(SPOT, at('10:30')),
    );
    expect(open(down.state).map((p) => p[2])).toEqual([1, 1]);
    expect(down.state.realisedPnlPaise).toBe(0);
  });

  it('rolls every leg to the next weekly expiry', () => {
    const r = fire({ kind: 'roll_expiry' }, SPOT);
    expect(open(r.state).map((p) => p[3])).toEqual(['2026-12-08', '2026-12-08']);
  });
});
