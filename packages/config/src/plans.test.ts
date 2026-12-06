import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  INSTANCE_STATUSES,
  PLAN_LIMITS,
  checkStartAllowed,
  countsTowardLimit,
  runningCount,
  type InstanceStatus,
  type PlanCode,
} from './plans';

const status = fc.constantFrom(...INSTANCE_STATUSES);
const statuses = fc.array(status, { maxLength: 20 });
const plan = fc.constantFrom<PlanCode>('free', 'pro');
const index = fc.constantFrom('NIFTY', 'BANKNIFTY', 'SENSEX', 'FINNIFTY');

describe('plan limits', () => {
  it('Free allows one running ready-made strategy on Nifty', () => {
    expect(checkStartAllowed('free', [], { index: 'NIFTY', readyMade: true })).toEqual({
      ok: true,
      used: 0,
      limit: 1,
    });
    expect(checkStartAllowed('free', ['running'], { index: 'NIFTY', readyMade: true })).toEqual({
      ok: false,
      reason: 'limit_reached',
      used: 1,
      limit: 1,
    });
  });

  it('Free blocks other indexes and builder strategies', () => {
    expect(checkStartAllowed('free', [], { index: 'BANKNIFTY', readyMade: true })).toMatchObject({
      ok: false,
      reason: 'index_not_in_plan',
    });
    expect(checkStartAllowed('free', [], { index: 'NIFTY', readyMade: false })).toEqual({
      ok: false,
      reason: 'builder_not_in_plan',
    });
  });

  it('Pro allows five running strategies, builder ones included, on any index', () => {
    const four: InstanceStatus[] = ['running', 'running', 'paused', 'running'];
    expect(checkStartAllowed('pro', four, { index: 'SENSEX', readyMade: false }).ok).toBe(true);
    expect(
      checkStartAllowed('pro', [...four, 'running'], { index: 'NIFTY', readyMade: true }),
    ).toEqual({ ok: false, reason: 'limit_reached', used: 5, limit: 5 });
  });

  it('stopped, completed and failed instances never count', () => {
    for (const s of ['stopped', 'completed', 'failed', 'draft'] as const) {
      expect(countsTowardLimit(s)).toBe(false);
    }
  });

  it('a strategy waiting for its entry time (ready) counts', () => {
    expect(countsTowardLimit('ready')).toBe(true);
    expect(checkStartAllowed('free', ['ready'], { index: 'NIFTY', readyMade: true }).ok).toBe(
      false,
    );
  });

  it('property: allowed exactly when the counted instances are under the limit', () => {
    fc.assert(
      fc.property(plan, statuses, index, fc.boolean(), (p, list, idx, readyMade) => {
        const result = checkStartAllowed(p, list, { index: idx, readyMade });
        const limits = PLAN_LIMITS[p];
        const eligible =
          (!limits.readyMadeOnly || readyMade) &&
          (limits.indexes === 'any' || limits.indexes.includes(idx));
        expect(result.ok).toBe(eligible && runningCount(list) < limits.maxRunning);
      }),
    );
  });

  it('property: adding stopped instances never changes the answer', () => {
    fc.assert(
      fc.property(plan, statuses, fc.nat(10), index, (p, list, extra, idx) => {
        const candidate = { index: idx, readyMade: true };
        const more = [...list, ...Array<InstanceStatus>(extra).fill('stopped')];
        expect(checkStartAllowed(p, more, candidate)).toEqual(
          checkStartAllowed(p, list, candidate),
        );
      }),
    );
  });

  it('property: starting one at a time never goes past the limit', () => {
    fc.assert(
      fc.property(plan, fc.nat(12), (p, attempts) => {
        const running: InstanceStatus[] = [];
        for (let i = 0; i < attempts; i++) {
          if (checkStartAllowed(p, running, { index: 'NIFTY', readyMade: true }).ok) {
            running.push('running');
          }
        }
        expect(running.length).toBeLessThanOrEqual(PLAN_LIMITS[p].maxRunning);
      }),
    );
  });
});
