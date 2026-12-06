// GET /health: the process is up (used by the host to restart a dead process).
// GET /health/ready: Postgres answers (used before sending traffic).
import type { Liveness, Readiness } from '@optiq/shared';
import type { FastifyInstance } from 'fastify';
import type { HealthCheck } from './checks';

export type HealthDeps = { version: string; checks: { postgres: HealthCheck } };

export function healthRoutes(app: FastifyInstance, deps: HealthDeps): void {
  app.get('/health', async (): Promise<Liveness> => {
    return { status: 'ok', service: 'api', version: deps.version, time: new Date().toISOString() };
  });

  app.get('/health/ready', async (_req, reply): Promise<Readiness> => {
    const postgres = await deps.checks.postgres();
    const status = postgres === 'ok' ? 'ok' : 'degraded';
    reply.code(status === 'ok' ? 200 : 503);
    return { status, checks: { postgres } };
  });
}
