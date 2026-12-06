// Applies every pending migration in ./migrations, in name order. Used by `pnpm db:migrate`
// and by the database tests.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Kysely } from 'kysely';
import { FileMigrationProvider, Migrator, type MigrationResult } from 'kysely/migration';

export async function migrateToLatest<DB>(
  db: Kysely<DB>,
): Promise<{ results: MigrationResult[]; error?: unknown }> {
  const migrator = new Migrator({
    db: db as unknown as Kysely<unknown>,
    provider: new FileMigrationProvider({
      fs,
      path,
      migrationFolder: path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations'),
    }),
  });
  const { error, results } = await migrator.migrateToLatest();
  return { results: results ?? [], error };
}
