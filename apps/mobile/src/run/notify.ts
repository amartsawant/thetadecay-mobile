// What is worth telling the user, written with the change that causes it: alerts, proposals
// waiting for approval and closed proposals (from the engine's intents), and a finished
// adjustment, a start or an end (from the change of state). Keys are the intents' own keys or
// fixed per run, so a repeated change never queues the same notice twice. Messages carry no
// prices, balances or positions. Push delivery arrives in Phase 7.
import type { InstanceState, Intent } from '@optiq/engine';

export type Notice = { key: string; type: string; message: string };

export function noticesFor(intents: readonly Intent[]): Notice[] {
  return intents.flatMap((i): Notice[] => {
    switch (i.kind) {
      case 'alert':
        return [{ key: i.key, type: `alert.${i.code}`, message: i.message }];
      case 'propose':
        return [{ key: i.key, type: 'approval.requested', message: i.reason }];
      case 'proposal_closed':
        return [{ key: i.key, type: `approval.${i.outcome}`, message: i.message }];
      default:
        return [];
    }
  });
}

const ENDED = ['stopped', 'completed', 'failed'];

export function lifecycleNotices(
  runId: string,
  prev: InstanceState,
  next: InstanceState,
): Notice[] {
  const out: Notice[] = [];
  const batch = prev.inFlight;
  if (
    batch?.kind === 'adjust' &&
    next.inFlight?.key !== batch.key &&
    next.status !== 'recovery_required'
  ) {
    out.push({
      key: `${batch.key}:done`,
      type: 'adjustment.done',
      message: batch.reason ?? 'An adjustment was made.',
    });
  }
  if (prev.status !== next.status) {
    const started = next.status === 'running' && ['ready', 'validating'].includes(prev.status);
    if (started || ENDED.includes(next.status)) {
      out.push({
        key: `${runId}:status:${next.status}`,
        type: `status.${next.status}`,
        message: started ? 'Your strategy has started.' : `Your strategy has ${next.status}.`,
      });
    }
  }
  return out;
}
