// POST /v1/account/delete: deletes the signed-in user's account and all of its data, after
// the typed confirmation and, when the account has a password, the password. Attempts are
// rate limited per user, so the endpoint cannot be used to guess a password.
import { deleteAccountRequestSchema } from '@optiq/shared';
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type { Kysely } from 'kysely';
import type { RateLimiter } from '../auth/rate-limit';
import { verifyPassword } from '../auth/password';
import type { Database } from '../db/client';
import { signedIn } from '../http/require-user';
import { parseOr400 } from '../http/validate';
import { eraseUser } from './erase';

const ATTEMPTS = { max: 5, windowSeconds: 15 * 60 };

export function accountRoutes(
  app: FastifyInstance,
  deps: { db: Kysely<Database>; limiter: RateLimiter },
  auth: preHandlerAsyncHookHandler,
): void {
  app.post('/v1/account/delete', { preHandler: auth }, async (request, reply) => {
    const input = await parseOr400(deleteAccountRequestSchema, request.body, reply);
    if (!input) return reply;
    const { userId } = signedIn(request);
    const limited = await deps.limiter(`rl:account-delete:${userId}`, ATTEMPTS);
    if (!limited.allowed) {
      return reply
        .code(429)
        .header('retry-after', String(limited.retryAfterSeconds))
        .send({ error: 'rate_limited', message: 'Too many attempts. Please wait and try again.' });
    }
    const credential = await deps.db
      .selectFrom('auth_accounts')
      .select('password')
      .where('user_id', '=', userId)
      .where('provider_id', '=', 'credential')
      .executeTakeFirst();
    if (credential?.password) {
      const ok =
        input.password !== undefined &&
        (await verifyPassword({ hash: credential.password, password: input.password }));
      if (!ok) {
        return reply
          .code(403)
          .send({ error: 'wrong_password', message: 'That password is not right.' });
      }
    }
    await eraseUser(deps.db, userId);
    request.log.info('account deleted');
    return reply.code(204).send();
  });
}
