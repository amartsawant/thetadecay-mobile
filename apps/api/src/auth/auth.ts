// Sign-in, built on Better Auth like the web app (copied from its auth/auth.ts and trimmed).
// Methods: email and password with email verification and password reset, plus Continue with
// Google when Google keys are configured. The phone does not use the library's cookies: our
// routes (auth/routes.ts) call the library's functions and hand the phone a short-lived access
// token and a refresh token instead (auth/tokens.ts, auth/sessions.ts).
//
// Better Auth uses the owner database role, because it must find users before anyone is
// signed in. All other user data goes through withUser() and row-level security.
import { randomUUID } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { Kysely } from 'kysely';
import type pg from 'pg';
import { writeAudit } from '../audit/audit';
import type { Database } from '../db/client';
import type { Mailer } from '../email/mailer';
import { resetPasswordEmail, verificationEmail } from '../email/templates';
import { CLIENT_IP_HEADER } from './client-ip';
import { hashPassword, verifyPassword } from './password';

export type AuthOptions = {
  pool: pg.Pool;
  db: Kysely<Database>;
  mailer: Mailer;
  /** The API's public address. Email links point here. */
  apiUrl: string;
  secret: string;
  google?: { clientId: string; clientSecret: string };
};

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
/** How long a phone stays signed in without opening the app. */
export const SESSION_DAYS = 30;

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function createAuth(o: AuthOptions) {
  const ts = { createdAt: 'created_at', updatedAt: 'updated_at' } as const;
  return betterAuth({
    appName: 'Optiq',
    baseURL: o.apiUrl,
    basePath: '/v1/auth',
    secret: o.secret,
    trustedOrigins: [o.apiUrl],
    database: o.pool,
    telemetry: { enabled: false },
    // Rate limits are ours (auth/rate-limit.ts, counted in Postgres).
    rateLimit: { enabled: false },
    advanced: {
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      useSecureCookies: o.apiUrl.startsWith('https://'),
      database: { generateId: () => randomUUID() },
    },
    user: {
      modelName: 'users',
      fields: { emailVerified: 'email_verified', ...ts },
      // `input: false`: no sign-up or profile call can set it.
      additionalFields: {
        status: { type: 'string', required: false, input: false, defaultValue: 'active' },
      },
    },
    session: {
      modelName: 'sessions',
      fields: {
        userId: 'user_id',
        expiresAt: 'expires_at',
        ipAddress: 'ip_address',
        userAgent: 'user_agent',
        ...ts,
      },
      expiresIn: SESSION_DAYS * DAY,
      cookieCache: { enabled: false },
    },
    account: {
      modelName: 'auth_accounts',
      fields: {
        userId: 'user_id',
        accountId: 'account_id',
        providerId: 'provider_id',
        accessToken: 'access_token',
        refreshToken: 'refresh_token',
        idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        ...ts,
      },
      encryptOAuthTokens: true,
      accountLinking: { enabled: true, trustedProviders: ['google'] },
    },
    verification: {
      modelName: 'verifications',
      fields: { expiresAt: 'expires_at', ...ts },
      storeIdentifier: 'hashed',
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: false,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: HOUR,
      password: { hash: hashPassword, verify: verifyPassword },
      sendResetPassword: async ({ user, url }) => {
        await o.mailer(resetPasswordEmail(user.email, user.name, url));
      },
      onPasswordReset: async ({ user }) => {
        await writeAudit(o.db, { userId: user.id, action: 'password_reset' });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      // The link opens in a browser, not the app: confirm, then the user signs in on the phone.
      autoSignInAfterVerification: false,
      expiresIn: HOUR,
      sendVerificationEmail: async ({ user, url }) => {
        await o.mailer(verificationEmail(user.email, user.name, url));
      },
      afterEmailVerification: async (user) => {
        await writeAudit(o.db, { userId: user.id, action: 'email_verified' });
      },
    },
    socialProviders: o.google
      ? { google: { clientId: o.google.clientId, clientSecret: o.google.clientSecret } }
      : {},
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await writeAudit(o.db, { userId: user.id, action: 'sign_up' });
          },
        },
      },
      session: {
        create: {
          // A disabled account cannot sign in by any method.
          before: async (session) => {
            const user = await o.db
              .selectFrom('users')
              .select('status')
              .where('id', '=', session.userId)
              .executeTakeFirst();
            if (user?.status === 'disabled') {
              throw new APIError('FORBIDDEN', {
                message: 'This account is disabled. Contact Optiq support.',
              });
            }
          },
        },
      },
      account: {
        create: {
          before: async (account) => {
            if (account.providerId === 'google') await guardGoogleLink(o.db, account.userId);
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * Stops a pre-registration takeover: someone signs up with another person's email and a
 * password, never verifies it, and waits. When the real owner later uses Google, the accounts
 * link and the squatter's password would start working. So if the email was never verified,
 * the unverified password and its sessions are removed before Google is linked.
 */
export async function guardGoogleLink(db: Kysely<Database>, userId: string): Promise<void> {
  const user = await db
    .selectFrom('users')
    .select('email_verified')
    .where('id', '=', userId)
    .executeTakeFirst();
  if (!user || user.email_verified) return;
  const removed = await db
    .deleteFrom('auth_accounts')
    .where('user_id', '=', userId)
    .where('provider_id', '=', 'credential')
    .executeTakeFirst();
  if (Number(removed.numDeletedRows) > 0) {
    await db.deleteFrom('sessions').where('user_id', '=', userId).execute();
    await writeAudit(db, { userId, action: 'google_linked_unverified_password_removed' });
  }
}
