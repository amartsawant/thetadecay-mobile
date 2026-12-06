// Hard rule: the user's market-data token never reaches the server. No column may hold it.
// Every column whose name mentions a token is listed here with what it holds; a new one fails
// this test until someone checks it and adds it with a reason.
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import type { Database } from './client';
import { noDatabase, testDb } from '../test/db';

const ALLOWED = {
  'sessions.token': 'SHA-256 of our own refresh token',
  'auth_accounts.access_token': 'Google sign-in (encrypted by the auth library)',
  'auth_accounts.refresh_token': 'Google sign-in (encrypted by the auth library)',
  'auth_accounts.id_token': 'Google sign-in',
  'auth_accounts.access_token_expires_at': 'Google sign-in',
  'auth_accounts.refresh_token_expires_at': 'Google sign-in',
  'run_orders.leg_key': "the engine's idempotency key of a paper order leg",
  'run_orders.intent_key': "the engine's idempotency key of a decision",
  'run_orders.instrument_key': "the app's own instrument name, like NIFTY:2026-12-08:24500:CE",
};

describe.skipIf(noDatabase)('database schema', () => {
  let db: Kysely<Database>;
  beforeAll(async () => {
    db = await testDb();
  });
  afterAll(async () => db.destroy());

  it('has no column for a market-data token', async () => {
    const res = await sql<{ name: string }>`
      select table_name || '.' || column_name as name from information_schema.columns
      where table_schema = 'public' and (column_name ilike '%token%' or column_name ilike '%key%'
        or column_name ilike '%secret%')
        and table_name not in ('kysely_migration', 'kysely_migration_lock')`.execute(db);
    const names = res.rows.map((r) => r.name).filter((n) => n !== 'rate_limits.key');
    const idempotency = names.filter((n) => n.endsWith('.idempotency_key'));
    expect(names.filter((n) => !idempotency.includes(n)).sort()).toEqual(
      Object.keys(ALLOWED).sort(),
    );
  });
});
