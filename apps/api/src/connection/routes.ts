// GET, PUT and DELETE /v1/data-connection: which market-data source the user's phone is
// connected to and the day its token expires (for reminders at 30, 7 and 1 days, Phase 7).
//
// Hard rule: the token itself stays in the phone's Keystore. The request schema is strict, so a
// body carrying any other field, a token included, is refused before anything is stored.
import { dataConnectionRequestSchema, type DataConnectionResponse } from '@optiq/shared';
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/client';
import { withUser, type UserTx } from '../db/tenant';
import { signedIn } from '../http/require-user';
import { parseOr400 } from '../http/validate';

async function load(tx: UserTx): Promise<DataConnectionResponse> {
  const row = await tx
    .selectFrom('data_connections')
    .select([
      'source',
      sql<string>`to_char(expires_on, 'YYYY-MM-DD')`.as('expires_on'),
      'connected_at',
    ])
    .executeTakeFirst();
  return {
    connection: row
      ? {
          source: row.source,
          expiresOn: row.expires_on,
          connectedAt: new Date(row.connected_at).toISOString(),
        }
      : null,
  };
}

export function connectionRoutes(
  app: FastifyInstance,
  db: Kysely<Database>,
  auth: preHandlerAsyncHookHandler,
): void {
  app.get('/v1/data-connection', { preHandler: auth }, async (request) => {
    const { userId } = signedIn(request);
    return withUser(db, userId, load);
  });

  app.put('/v1/data-connection', { preHandler: auth }, async (request, reply) => {
    const input = await parseOr400(dataConnectionRequestSchema, request.body, reply);
    if (!input) return reply;
    const { userId } = signedIn(request);
    return withUser(db, userId, async (tx) => {
      await tx
        .insertInto('data_connections')
        .values({ user_id: userId, source: input.source, expires_on: input.expiresOn })
        .onConflict((c) =>
          c.column('user_id').doUpdateSet({
            source: input.source,
            expires_on: input.expiresOn,
            updated_at: new Date(),
          }),
        )
        .execute();
      await tx
        .insertInto('audit_log')
        .values({
          user_id: userId,
          action: 'data_connected',
          details: JSON.stringify({ source: input.source, expiresOn: input.expiresOn }),
        })
        .execute();
      return load(tx);
    });
  });

  app.delete('/v1/data-connection', { preHandler: auth }, async (request, reply) => {
    const { userId } = signedIn(request);
    await withUser(db, userId, async (tx) => {
      const removed = await tx.deleteFrom('data_connections').executeTakeFirst();
      if (Number(removed.numDeletedRows) > 0) {
        await tx
          .insertInto('audit_log')
          .values({ user_id: userId, action: 'data_disconnected' })
          .execute();
      }
    });
    return reply.code(204).send();
  });
}
