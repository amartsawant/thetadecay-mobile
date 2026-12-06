// User and system commands applied to an instance: start, pause, resume, stop, emergency exit
// and the rest of the lifecycle table. Pure, like evaluate(); the shard journals the result.
//
// Stop closes every open leg (Stopping), then Stopped. A user stop lets an adjustment already
// sending orders finish first; an emergency exit cancels any leg not yet filled and closes
// everything at once. A proposal waiting for approval is dropped by either, since it sent nothing.
import { openPositions } from './market';
import { transition, type LifecycleCommand } from './lifecycle';
import { cloneState } from './state';
import type { InstanceState, Intent } from './types';

export type CommandResult =
  | { ok: true; state: InstanceState; intents: Intent[] }
  | { ok: false; reason: 'not_allowed'; from: InstanceState['status']; command: LifecycleCommand };

export function applyCommand(input: InstanceState, command: LifecycleCommand): CommandResult {
  const t = transition(input.status, command);
  if (!t.ok) return { ok: false, reason: 'not_allowed', from: input.status, command };
  const state = cloneState(input);
  const intents: Intent[] = [];
  state.status = t.to;

  if (command === 'stop' || command === 'emergency_exit') {
    state.stopReason = command === 'stop' ? 'user_stop' : 'emergency_exit';
    const batch = state.inFlight;
    if (batch?.kind === 'propose') state.inFlight = null;
    if (batch && batch.kind !== 'propose' && command === 'emergency_exit') {
      const pending = batch.legs.filter((l) => l.status === 'pending');
      if (pending.length > 0) {
        intents.push({
          kind: 'cancel_legs',
          key: `${batch.key}:cancel`,
          legKeys: pending.map((l) => l.order.legKey),
        });
      }
      state.inFlight = null;
    }
    if (openPositions(state).length === 0 && state.inFlight === null) {
      const closed = transition(state.status, 'closed');
      if (closed.ok) state.status = closed.to;
    }
  }
  if (command === 'resolve') state.activeAlerts = [];
  return { ok: true, state, intents };
}
