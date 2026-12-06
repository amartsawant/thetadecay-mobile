// /v1/runs: start a strategy, queue a command, the run lease, the phone's record writes, its
// state to carry on from, and the last five days of records. All under withUser (row-level
// security); the device comes from the signed-in session, never from the request body.
import {
  createInstanceRequestSchema,
  instanceCommandRequestSchema,
  recordsRequestSchema,
  runLeaseRequestSchema,
} from '@optiq/shared';
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type { Kysely } from 'kysely';
import type { Database } from '../db/client';
import { withUser } from '../db/tenant';
import { signedIn } from '../http/require-user';
import { parseOr400 } from '../http/validate';
import { createRun } from './create';
import { releaseLease, takeLease } from './lease';
import { applyChanges, RecordConflict } from './records';
import { loadRecent, loadRunStates } from './states';

export type RunDeps = {
  db: Kysely<Database>;
  allowDevelopment: boolean;
  now?: () => number;
};

const RECENT_DAYS = 5;

async function deviceOf(db: Kysely<Database>, sessionId: string): Promise<string | null> {
  const s = await db
    .selectFrom('sessions')
    .select('device_id')
    .where('id', '=', sessionId)
    .executeTakeFirst();
  return s?.device_id ?? null;
}

export function runRoutes(
  app: FastifyInstance,
  deps: RunDeps,
  auth: preHandlerAsyncHookHandler,
): void {
  const { db } = deps;
  const now = (): Date => new Date((deps.now ?? Date.now)());

  app.post('/v1/runs', { preHandler: auth }, async (request, reply) => {
    const input = await parseOr400(createInstanceRequestSchema, request.body, reply);
    if (!input) return reply;
    const { userId } = signedIn(request);
    const r = await withUser(db, userId, (tx) =>
      createRun(tx, userId, input, deps.allowDevelopment),
    );
    if (!r.ok) return reply.code(r.code).send({ error: r.error, message: r.message });
    return reply.code(201).send({ id: r.id });
  });

  app.post('/v1/runs/:id/commands', { preHandler: auth }, async (request, reply) => {
    const input = await parseOr400(instanceCommandRequestSchema, request.body, reply);
    if (!input) return reply;
    const { id } = request.params as { id: string };
    const { userId } = signedIn(request);
    const ok = await withUser(db, userId, async (tx) => {
      const run = await tx.selectFrom('runs').select('id').where('id', '=', id).executeTakeFirst();
      if (!run) return false;
      await tx
        .insertInto('run_commands')
        .values({ run_id: id, user_id: userId, request: JSON.stringify(input) })
        .execute();
      if (input.command !== 'pause' && input.command !== 'resume') {
        await tx
          .insertInto('audit_log')
          .values({
            user_id: userId,
            action: `strategy_${input.command}`,
            details: JSON.stringify({ runId: id }),
          })
          .execute();
      }
      return true;
    });
    if (!ok) return reply.code(404).send({ error: 'not_found' });
    return reply.code(202).send({ ok: true });
  });

  app.get('/v1/runs/state', { preHandler: auth }, async (request) => {
    const { userId } = signedIn(request);
    return withUser(db, userId, loadRunStates);
  });

  app.get('/v1/runs/recent', { preHandler: auth }, async (request) => {
    const { userId } = signedIn(request);
    const since = new Date(now().getTime() - RECENT_DAYS * 86_400_000);
    return withUser(db, userId, (tx) => loadRecent(tx, since));
  });

  app.post('/v1/runs/lease', { preHandler: auth }, async (request, reply) => {
    const input = await parseOr400(runLeaseRequestSchema, request.body ?? {}, reply);
    if (!input) return reply;
    const { userId, sessionId } = signedIn(request);
    const deviceId = await deviceOf(db, sessionId);
    if (!deviceId) return reply.code(409).send({ error: 'no_device' });
    return withUser(db, userId, (tx) => takeLease(tx, userId, deviceId, input.takeOver, now()));
  });

  app.delete('/v1/runs/lease', { preHandler: auth }, async (request, reply) => {
    const { userId, sessionId } = signedIn(request);
    const deviceId = await deviceOf(db, sessionId);
    if (deviceId) await withUser(db, userId, (tx) => releaseLease(tx, deviceId));
    return reply.code(204).send();
  });

  app.post(
    '/v1/runs/records',
    { preHandler: auth, bodyLimit: 2_000_000 },
    async (request, reply) => {
      const input = await parseOr400(recordsRequestSchema, request.body, reply);
      if (!input) return reply;
      const { userId, sessionId } = signedIn(request);
      const deviceId = await deviceOf(db, sessionId);
      if (!deviceId) return reply.code(409).send({ error: 'lease_lost' });
      try {
        return await withUser(db, userId, (tx) => applyChanges(tx, userId, deviceId, input, now()));
      } catch (e) {
        if (!(e instanceof RecordConflict)) throw e;
        const code = e.error === 'not_found' ? 404 : e.error === 'bad_change' ? 400 : 409;
        return reply.code(code).send({ error: e.error, ...e.detail });
      }
    },
  );
}
