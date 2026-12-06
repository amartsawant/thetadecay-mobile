// Approvals, manual adjustments and the Needs-your-help choices, through evaluate().
import { APPROVALS, TEST_STRATEGY } from '@optiq/config';
import { spotKey, type StrategyDefinition } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate';
import { applyUserAction } from './requests';
import { at, INDEX, market, readyState, STEP, step } from './testing';
import type { InstanceState } from './types';

const def: StrategyDefinition = TEST_STRATEGY.definition;
const SPOT = 2_400_000;

function proposed(): InstanceState {
  const s = step(def, readyState(def, { mode: 'approval' }), market(SPOT, at('09:30'))).state;
  const r = evaluate(def, s, market(SPOT + 2 * STEP, at('10:00')));
  expect(r.intents.map((i) => i.kind)).toEqual(['propose']);
  return r.state;
}

function act(s: InstanceState, action: Parameters<typeof applyUserAction>[1]): InstanceState {
  const r = applyUserAction(s, action, at('10:01'));
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

describe('approvals', () => {
  it('records the prices a proposal was based on and when it was made', () => {
    const s = proposed();
    expect(s.inFlight?.proposedAt).toBe(at('10:00'));
    expect(Object.keys(s.inFlight?.proposedPrices ?? {})).toHaveLength(2);
  });

  it('an approved proposal is re-checked on fresh prices, then sent once', () => {
    const s = act(proposed(), { kind: 'approve', proposalKey: proposed().inFlight?.key ?? '' });
    const r = step(def, s, market(SPOT + 2 * STEP, at('10:02')));
    const adjust = r.intents.find((i) => i.kind === 'adjust');
    expect(adjust).toMatchObject({ ruleId: 'rollUp' });
    expect(r.state.inFlight).toBeNull();
    const calls = r.state.positions.filter((p) => p.open && p.optionType === 'CE');
    expect(calls.map((p) => p.strikePaise)).toEqual([SPOT + 2 * STEP]);
    expect(step(def, r.state, market(SPOT + 2 * STEP, at('10:03'))).intents).toEqual([]);
  });

  it('approval waits while prices are stale, and never sends on them', () => {
    const p = proposed();
    const s = act(p, { kind: 'approve', proposalKey: p.inFlight?.key ?? '' });
    const r = evaluate(
      def,
      s,
      market(SPOT + 2 * STEP, at('10:02'), { staleKeys: [spotKey(INDEX)] }),
    );
    expect(r.intents.map((i) => i.kind)).toEqual(['alert']);
    expect(r.state.inFlight?.kind).toBe('propose');
  });

  it('expires after the set time, is recorded as expired, and cannot be approved after', () => {
    const p = proposed();
    const late = at('10:00') + APPROVALS.expiryMinutes * 60_000;
    const r = evaluate(def, p, market(SPOT + 2 * STEP, late));
    expect(r.intents[0]).toMatchObject({ kind: 'proposal_closed', outcome: 'expired' });
    expect(r.state.inFlight).toBeNull();
    const again = applyUserAction(
      r.state,
      { kind: 'approve', proposalKey: p.inFlight?.key ?? '' },
      late,
    );
    expect(again).toEqual({ ok: false, reason: 'no_such_proposal' });
  });

  it('an approved proposal expires too if prices never come back', () => {
    const p = proposed();
    const s = act(p, { kind: 'approve', proposalKey: p.inFlight?.key ?? '' });
    const late = at('10:00') + APPROVALS.expiryMinutes * 60_000;
    const r = evaluate(def, s, market(SPOT + 2 * STEP, late, { staleKeys: [spotKey(INDEX)] }));
    expect(r.intents.map((i) => i.kind)).toContain('proposal_closed');
    expect(r.intents.map((i) => i.kind)).not.toContain('adjust');
  });

  it('refuses when prices moved past the guard, then proposes again at the new prices', () => {
    const p = proposed();
    const s = act(p, { kind: 'approve', proposalKey: p.inFlight?.key ?? '' });
    const r = evaluate(def, s, market(SPOT + 2 * STEP + 1_000, at('10:02')));
    expect(r.intents.map((i) => i.kind)).toEqual(['proposal_closed', 'propose']);
    expect(r.intents[0]).toMatchObject({ outcome: 'refused' });
    expect(r.state.inFlight?.key).not.toBe(p.inFlight?.key);
  });

  it('skip records it, sends nothing and gives the run back', () => {
    const p = proposed();
    const r = applyUserAction(p, { kind: 'skip', proposalKey: p.inFlight?.key ?? '' }, at('10:01'));
    if (!r.ok) throw new Error(r.reason);
    expect(r.intents[0]).toMatchObject({ kind: 'proposal_closed', outcome: 'skipped' });
    expect(r.state.inFlight).toBeNull();
    expect(r.state.rules.rollUp?.runs).toBe(0);
  });

  it('refuses to approve a proposal that is not the current one', () => {
    expect(applyUserAction(proposed(), { kind: 'approve', proposalKey: 'old' }, 0)).toEqual({
      ok: false,
      reason: 'no_such_proposal',
    });
  });
});

describe('manual adjustment', () => {
  const entered = (): InstanceState =>
    step(def, readyState(def, { mode: 'alert' }), market(SPOT, at('09:30'))).state;

  it('runs through the same pipeline as a rule', () => {
    const s = act(entered(), { kind: 'manual', action: { kind: 'close_leg', legId: 'CE' } });
    const r = step(def, s, market(SPOT, at('10:02')));
    expect(r.intents.find((i) => i.kind === 'adjust')).toMatchObject({ ruleId: 'manual' });
    expect(r.state.positions.filter((p) => p.open).map((p) => p.legId)).toEqual(['PE']);
  });

  it('waits for fresh prices', () => {
    const s = act(entered(), { kind: 'manual', action: { kind: 'exit_all' } });
    const r = evaluate(def, s, market(SPOT, at('10:02'), { staleKeys: [spotKey(INDEX)] }));
    expect(r.intents.map((i) => i.kind)).toEqual(['alert']);
    expect(r.state.manualRequest).toEqual({ kind: 'exit_all' });
  });

  it('alert-only rules say which rule fired, so the user can act on it', () => {
    const r = evaluate(def, entered(), market(SPOT + 2 * STEP, at('10:00')));
    expect(r.intents[0]).toMatchObject({ kind: 'alert', code: 'rule_alert', ruleId: 'rollUp' });
  });
});

describe('needs your help', () => {
  function stuck(): InstanceState {
    const s = step(def, readyState(def), market(SPOT, at('09:30'))).state;
    // The new call of the roll is rejected twice: the batch cannot finish.
    const r = step(def, s, market(SPOT + 2 * STEP, at('10:00')), new Set(['CE']));
    expect(r.state.status).toBe('recovery_required');
    return r.state;
  }

  it('keeps the legs that did not go through', () => {
    expect(stuck().failedBatch?.orders.length).toBeGreaterThan(0);
  });

  it('retry sends exactly the missing legs again, on fresh prices', () => {
    const s = act(stuck(), { kind: 'retry_missing' });
    expect(s.status).toBe('running');
    const r = step(def, s, market(SPOT + 2 * STEP, at('10:05')));
    expect(r.intents.find((i) => i.kind === 'adjust')).toBeTruthy();
    expect(r.state.status).toBe('running');
    expect(r.state.failedBatch).toBeNull();
  });

  it('keep and resume carries on with the legs as they are', () => {
    const s = act(stuck(), { kind: 'resume_as_is' });
    expect(s.status).toBe('running');
    expect(s.failedBatch).toBeNull();
  });
});

describe('try a refused entry again now', () => {
  const refused = (): InstanceState => {
    const s = readyState(def);
    s.entryRefused = { at: at('09:30'), reason: 'r', neededPaise: 2, limitPaise: 1 };
    return s;
  };

  it('clears the refusal, so the next tick tries the entry without waiting', () => {
    const s = act(refused(), { kind: 'retry_entry' });
    expect(s.entryRefused).toBeNull();
    expect(s.status).toBe('ready');
    const r = step(def, s, market(SPOT, at('10:01')));
    expect(r.state.entered).toBe(true);
  });

  it('is refused with no refusal to clear, or once the strategy is running', () => {
    expect(applyUserAction(readyState(def), { kind: 'retry_entry' }, at('10:01'))).toEqual({
      ok: false,
      reason: 'nothing_to_retry',
    });
    const running = refused();
    running.status = 'running';
    expect(applyUserAction(running, { kind: 'retry_entry' }, at('10:01'))).toMatchObject({
      ok: false,
    });
  });
});
