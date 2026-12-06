// Turns a successful sign-in into the phone's tokens, refreshes them, checks them on each
// request and signs out. One session per phone: signing in again on the same phone ends that
// phone's older session. Runs as the owner role, like the auth library.
import { sql, type Kysely } from 'kysely';
import type { AuthTokens, DeviceInfo } from '@optiq/shared';
import { writeAudit } from '../audit/audit';
import type { Database } from '../db/client';
import { SESSION_DAYS } from './auth';
import { hashRefreshToken, newRefreshToken, type TokenSigner } from './tokens';

const DAY_MS = 24 * 60 * 60 * 1000;

export type SessionDeps = { db: Kysely<Database>; signer: TokenSigner; now: () => number };

export type Issued = AuthTokens & { deviceId: string };

/**
 * `libraryToken` is the session token the auth library just created. It is replaced at once by
 * the hash of a new refresh token, so the library's own token is never usable.
 */
export async function issueTokens(
  deps: SessionDeps,
  input: {
    libraryToken: string;
    userId: string;
    device: DeviceInfo;
    ipAddress: string | null;
    userAgent: string | null;
  },
): Promise<Issued> {
  const refreshToken = newRefreshToken();
  const nowMs = deps.now();
  const result = await deps.db.transaction().execute(async (tx) => {
    const device = await tx
      .insertInto('devices')
      .values({
        user_id: input.userId,
        install_id: input.device.installId,
        platform: input.device.platform,
        model: input.device.model ?? null,
        app_version: input.device.appVersion ?? null,
      })
      .onConflict((c) =>
        c.columns(['user_id', 'install_id']).doUpdateSet({
          platform: input.device.platform,
          model: input.device.model ?? null,
          app_version: input.device.appVersion ?? null,
          last_seen_at: new Date(nowMs),
        }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
    const session = await tx
      .updateTable('sessions')
      .set({ token: hashRefreshToken(refreshToken), device_id: device.id })
      .where('token', '=', input.libraryToken)
      .where('user_id', '=', input.userId)
      .returning(['id', 'expires_at'])
      .executeTakeFirstOrThrow();
    await tx
      .deleteFrom('sessions')
      .where('device_id', '=', device.id)
      .where('id', '!=', session.id)
      .execute();
    return { deviceId: device.id, sessionId: session.id, expiresAt: new Date(session.expires_at) };
  });
  await writeAudit(deps.db, {
    userId: input.userId,
    action: 'sign_in',
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
    details: { deviceId: result.deviceId },
  });
  const access = deps.signer.sign({ sub: input.userId, sid: result.sessionId }, nowMs);
  return {
    accessToken: access.token,
    accessExpiresAt: new Date(access.exp * 1000).toISOString(),
    refreshToken,
    refreshExpiresAt: result.expiresAt.toISOString(),
    deviceId: result.deviceId,
  };
}

/** A new access token for a live session. The session's 30 days restart once a day of use. */
export async function refreshTokens(
  deps: SessionDeps,
  refreshToken: string,
): Promise<AuthTokens | null> {
  const nowMs = deps.now();
  const now = new Date(nowMs);
  const row = await deps.db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .select([
      'sessions.id',
      'sessions.user_id',
      'sessions.device_id',
      'sessions.expires_at',
      'sessions.updated_at',
    ])
    .where('sessions.token', '=', hashRefreshToken(refreshToken))
    .where('sessions.expires_at', '>', now)
    .where('users.status', '=', 'active')
    .executeTakeFirst();
  if (!row) return null;
  let expiresAt = new Date(row.expires_at);
  if (nowMs - new Date(row.updated_at).getTime() > DAY_MS) {
    expiresAt = new Date(nowMs + SESSION_DAYS * DAY_MS);
    await deps.db
      .updateTable('sessions')
      .set({ expires_at: expiresAt, updated_at: now })
      .where('id', '=', row.id)
      .execute();
  }
  if (row.device_id) {
    await deps.db
      .updateTable('devices')
      .set({ last_seen_at: now })
      .where('id', '=', row.device_id)
      .execute();
  }
  const access = deps.signer.sign({ sub: row.user_id, sid: row.id }, nowMs);
  return {
    accessToken: access.token,
    accessExpiresAt: new Date(access.exp * 1000).toISOString(),
    refreshToken,
    refreshExpiresAt: expiresAt.toISOString(),
  };
}

export type SignedIn = { userId: string; sessionId: string };

/** Checks an access token: a valid signature, not expired, and its session still live. */
export async function authenticate(
  deps: SessionDeps,
  accessToken: string,
): Promise<SignedIn | null> {
  const nowMs = deps.now();
  const claims = deps.signer.verify(accessToken, nowMs);
  if (!claims) return null;
  const live = await deps.db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .select(sql<number>`1`.as('ok'))
    .where('sessions.id', '=', claims.sid)
    .where('sessions.user_id', '=', claims.sub)
    .where('sessions.expires_at', '>', new Date(nowMs))
    .where('users.status', '=', 'active')
    .executeTakeFirst();
  return live ? { userId: claims.sub, sessionId: claims.sid } : null;
}

export async function signOut(deps: SessionDeps, who: SignedIn): Promise<void> {
  await deps.db
    .deleteFrom('sessions')
    .where('id', '=', who.sessionId)
    .where('user_id', '=', who.userId)
    .execute();
  await writeAudit(deps.db, { userId: who.userId, action: 'sign_out' });
}
