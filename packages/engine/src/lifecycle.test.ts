import { INSTANCE_STATUSES } from '@optiq/config';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TERMINAL, TRANSITIONS, transition, type LifecycleCommand } from './lifecycle';

const COMMANDS: readonly LifecycleCommand[] = [
  'start',
  'validated',
  'validation_failed',
  'entered',
  'pause',
  'resume',
  'stop',
  'emergency_exit',
  'closed',
  'complete',
  'recovery',
  'resolve',
  'fail',
];

describe('instance lifecycle', () => {
  // One assertion per row of the approved table, so a change to the table shows in review.
  it.each([
    ['draft', 'start', 'validating'],
    ['validating', 'validated', 'ready'],
    ['validating', 'validation_failed', 'draft'],
    ['ready', 'entered', 'running'],
    ['running', 'pause', 'paused'],
    ['paused', 'resume', 'running'],
    ['ready', 'stop', 'stopping'],
    ['running', 'stop', 'stopping'],
    ['paused', 'stop', 'stopping'],
    ['recovery_required', 'stop', 'stopping'],
    ['running', 'emergency_exit', 'stopping'],
    ['paused', 'emergency_exit', 'stopping'],
    ['recovery_required', 'emergency_exit', 'stopping'],
    ['stopping', 'closed', 'stopped'],
    ['running', 'complete', 'completed'],
    ['paused', 'complete', 'completed'],
    ['running', 'recovery', 'recovery_required'],
    ['stopping', 'recovery', 'recovery_required'],
    ['recovery_required', 'resolve', 'running'],
    ['running', 'fail', 'failed'],
    ['stopping', 'fail', 'failed'],
  ] as const)('%s --%s--> %s', (from, command, to) => {
    expect(transition(from, command)).toEqual({ ok: true, from, to });
  });

  it('terminal states accept no command', () => {
    for (const s of TERMINAL) {
      for (const c of COMMANDS) expect(transition(s, c).ok).toBe(false);
    }
  });

  it('a draft cannot be paused, stopped or entered', () => {
    for (const c of ['pause', 'stop', 'emergency_exit', 'entered'] as const) {
      expect(transition('draft', c).ok).toBe(false);
    }
  });

  it('every row names real states and each (state, command) has at most one row', () => {
    for (const row of TRANSITIONS) {
      expect(INSTANCE_STATUSES).toContain(row.to);
      for (const f of row.from) expect(INSTANCE_STATUSES).toContain(f);
    }
    for (const s of INSTANCE_STATUSES) {
      for (const c of COMMANDS) {
        const rows = TRANSITIONS.filter((r) => r.command === c && r.from.includes(s));
        expect(rows.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('property: any command sequence stays inside the table', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...COMMANDS), { maxLength: 40 }), (commands) => {
        let status: (typeof INSTANCE_STATUSES)[number] = 'draft';
        for (const c of commands) {
          const t = transition(status, c);
          if (t.ok) {
            expect(TRANSITIONS.some((r) => r.command === c && r.from.includes(status))).toBe(true);
            status = t.to;
          }
        }
        expect(INSTANCE_STATUSES).toContain(status);
      }),
    );
  });
});
