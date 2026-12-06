// Starting a strategy: checks the plan, the paper fund and the lot cap, then creates the run in
// `validating` with a queued start command. The phone that holds the run lease applies the
// start (it runs the engine); the server never changes a run's engine state itself.
import {
  checkStartAllowed,
  PLAN_LIMITS,
  STRATEGY_LIMITS,
  type InstanceStatus,
  type PlanCode,
} from '@optiq/config';
import { canPickExpiry, type CreateInstanceRequest } from '@optiq/shared';
import { sql } from 'kysely';
import type { UserTx } from '../db/tenant';
import { planOf } from '../me/plan';
import { findStrategy } from './catalog';

export type CreateResult =
  { ok: true; id: string } | { ok: false; code: number; error: string; message: string };

const fail = (code: number, error: string, message: string): CreateResult => ({
  ok: false,
  code,
  error,
  message,
});

/** Capital of the paper fund: opening capital and corrections, from the ledger. */
export async function fundCapital(tx: UserTx): Promise<number> {
  const r = await tx
    .selectFrom('ledger_entries')
    .select((eb) => eb.fn.sum<string>('amount_paise').as('total'))
    .where('kind', 'in', ['opening_capital', 'correction'])
    .executeTakeFirst();
  return Number(r?.total ?? 0);
}

export function planMessage(reason: string, plan: PlanCode): string {
  if (reason === 'limit_reached')
    return `Your plan allows ${PLAN_LIMITS[plan].maxRunning} running strategies.`;
  if (reason === 'index_not_in_plan') return 'Your plan does not include this index.';
  return 'Your plan includes ready-made strategies only.';
}

export async function createRun(
  tx: UserTx,
  userId: string,
  input: CreateInstanceRequest,
  allowDevelopment: boolean,
): Promise<CreateResult> {
  // One start at a time per user, so two quick starts cannot both pass the plan limit.
  await sql`select pg_advisory_xact_lock(hashtext(${`start:${userId}`}))`.execute(tx);
  const strategy = findStrategy(input.definitionId, allowDevelopment);
  if (!strategy) return fail(404, 'not_found', 'No such strategy.');
  const account = await tx.selectFrom('paper_accounts').select('id').executeTakeFirst();
  if (!account) return fail(409, 'not_onboarded', 'Set up your paper account first.');
  const fund = await fundCapital(tx);
  if (input.maxLossPaise > fund) {
    return fail(400, 'max_loss_too_high', 'Maximum loss is more than your paper fund.');
  }
  const user = await tx.selectFrom('users').select('plan_code').executeTakeFirstOrThrow();
  const plan = planOf(user);
  const statuses = (await tx.selectFrom('runs').select('status').execute()).map(
    (r) => r.status as InstanceStatus,
  );
  const check = checkStartAllowed(plan, statuses, { index: input.index, readyMade: true });
  if (!check.ok) return fail(409, check.reason, planMessage(check.reason, plan));
  const def = strategy.definition;
  if (input.expiryPick && !canPickExpiry(def)) {
    const message = 'This strategy picks its expiry by days to expiry, so it cannot be changed.';
    return fail(400, 'expiry_fixed', message);
  }
  const lots = input.lots ?? 1;
  const totalLots = def.legs.reduce((sum, l) => sum + l.lots, 0) * lots;
  if (totalLots > STRATEGY_LIMITS.maxLots) {
    return fail(
      400,
      'too_many_lots',
      `That is ${totalLots} lots; a strategy may hold at most ${STRATEGY_LIMITS.maxLots}.`,
    );
  }
  const run = await tx
    .insertInto('runs')
    .values({
      user_id: userId,
      paper_account_id: account.id,
      definition_id: input.definitionId,
      definition: JSON.stringify(def),
      index_code: input.index,
      mode: input.mode ?? def.defaultMode,
      capital_paise: fund,
      max_loss_paise: input.maxLossPaise,
      max_lots: STRATEGY_LIMITS.maxLots,
      lot_multiplier: lots,
      holding: input.holding ?? null,
      expiry_pick: input.expiryPick ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await tx
    .insertInto('run_commands')
    .values({
      run_id: run.id,
      user_id: userId,
      request: JSON.stringify({ command: 'start' }),
    })
    .execute();
  await tx
    .insertInto('audit_log')
    .values({
      user_id: userId,
      action: 'strategy_started',
      details: JSON.stringify({ runId: run.id, definitionId: input.definitionId }),
    })
    .execute();
  return { ok: true, id: run.id };
}
