// Helpers for tests that need a real Postgres (DATABASE_URL: the service container in CI, any
// local database otherwise). The database is migrated to the latest version first. Each test
// creates its own users with random ids, so tests never depend on each other's data.
// Without DATABASE_URL these tests are skipped locally, but CI must have it.
import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import { createDb, createPool, type Database } from '../db/client';
import { migrateToLatest } from '../db/migrator';

export const databaseUrl = process.env.DATABASE_URL;
if (process.env.CI && !databaseUrl) throw new Error('CI must set DATABASE_URL for the API tests');
/** Use as `describe.skipIf(noDatabase)`. */
export const noDatabase = !databaseUrl;

export async function testDb(): Promise<Kysely<Database>> {
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  const db = createDb(createPool(databaseUrl));
  const { error } = await migrateToLatest(db);
  if (error) throw error;
  return db;
}

export async function createTestUser(
  db: Kysely<Database>,
  name = 'Test user',
): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = `${id}@test.optiq.local`;
  await db.insertInto('users').values({ id, name, email, email_verified: true }).execute();
  return { id, email };
}
