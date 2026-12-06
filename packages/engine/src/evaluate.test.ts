import { TEST_STRATEGY } from '@optiq/config';
import { optionKey, spotKey, type StrategyDefinition } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { applyCommand } from './commands';
import { evaluate } from './evaluate';
import { applyLegResult, type LegResult } from './fills';
import { at, INDEX, market, readyState, STEP, step } from './testing';
import type { InstanceState } from './types';

const def: StrategyDefinition = TEST_STRATEGY.definition;
const SPOT = 2_400_000; // a listed strike, so ATM is exact

function entered(): InstanceState {
  const r = step(def, readyState(def), market(SPOT, at('09:30')));
  expect(r.state.status).toBe('running');
  return r.state;
}

describe('entry', () => {
  it('waits for the entry time, then sells the ATM call and put of the nearest expiry', () => {
    const before = evaluate(def, readyState(def), market(SPOT, at('09:29')));
    expect(before.intents).toEqual([]);

    const r = evaluate(def, readyState(def), market(SPOT, at('09:30')));
    expect(r.intents).toHaveLength(1);
    const enter = r.intents[0];
    expect(enter?.kind).toBe('enter');
    if (enter?.kind !== 'enter') return;
    expect(enter.orders.map((o) => [o.instrumentKey, o.side, o.quantity])).toEqual([
      [optionKey(INDEX, '2026-12-01', SPOT, 'CE'), 'sell', 50],
      [optionKey(INDEX, '2026-12-01', SPOT, 'PE'), 'sell', 50],
    ]);
    expect(r.state.inFlight?.kind).toBe('enter');
  });

  it('moves to running once both legs fill, with spot as the reference', () => {
    const s = entered();
    expect(s.positions.filter((p) => p.open)).toHaveLength(2);
    expect(s.referenceSpotPaise).toBe(SPOT);
  });

  it('does nothing while the session is closed', () => {
    const r = evaluate(def, readyState(def), market(SPOT, at('09:30'), { open: false }));
    expect(r.intents).toEqual([]);
  });
});

describe('stale prices', () => {
  it('never acts on a stale price: one alert, no orders', () => {
    const s = entered();
    const m = market(SPOT + 3 * STEP, at('10:00'), { staleKeys: [spotKey(INDEX)] });
    const r = evaluate(def, s, m);
    expect(r.intents.map((i) => i.kind)).toEqual(['alert']);
    // The same stale condition does not alert twice.
    expect(evaluate(def, r.state, m).intents).toEqual([]);
  });

  it('clears a stale alert once the market closes, when the last prices count as current', () => {
    const s = entered();
    const stale = evaluate(def, s, market(SPOT, at('15:25'), { staleKeys: [spotKey(INDEX)] }));
    expect(stale.state.activeAlerts).toEqual(['prices_stale']);
    const closed = evaluate(def, stale.state, market(SPOT, at('18:00'), { open: false }));
    expect(closed.intents).toEqual([]);
    expect(closed.state.activeAlerts).toEqual([]);
  });

  it('keeps other alerts while the market is closed', () => {
    const s = {
      ...entered(),
      activeAlerts: ['prices_stale', 'lot_cap'] as InstanceState['activeAlerts'],
    };
    const closed = evaluate(def, s, market(SPOT, at('18:00'), { open: false }));
    expect(closed.state.activeAlerts).toEqual(['lot_cap']);
  });
});

describe('adjustments', () => {
  it('rolls the call after spot rises two strikes, and only once for one crossing', () => {
    const s = entered();
    const m = market(SPOT + 2 * STEP, at('10:00'));
    const r = step(def, s, m);
    const adjust = r.intents.find((i) => i.kind === 'adjust');
    expect(adjust?.kind === 'adjust' && adjust.ruleId).toBe('rollUp');
    const calls = r.state.positions.filter((p) => p.open && p.optionType === 'CE');
    expect(calls.map((p) => p.strikePaise)).toEqual([SPOT + 2 * STEP]);
    expect(r.state.referenceSpotPaise).toBe(SPOT + 2 * STEP);
    // Same prices again: the reference moved, so nothing fires.
    expect(step(def, r.state, market(SPOT + 2 * STEP, at('10:01'))).intents).toEqual([]);
  });

  it('respects the cooldown', () => {
    // A wide stop loss, so only the cooldown can hold the second roll back.
    const wide: StrategyDefinition = {
      ...def,
      exits: { ...def.exits, stopLoss: { kind: 'paise', paise: 10_000_000 } },
    };
    const first = step(
      wide,
      readyState(wide, { maxLossPaise: 10_000_000 }),
      market(SPOT, at('09:30')),
    );
    const s = step(wide, first.state, market(SPOT + 2 * STEP, at('10:00'))).state;
    const soon = evaluate(wide, s, market(SPOT + 4 * STEP, at('10:05')));
    expect(soon.intents).toEqual([]);
    const later = evaluate(wide, s, market(SPOT + 4 * STEP, at('10:11')));
    expect(later.intents.map((i) => i.kind)).toEqual(['adjust']);
  });

  it('in approval mode proposes instead of placing orders', () => {
    let s = step(def, readyState(def, { mode: 'approval' }), market(SPOT, at('09:30'))).state;
    const r = evaluate(def, s, market(SPOT + 2 * STEP, at('10:00')));
    expect(r.intents.map((i) => i.kind)).toEqual(['propose']);
    s = r.state;
    expect(s.inFlight?.kind).toBe('propose');
  });

  it('in alert mode only alerts', () => {
    const s = step(def, readyState(def, { mode: 'alert' }), market(SPOT, at('09:30'))).state;
    const r = evaluate(def, s, market(SPOT + 2 * STEP, at('10:00')));
    expect(r.intents.map((i) => i.kind)).toEqual(['alert']);
    expect(r.state.inFlight).toBeNull();
  });
});

describe('exits', () => {
  it('a stop loss beats an adjustment rule that fires at the same time', () => {
    const s = entered();
    // A big rise: the roll rule fires and the combined loss passes the stop loss.
    const r = evaluate(def, s, market(SPOT + 10 * STEP, at('10:00')));
    expect(r.intents.map((i) => i.kind)).toEqual(['exit']);
    const exit = r.intents[0];
    expect(exit?.kind === 'exit' && exit.reason).toBe('stop_loss');
  });

  it('closes everything at the time exit and completes', () => {
    const r = step(def, entered(), market(SPOT, at('15:15', '2026-11-30')));
    // 2026-11-30 is before expiry, so this is the time exit, not the expiry square-off.
    expect(r.intents.find((i) => i.kind === 'exit')).toMatchObject({ reason: 'time_exit' });
    expect(r.state.status).toBe('completed');
  });

  it('squares off on expiry day at the set time', () => {
    const r = evaluate(def, entered(), market(SPOT, at('15:00')));
    expect(r.intents[0]).toMatchObject({ kind: 'exit', reason: 'expiry_square_off' });
  });

  it('while paused, adjustments stop but the stop loss still fires', () => {
    const paused = applyCommand(entered(), 'pause');
    if (!paused.ok) throw new Error('pause refused');
    expect(evaluate(def, paused.state, market(SPOT + 2 * STEP, at('10:00'))).intents).toEqual([]);
    const r = evaluate(def, paused.state, market(SPOT + 10 * STEP, at('10:00')));
    expect(r.intents[0]).toMatchObject({ kind: 'exit', reason: 'stop_loss' });
  });
});

describe('stop and emergency exit', () => {
  it('stop closes every open leg, then the instance is stopped', () => {
    const stopped = applyCommand(entered(), 'stop');
    if (!stopped.ok) throw new Error('stop refused');
    expect(stopped.state.status).toBe('stopping');
    const r = step(def, stopped.state, market(SPOT, at('10:00')));
    expect(r.intents[0]).toMatchObject({ kind: 'exit', reason: 'user_stop' });
    expect(r.state.status).toBe('stopped');
    expect(r.state.positions.every((p) => !p.open)).toBe(true);
  });

  it('an emergency exit on stale prices waits and says so', () => {
    const e = applyCommand(entered(), 'emergency_exit');
    if (!e.ok) throw new Error('refused');
    const stale = market(SPOT, at('10:00'), { staleKeys: [spotKey(INDEX)] });
    const r = evaluate(def, e.state, stale);
    expect(r.intents).toMatchObject([{ kind: 'alert', code: 'exit_pending_stale' }]);
    const fresh = step(def, r.state, market(SPOT, at('10:01')));
    expect(fresh.intents[0]).toMatchObject({ kind: 'exit', reason: 'emergency_exit' });
    expect(fresh.state.status).toBe('stopped');
  });

  it('stopping a ready instance with nothing open stops it at once', () => {
    const r = applyCommand(readyState(def), 'stop');
    expect(r.ok && r.state.status).toBe('stopped');
  });
});

describe('partial-fill policy', () => {
  it('retries a rejected leg once, then cancels the rest and needs recovery', () => {
    const s = entered();
    const r = step(def, s, market(SPOT + 2 * STEP, at('10:00')), new Set(['CE']));
    const kinds = r.intents.map((i) => i.kind);
    expect(kinds).toContain('retry_leg');
    expect(kinds).toContain('alert');
    expect(r.state.status).toBe('recovery_required');
    // The roll's close and open both failed; the put is untouched.
    expect(r.state.positions.filter((p) => p.open).map((p) => p.legId)).toEqual(['CE', 'PE']);
    expect(r.state.inFlight).toBeNull();
  });

  it('a duplicate fill for the same leg is ignored', () => {
    const r = evaluate(def, readyState(def), market(SPOT, at('09:30')));
    const order = r.intents[0]?.kind === 'enter' ? r.intents[0].orders[0] : undefined;
    if (!order) throw new Error('no order');
    const fill = { legKey: order.legKey, at: 1, outcome: 'filled', pricePaise: 100 } as const;
    const once = applyLegResultTwice(r.state, fill);
    expect(once.positions.filter((p) => p.open)).toHaveLength(1);
  });
});

function applyLegResultTwice(s: InstanceState, fill: LegResult): InstanceState {
  const a = applyLegResult(s, fill);
  const b = applyLegResult(a.state, fill);
  expect(b.applied).toBe(false);
  return b.state;
}
