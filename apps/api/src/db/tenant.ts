// Runs data access as one user. Every query inside `fn` goes through Postgres row-level
// security as that user, so a bug in a query cannot return another user's rows.
// Use this for all user data; only the auth library and audit writes use the owner role.
import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from './client';

export type UserTx = Transaction<Database>;

export async function withUser<T>(
  db: Kysely<Database>,
  userId: string,
  fn: (tx: UserTx) => Promise<T>,
): Promise<T> {
  if (!userId) throw new Error('withUser needs a user id');
  return db.transaction().execute(async (tx) => {
    // Both settings are LOCAL: they end with the transaction, so a pooled connection
    // never carries one user's identity into the next request.
    await sql`set local role optiq_app`.execute(tx);
    await sql`select set_config('app.user_id', ${userId}, true)`.execute(tx);
    return fn(tx);
  });
}
