// Writes to the append-only audit log: sign-ups, sign-ins, sign-outs, password resets,
// onboarding and data-connection changes. Never put tokens, passwords or OTPs in `details`.
import type { Kysely } from 'kysely';
import type { Database } from '../db/client';

export type AuditAction =
  | 'sign_up'
  | 'sign_in'
  | 'sign_out'
  | 'email_verified'
  | 'password_reset'
  | 'onboarded'
  | 'google_linked_unverified_password_removed'
  | 'data_connected'
  | 'data_disconnected';

export type AuditEntry = {
  userId: string | null;
  action: AuditAction;
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: Record<string, string | number | boolean>;
};

export async function writeAudit(db: Kysely<Database>, entry: AuditEntry): Promise<void> {
  await db
    .insertInto('audit_log')
    .values({
      user_id: entry.userId,
      action: entry.action,
      ip_address: entry.ipAddress ?? null,
      user_agent: entry.userAgent ?? null,
      details: JSON.stringify(entry.details ?? {}),
    })
    .execute();
}
