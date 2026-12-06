// The signed-in user's summary: profile, plan and limits, onboarding state.
import { PLAN_LIMITS, runningCount, type InstanceStatus } from '@optiq/config';
import type { MeResponse } from '@optiq/shared';
import type { UserTx } from '../db/tenant';
import { planOf } from './plan';

export async function loadMe(tx: UserTx, userId: string): Promise<MeResponse> {
  const user = await tx
    .selectFrom('users')
    .select(['id', 'name', 'email', 'email_verified', 'plan_code'])
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  const account = await tx
    .selectFrom('paper_accounts')
    .select(['starting_capital_paise', 'created_at'])
    .where('user_id', '=', userId)
    .executeTakeFirst();
  const capital = await tx
    .selectFrom('ledger_entries')
    .select((eb) => eb.fn.sum<string>('amount_paise').as('total'))
    .where('user_id', '=', userId)
    // Capital only: P&L, charges and margin lines are the fund's use of it, not its size.
    .where('kind', 'in', ['opening_capital', 'correction'])
    .executeTakeFirst();
  const statuses = await tx.selectFrom('runs').select('status').execute();
  const plan = planOf(user);
  const limits = PLAN_LIMITS[plan];
  return {
    user: { id: user.id, name: user.name, email: user.email, emailVerified: user.email_verified },
    plan: {
      code: plan,
      maxRunning: limits.maxRunning,
      running: runningCount(statuses.map((r) => r.status as InstanceStatus)),
      indexes: limits.indexes === 'any' ? 'any' : [...limits.indexes],
      readyMadeOnly: limits.readyMadeOnly,
      changeCapital: limits.changeCapital,
      saveDrafts: limits.saveDrafts,
    },
    onboarded: account !== undefined,
    paperAccount: account
      ? {
          startingCapitalPaise: Number(account.starting_capital_paise),
          capitalPaise: Number(capital?.total ?? 0),
          createdAt: new Date(account.created_at).toISOString(),
        }
      : null,
  };
}
