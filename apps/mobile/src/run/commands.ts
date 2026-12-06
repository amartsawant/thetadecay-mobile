// The user's queued commands (start, pause, resume, stop, emergency exit, approve or skip a
// proposal, a manual adjustment, the recovery choices, intraday or carry), applied by the phone
// that runs the strategies. Each command is applied and marked done in one recorded change, so
// a restart never applies it twice. Start validates the strategy here: schema and logic, then
// against what the index lists today. Ported from the web app's shard (commands.ts).
import { STRATEGY_LIMITS } from '@optiq/config';
import {
  applyCommand,
  applyUserAction,
  checkDefinitionForIndex,
  type LifecycleCommand,
  type UserAction,
} from '@optiq/engine';
import {
  expiryPickSchema,
  holdingSchema,
  instanceCommandRequestSchema,
  runDefinition,
  validateDefinition,
  type Holding,
  type InstanceCommandRequest,
} from '@optiq/shared';
import { noticesFor } from './notify';
import type { StepContext } from './step';
import { commit, type LoadedRun } from './store';

export type PendingCommand = { id: string; request: unknown };

const SWITCHABLE = ['draft', 'validating', 'ready', 'running', 'paused'];

/** Marks a command done without changing the run (not allowed now, or a bad request). */
function markOnly(
  ctx: StepContext,
  run: LoadedRun,
  id: string,
  result: string,
  at: number,
): Promise<LoadedRun> {
  return commit(ctx.record, ctx.fund, run, run.state, { events: [], command: { id, result } }, at);
}

function userAction(r: InstanceCommandRequest): UserAction | undefined {
  switch (r.command) {
    case 'approve':
    case 'skip':
      return { kind: r.command, proposalKey: r.proposalKey };
    case 'manual':
      return { kind: 'manual', action: r.action };
    case 'retry_missing':
    case 'resume_as_is':
    case 'retry_entry':
      return { kind: r.command };
    default:
      return undefined;
  }
}

export async function applyUserCommand(
  ctx: StepContext,
  run: LoadedRun,
  cmd: PendingCommand,
  now: number,
): Promise<LoadedRun> {
  const parsed = instanceCommandRequestSchema.safeParse(cmd.request);
  const isStart =
    typeof cmd.request === 'object' &&
    cmd.request !== null &&
    (cmd.request as { command?: unknown }).command === 'start';
  if (!parsed.success && !isStart) return markOnly(ctx, run, cmd.id, 'bad_payload', now);
  const request = parsed.success ? parsed.data : null;

  if (request?.command === 'set_holding') return setHolding(ctx, run, cmd.id, request.holding, now);

  const action = request ? userAction(request) : undefined;
  if (action) {
    const r = applyUserAction(run.state, action, now);
    if (!r.ok) return markOnly(ctx, run, cmd.id, r.reason, now);
    return commit(
      ctx.record,
      ctx.fund,
      run,
      r.state,
      {
        events: [
          {
            type: 'command',
            payload: { command: request?.command, from: run.state.status, to: r.state.status },
          },
          ...r.intents.map((i) => ({ type: i.kind, payload: i })),
        ],
        notify: noticesFor(r.intents),
        command: { id: cmd.id, result: r.state.status },
      },
      now,
    );
  }

  const command = (isStart ? 'start' : request?.command) as LifecycleCommand;
  const r = applyCommand(run.state, command);
  if (!r.ok) return markOnly(ctx, run, cmd.id, `not_allowed_from_${run.state.status}`, now);
  const events = [
    { type: 'command', payload: { command, from: run.state.status, to: r.state.status } },
  ];
  let state = r.state;
  if (command === 'start') {
    const valid = validateDefinition(run.def, STRATEGY_LIMITS);
    const expiries = ctx.book.view(run.index, now).expiries;
    const issues = valid.ok ? checkDefinitionForIndex(run.def, expiries) : valid.issues;
    const outcome = applyCommand(state, issues.length ? 'validation_failed' : 'validated');
    if (outcome.ok) state = outcome.state;
    events.push({
      type: issues.length ? 'validation_failed' : 'validated',
      payload: { issues } as never,
    });
  }
  const cancelled = r.intents.flatMap((i) => (i.kind === 'cancel_legs' ? i.legKeys : []));
  return commit(
    ctx.record,
    ctx.fund,
    run,
    state,
    {
      events,
      orderStatus: cancelled.map((legKey) => ({ legKey, status: 'cancelled' as const })),
      command: { id: cmd.id, result: state.status },
    },
    now,
  );
}

/** Intraday or carry, switched while the run is live; open legs are not touched by it. */
async function setHolding(
  ctx: StepContext,
  run: LoadedRun,
  id: string,
  holding: Holding,
  now: number,
): Promise<LoadedRun> {
  if (!SWITCHABLE.includes(run.state.status)) {
    return markOnly(ctx, run, id, `not_allowed_from_${run.state.status}`, now);
  }
  if (run.holding === holding) return markOnly(ctx, run, id, 'unchanged', now);
  const next = await commit(
    ctx.record,
    ctx.fund,
    run,
    run.state,
    {
      events: [
        {
          type: 'holding_changed',
          payload: {
            from: run.holding,
            to: holding,
            openLegs: run.state.positions.filter((p) => p.open).length,
          },
        },
      ],
      holding,
      command: { id, result: holding },
    },
    now,
  );
  return { ...next, def: withHolding(run, holding) };
}

/** The run's definition with a new holding; the original is kept on the run as `base`. */
function withHolding(run: LoadedRun, holding: Holding): LoadedRun['def'] {
  const pick = expiryPickSchema.safeParse(run.expiryPick);
  return runDefinition(run.base, {
    holding: holdingSchema.parse(holding),
    expiryPick: pick.success ? pick.data : null,
  });
}
