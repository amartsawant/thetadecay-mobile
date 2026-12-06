// First-run setup: the user accepts the current risk disclosure and picks a starting capital,
// and their one paper account is created with its opening ledger line. Starting capital is
// chosen once and is free (amar, 6 Dec 2026); more is bought later. Calling it again changes
// nothing. Copied from the web app.
import { RISK_DISCLOSURE, checkStartingCapital } from '@optiq/config';
import type { OnboardingRequest, OnboardingResponse } from '@optiq/shared';
import type { UserTx } from '../db/tenant';

export type OnboardingResult =
  | { ok: true; value: OnboardingResponse }
  | { ok: false; reason: 'stale_disclosure' | 'capital_out_of_range' | 'capital_bad_step' };

export async function completeOnboarding(
  tx: UserTx,
  userId: string,
  input: OnboardingRequest,
): Promise<OnboardingResult> {
  const existing = await tx
    .selectFrom('paper_accounts')
    .select(['starting_capital_paise', 'created_at'])
    .where('user_id', '=', userId)
    .executeTakeFirst();
  if (existing) {
    return { ok: true, value: { created: false, paperAccount: toAccount(existing) } };
  }
  if (input.disclosureVersion !== RISK_DISCLOSURE.version)
    return { ok: false, reason: 'stale_disclosure' };
  const capital = checkStartingCapital(input.startingCapitalPaise);
  if (!capital.ok) {
    return {
      ok: false,
      reason: capital.reason === 'out_of_range' ? 'capital_out_of_range' : 'capital_bad_step',
    };
  }

  await tx
    .insertInto('risk_disclosure_acceptances')
    .values({ user_id: userId, disclosure_version: input.disclosureVersion })
    .onConflict((c) => c.columns(['user_id', 'disclosure_version']).doNothing())
    .execute();
  // The unique user_id makes a double submit create one account, never two.
  const inserted = await tx
    .insertInto('paper_accounts')
    .values({ user_id: userId, starting_capital_paise: input.startingCapitalPaise })
    .onConflict((c) => c.column('user_id').doNothing())
    .returning(['starting_capital_paise', 'created_at'])
    .executeTakeFirst();
  if (inserted) {
    // The account's first ledger line. The key makes a double submit write it once.
    const account = await tx
      .selectFrom('paper_accounts')
      .select('id')
      .where('user_id', '=', userId)
      .executeTakeFirstOrThrow();
    await tx
      .insertInto('ledger_entries')
      .values({
        idempotency_key: `opening:${account.id}`,
        user_id: userId,
        paper_account_id: account.id,
        kind: 'opening_capital',
        amount_paise: input.startingCapitalPaise,
        note: 'Starting paper capital',
      })
      .onConflict((c) => c.column('idempotency_key').doNothing())
      .execute();
  }
  const row =
    inserted ??
    (await tx
      .selectFrom('paper_accounts')
      .select(['starting_capital_paise', 'created_at'])
      .where('user_id', '=', userId)
      .executeTakeFirstOrThrow());
  await tx.insertInto('audit_log').values({ user_id: userId, action: 'onboarded' }).execute();
  return { ok: true, value: { created: inserted !== undefined, paperAccount: toAccount(row) } };
}

function toAccount(row: {
  starting_capital_paise: string;
  created_at: Date;
}): OnboardingResponse['paperAccount'] {
  return {
    startingCapitalPaise: Number(row.starting_capital_paise),
    // The opening amount; /v1/me gives the capital after any capital bought later.
    capitalPaise: Number(row.starting_capital_paise),
    createdAt: new Date(row.created_at).toISOString(),
  };
}
