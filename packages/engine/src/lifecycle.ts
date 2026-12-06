// The strategy instance state machine. Every allowed move is one row in TRANSITIONS; anything
// else is refused. The caller journals each accepted move with its reason. The table is the
// approved Phase 3 plan (docs/optiq_v1_phase3_plan.md, part 4).
import type { InstanceStatus } from '@optiq/config';

export type LifecycleCommand =
  | 'start' // user presses Start
  | 'validated' // validation and plan-limit check passed
  | 'validation_failed'
  | 'entered' // entry orders all filled
  | 'pause'
  | 'resume'
  | 'stop' // user stop: close open legs, then Stopped
  | 'emergency_exit' // close every open leg now
  | 'closed' // every leg closed after a stop or emergency exit
  | 'complete' // an exit rule or expiry settlement closed every leg
  | 'reenter' // an exit closed every leg and the definition enters again the same day
  | 'recovery' // an adjustment could not finish
  | 'resolve' // the user resolved recovery and the strategy carries on
  | 'fail'; // a technical error the shard cannot recover from

type Row = { from: readonly InstanceStatus[]; command: LifecycleCommand; to: InstanceStatus };

/** Running, paused, stopping and recovery_required hold positions; ready and validating do not. */
const ACTIVE: readonly InstanceStatus[] = [
  'validating',
  'ready',
  'running',
  'paused',
  'stopping',
  'recovery_required',
];

export const TRANSITIONS: readonly Row[] = [
  { from: ['draft'], command: 'start', to: 'validating' },
  { from: ['validating'], command: 'validated', to: 'ready' },
  { from: ['validating'], command: 'validation_failed', to: 'draft' },
  { from: ['ready'], command: 'entered', to: 'running' },
  { from: ['running'], command: 'pause', to: 'paused' },
  { from: ['paused'], command: 'resume', to: 'running' },
  // A stop always passes through Stopping; with nothing open it moves straight on to Stopped.
  { from: ['ready', 'running', 'paused', 'recovery_required'], command: 'stop', to: 'stopping' },
  {
    from: ['ready', 'running', 'paused', 'recovery_required'],
    command: 'emergency_exit',
    to: 'stopping',
  },
  { from: ['stopping'], command: 'closed', to: 'stopped' },
  // Risk exits still fire while paused or waiting for recovery, so those can complete too.
  { from: ['running', 'paused', 'recovery_required'], command: 'complete', to: 'completed' },
  // Re-entry (Phase 6): after a stop loss, target or trailing stop the run waits to enter again.
  { from: ['running'], command: 'reenter', to: 'ready' },
  // A batch of leg orders that cannot finish (partial-fill policy) needs a person.
  {
    from: ['ready', 'running', 'paused', 'stopping'],
    command: 'recovery',
    to: 'recovery_required',
  },
  { from: ['recovery_required'], command: 'resolve', to: 'running' },
  { from: ACTIVE, command: 'fail', to: 'failed' },
];

export const TERMINAL: readonly InstanceStatus[] = ['stopped', 'completed', 'failed'];

export type TransitionResult =
  | { ok: true; from: InstanceStatus; to: InstanceStatus }
  | { ok: false; from: InstanceStatus; command: LifecycleCommand };

export function transition(from: InstanceStatus, command: LifecycleCommand): TransitionResult {
  const row = TRANSITIONS.find((r) => r.command === command && r.from.includes(from));
  return row ? { ok: true, from, to: row.to } : { ok: false, from, command };
}
