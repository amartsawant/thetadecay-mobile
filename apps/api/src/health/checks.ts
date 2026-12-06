// Readiness check for the API's one dependency, Postgres. Returns 'ok' or 'down' and never
// throws, so a slow database cannot hang the health endpoint.
import type { DependencyStatus } from '@optiq/shared';
import type { Pool } from 'pg';

export type HealthCheck = () => Promise<DependencyStatus>;

const CHECK_TIMEOUT_MS = 2000;

async function withTimeout(work: Promise<unknown>): Promise<DependencyStatus> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), CHECK_TIMEOUT_MS);
  });
  try {
    await Promise.race([work, timeout]);
    return 'ok';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

export function postgresCheck(pool: Pool): HealthCheck {
  return () => withTimeout(pool.query('select 1'));
}
