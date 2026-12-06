// Plan limits and the one function that decides whether a user may start another strategy.
// Source: docs/optiq_v1_decisions.md (Free = 1 running strategy on Nifty only; Pro = 5 running
// strategies, builder strategies included). Pure: no database, no clock.

export type PlanCode = 'free' | 'pro';

/** Index codes are owned by the index profiles (Phase 2); Phase 1 only needs to name them. */
export type IndexCode = string;

export type PlanLimits = {
  /** Strategies that may be running at once. */
  maxRunning: number;
  /** Indexes a strategy may run on; 'any' means every supported index. */
  indexes: readonly IndexCode[] | 'any';
  /** Only ready-made (official) strategies, not the user's own builder strategies. */
  readyMadeOnly: boolean;
  /**
   * May change the paper account's capital for free in Settings. Mobile: nobody may, Pro
   * included; starting capital is chosen once at sign-up and more is bought (amar, 6 Dec 2026).
   * Replaces the web app's 30 Nov 2026 decision (Pro only).
   */
  changeCapital: boolean;
  /** May save private builder drafts, and copy a listing into one (amar, 30 Nov 2026: Free too). */
  saveDrafts: boolean;
};

export const PLAN_LIMITS: Readonly<Record<PlanCode, PlanLimits>> = {
  // Free may build and save private drafts (amar, 30 Nov 2026), but not save versions, backtest,
  // run or publish builder strategies (amar, Phase 6 decision 3, 29 Nov 2026).
  free: {
    maxRunning: 1,
    indexes: ['NIFTY'],
    readyMadeOnly: true,
    changeCapital: false,
    saveDrafts: true,
  },
  pro: {
    maxRunning: 5,
    indexes: 'any',
    readyMadeOnly: false,
    changeCapital: false,
    saveDrafts: true,
  },
};

/** Strategy instance states, from the build reference. */
export const INSTANCE_STATUSES = [
  'draft',
  'validating',
  'ready',
  'running',
  'paused',
  'stopping',
  'stopped',
  'completed',
  'failed',
  'recovery_required',
] as const;
export type InstanceStatus = (typeof INSTANCE_STATUSES)[number];

/**
 * States that use up a plan slot. Stopped, completed and failed never count (owner decision).
 * Paused, stopping and recovery_required count because they still hold paper positions,
 * validating counts so two quick starts cannot both slip under the limit, and ready counts so
 * several strategies cannot sit waiting for their entry time (approved in the Phase 3 plan).
 * ASSUMPTION, raised with the owner: paused and recovery_required counting.
 */
const COUNTED: ReadonlySet<InstanceStatus> = new Set([
  'validating',
  'ready',
  'running',
  'paused',
  'stopping',
  'recovery_required',
]);

export function countsTowardLimit(status: InstanceStatus): boolean {
  return COUNTED.has(status);
}

export type StartCandidate = { index: IndexCode; readyMade: boolean };

export type StartCheck =
  | { ok: true; used: number; limit: number }
  | { ok: false; reason: 'limit_reached'; used: number; limit: number }
  | { ok: false; reason: 'index_not_in_plan'; index: IndexCode; allowed: readonly IndexCode[] }
  | { ok: false; reason: 'builder_not_in_plan' };

export function runningCount(statuses: readonly InstanceStatus[]): number {
  return statuses.filter(countsTowardLimit).length;
}

/** May a user on `plan`, whose instances are in `statuses`, start `candidate`? */
export function checkStartAllowed(
  plan: PlanCode,
  statuses: readonly InstanceStatus[],
  candidate: StartCandidate,
): StartCheck {
  const limits = PLAN_LIMITS[plan];
  if (limits.readyMadeOnly && !candidate.readyMade) {
    return { ok: false, reason: 'builder_not_in_plan' };
  }
  if (limits.indexes !== 'any' && !limits.indexes.includes(candidate.index)) {
    return {
      ok: false,
      reason: 'index_not_in_plan',
      index: candidate.index,
      allowed: limits.indexes,
    };
  }
  const used = runningCount(statuses);
  if (used >= limits.maxRunning) {
    return { ok: false, reason: 'limit_reached', used, limit: limits.maxRunning };
  }
  return { ok: true, used, limit: limits.maxRunning };
}
