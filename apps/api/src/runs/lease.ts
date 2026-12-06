// The run lease: one phone runs a user's strategies at a time, so two phones can never both
// decide and fill. The phone renews it every minute; it lasts LEASE_MS, so a phone that goes
// quiet frees it soon after. Another phone may take it over when the user chooses to run there.
import type { RunLeaseResponse } from '@optiq/shared';
import { randomUUID } from 'node:crypto';
import type { UserTx } from '../db/tenant';

export const LEASE_MS = 3 * 60_000;

export async function takeLease(
  tx: UserTx,
  userId: string,
  deviceId: string,
  takeOver: boolean,
  now: Date,
): Promise<RunLeaseResponse> {
  const current = await tx.selectFrom('run_leases').selectAll().forUpdate().executeTakeFirst();
  const expiresAt = new Date(now.getTime() + LEASE_MS);
  const live = current && current.expires_at.getTime() > now.getTime();
  if (current && live && current.device_id !== deviceId && !takeOver) {
    const holder = await tx
      .selectFrom('devices')
      .select(['platform', 'model', 'last_seen_at'])
      .where('id', '=', current.device_id)
      .executeTakeFirst();
    return {
      held: false,
      holder: {
        platform: holder?.platform ?? 'android',
        model: holder?.model ?? null,
        lastSeenAt: new Date(holder?.last_seen_at ?? now).toISOString(),
      },
      expiresAt: current.expires_at.toISOString(),
    };
  }
  // Same phone renewing keeps its lease id; a new holder gets a new one, so the old phone's
  // writes are refused from now on.
  const leaseId =
    current && current.device_id === deviceId && live ? current.lease_id : randomUUID();
  await tx
    .insertInto('run_leases')
    .values({ user_id: userId, lease_id: leaseId, device_id: deviceId, expires_at: expiresAt })
    .onConflict((c) =>
      c.column('user_id').doUpdateSet({
        lease_id: leaseId,
        device_id: deviceId,
        expires_at: expiresAt,
        updated_at: now,
      }),
    )
    .execute();
  return { held: true, leaseId, expiresAt: expiresAt.toISOString() };
}

export async function releaseLease(tx: UserTx, deviceId: string): Promise<void> {
  await tx.deleteFrom('run_leases').where('device_id', '=', deviceId).execute();
}

/** Is `leaseId` the live lease of this phone? Locks the row until the transaction ends. */
export async function holdsLease(
  tx: UserTx,
  deviceId: string,
  leaseId: string,
  now: Date,
): Promise<boolean> {
  const row = await tx
    .selectFrom('run_leases')
    .select(['lease_id', 'device_id', 'expires_at'])
    .forUpdate()
    .executeTakeFirst();
  return (
    !!row &&
    row.lease_id === leaseId &&
    row.device_id === deviceId &&
    row.expires_at.getTime() > now.getTime()
  );
}
