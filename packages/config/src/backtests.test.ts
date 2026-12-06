import { describe, expect, it } from 'vitest';
import { BACKTEST_LIMITS, checkBacktestAllowed } from './backtests';

describe('backtest run limits', () => {
  it('stays a placeholder until the owner approves it', () => {
    expect(BACKTEST_LIMITS.status).toBe('unapproved');
  });

  it('gives Free 5 runs a month, one at a time', () => {
    expect(checkBacktestAllowed('free', 4, 0)).toEqual({ ok: true });
    expect(checkBacktestAllowed('free', 5, 0)).toEqual({
      ok: false,
      reason: 'quota_reached',
      used: 5,
      limit: 5,
    });
    expect(checkBacktestAllowed('free', 0, 1)).toMatchObject({ ok: false, reason: 'busy' });
  });

  it('gives Pro no monthly limit and two at a time', () => {
    expect(checkBacktestAllowed('pro', 500, 1)).toEqual({ ok: true });
    expect(checkBacktestAllowed('pro', 0, 2)).toMatchObject({ ok: false, reason: 'busy' });
  });
});
