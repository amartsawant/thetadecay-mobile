// GET /v1/me: who is signed in, their plan and limits, and whether onboarding is done.
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type { Kysely } from 'kysely';
import type { Database } from '../db/client';
import { withUser } from '../db/tenant';
import { signedIn } from '../http/require-user';
import { loadMe } from './me';

export function meRoutes(
  app: FastifyInstance,
  db: Kysely<Database>,
  auth: preHandlerAsyncHookHandler,
): void {
  app.get('/v1/me', { preHandler: auth }, async (request) => {
    const { userId } = signedIn(request);
    return withUser(db, userId, (tx) => loadMe(tx, userId));
  });
}
