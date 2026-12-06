// Backtest run limits (Phase 5 plan, decision 4; decision register row 19). PLACEHOLDERS marked
// `unapproved`: Free 5 runs a month, Pro no monthly limit. An identical repeat is answered from
// the stored result and never counts; a failed run never counts. Runs are counted per IST
// calendar month. Pure: no database, no clock.
import type { PlanCode } from './plans';

export type BacktestLimits = {
  /** Runs a month; null means no monthly limit. */
  monthlyRuns: number | null;
  /** Backtests queued or running at once, so one user cannot fill the pool. */
  concurrent: number;
};

export const BACKTEST_LIMITS = {
  status: 'unapproved',
  plans: {
    free: { monthlyRuns: 5, concurrent: 1 },
    pro: { monthlyRuns: null, concurrent: 2 },
  } satisfies Record<PlanCode, BacktestLimits>,
  /** Longest period one backtest may cover, in calendar days (about three years). */
  maxRangeDays: 1_100,
} as const;

export type BacktestCheck =
  | { ok: true }
  | { ok: false; reason: 'quota_reached'; used: number; limit: number }
  | { ok: false; reason: 'busy'; active: number; limit: number };

/** May a user on `plan` submit a new (not cached) backtest? */
export function checkBacktestAllowed(
  plan: PlanCode,
  usedThisMonth: number,
  active: number,
): BacktestCheck {
  const limits: BacktestLimits = BACKTEST_LIMITS.plans[plan];
  if (limits.monthlyRuns !== null && usedThisMonth >= limits.monthlyRuns) {
    return { ok: false, reason: 'quota_reached', used: usedThisMonth, limit: limits.monthlyRuns };
  }
  if (active >= limits.concurrent) {
    return { ok: false, reason: 'busy', active, limit: limits.concurrent };
  }
  return { ok: true };
}
