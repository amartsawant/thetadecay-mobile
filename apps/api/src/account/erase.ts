// Deleting an account deletes all of that user's data (hard rule; amar's decision for the web
// app, carried over), in one transaction: paper account and ledger, disclosure acceptances,
// data connection, devices, sessions, sign-in methods, pending email links and the audit log.
// Nothing about the user is kept. The phone wipes its own copy and the Keystore entry.
//
// The append-only tables refuse deletes except inside this transaction, which names the user
// in `optiq.erase_user` (migration 0002); only that user's rows can go. Runs as the owner role.
import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/client';

export async function eraseUser(db: Kysely<Database>, userId: string): Promise<boolean> {
  if (!userId) throw new Error('eraseUser needs a user id');
  return db.transaction().execute(async (tx) => {
    await sql`select set_config('optiq.erase_user', ${userId}, true)`.execute(tx);
    const user = await tx
      .selectFrom('users')
      .select('email')
      .where('id', '=', userId)
      .forUpdate()
      .executeTakeFirst();
    if (!user) return false;
    await tx.deleteFrom('audit_log').where('user_id', '=', userId).execute();
    await tx
      .deleteFrom('verifications')
      .where((eb) =>
        eb.or([eb('value', '=', userId), eb('identifier', 'like', `%${escapeLike(user.email)}%`)]),
      )
      .execute();
    // Everything else references users and goes with it (on delete cascade).
    await tx.deleteFrom('users').where('id', '=', userId).execute();
    return true;
  });
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
