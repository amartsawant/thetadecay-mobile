// Builds the full API (auth included) against the test database, with emails kept in memory,
// an in-memory rate limiter and a clock tests can move, plus helpers that sign up and sign in
// through the real routes.
import { randomUUID } from 'node:crypto';
import type { DeviceInfo, SignInResponse } from '@optiq/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Kysely } from 'kysely';
import { createAuth } from '../auth/auth';
import type { Limit, RateLimiter } from '../auth/rate-limit';
import { createTokenSigner } from '../auth/tokens';
import { createPool, type Database } from '../db/client';
import { memoryMailer, type MailMessage } from '../email/mailer';
import { buildServer } from '../server';
import { databaseUrl, testDb } from './db';

export const API_URL = 'http://localhost:4000';
export const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';
export const PASSWORD = 'correct horse battery';

export function memoryLimiter(): RateLimiter {
  const counts = new Map<string, number>();
  return async (key: string, limit: Limit) => {
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    return n > limit.max
      ? { allowed: false, retryAfterSeconds: limit.windowSeconds }
      : { allowed: true };
  };
}

export type TestApp = {
  app: FastifyInstance;
  db: Kysely<Database>;
  mail: MailMessage[];
  /** Set `ms` to move the token clock, null for the real clock. */
  clock: { ms: number | null };
  routes: { method: string; url: string }[];
  close: () => Promise<void>;
};

export async function testApp(options: { limiter?: RateLimiter } = {}): Promise<TestApp> {
  const db = await testDb();
  const mailer = memoryMailer();
  const clock: { ms: number | null } = { ms: null };
  const routes: { method: string; url: string }[] = [];
  const authPool = createPool(databaseUrl ?? '');
  const auth = createAuth({ pool: authPool, db, mailer, apiUrl: API_URL, secret: SECRET });
  const app = buildServer({
    logLevel: 'silent',
    health: { version: 'test', checks: { postgres: async () => 'ok' } },
    account: {
      db,
      auth,
      signer: createTokenSigner(SECRET),
      limiter: options.limiter ?? memoryLimiter(),
      apiUrl: API_URL,
      googleEnabled: false,
      allowDevelopment: true,
      now: () => clock.ms ?? Date.now(),
    },
    onRoute: (r) => {
      for (const method of [r.method].flat()) routes.push({ method, url: r.url });
    },
  });
  return {
    app,
    db,
    mail: mailer.sent,
    clock,
    routes,
    close: async () => {
      await app.close();
      await db.destroy();
      await authPool.end();
    },
  };
}

export function newEmail(): string {
  return `user-${randomUUID()}@test.optiq.local`;
}

export function newDevice(): DeviceInfo {
  return { installId: randomUUID(), platform: 'android', model: 'Test phone', appVersion: '0.1.0' };
}

/** The first link in the newest email sent to `to`. */
export function linkFrom(mail: MailMessage[], to: string): URL {
  const message = [...mail].reverse().find((m) => m.to === to);
  const match = message?.text.match(/https?:\/\/\S+/);
  if (!match) throw new Error(`no link emailed to ${to}`);
  return new URL(match[0]);
}

export function bearer(accessToken: string): { authorization: string } {
  return { authorization: `Bearer ${accessToken}` };
}

export async function signIn(
  t: TestApp,
  email: string,
  device = newDevice(),
  password = PASSWORD,
): Promise<LightMyRequestResponse> {
  return t.app.inject({
    method: 'POST',
    url: '/v1/auth/sign-in',
    payload: { email, password, device },
  });
}

/** Signs up, follows the email link, signs in and returns the tokens. */
export async function signUpAndIn(
  t: TestApp,
  email = newEmail(),
): Promise<SignInResponse & { email: string }> {
  const res = await t.app.inject({
    method: 'POST',
    url: '/v1/auth/sign-up',
    payload: { email, password: PASSWORD, name: 'Asha' },
  });
  if (res.statusCode !== 200) throw new Error(`sign-up failed ${res.statusCode}: ${res.body}`);
  const link = linkFrom(t.mail, email);
  const verified = await t.app.inject({ method: 'GET', url: link.pathname + link.search });
  if (verified.statusCode !== 302) throw new Error(`verify failed ${verified.statusCode}`);
  const signedIn = await signIn(t, email);
  if (signedIn.statusCode !== 200) {
    throw new Error(`sign-in failed ${signedIn.statusCode}: ${signedIn.body}`);
  }
  return { ...(signedIn.json() as SignInResponse), email };
}
