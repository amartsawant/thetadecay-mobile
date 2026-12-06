import { describe, expect, it } from 'vitest';
import { livenessSchema, readinessSchema } from '@optiq/shared';
import { buildServer } from '../server';
import type { HealthCheck } from './checks';

const ok: HealthCheck = async () => 'ok';
const down: HealthCheck = async () => 'down';

function app(postgres: HealthCheck): ReturnType<typeof buildServer> {
  return buildServer({ logLevel: 'silent', health: { version: 'test', checks: { postgres } } });
}

describe('health routes', () => {
  it('GET /health reports the process is up', async () => {
    const res = await app(down).inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(livenessSchema.parse(res.json()).status).toBe('ok');
  });

  it('GET /health/ready is ok when Postgres answers', async () => {
    const res = await app(ok).inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(readinessSchema.parse(res.json())).toEqual({ status: 'ok', checks: { postgres: 'ok' } });
  });

  it('GET /health/ready returns 503 when Postgres is down', async () => {
    const res = await app(down).inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'degraded', checks: { postgres: 'down' } });
  });

  it('hides internal error details from the client', async () => {
    const server = app(ok);
    server.get('/boom', async () => {
      throw new Error('secret internal detail');
    });
    const res = await server.inject({ method: 'GET', url: '/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('secret internal detail');
  });
});
