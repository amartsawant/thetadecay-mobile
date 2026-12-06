// `pnpm db:migrate`: applies every pending migration in ./migrations, in name order.
// Migrations are forward-only. Never edit one that has been merged; add a new one.
import { readEnv } from '../env';
import { createDb, createPool } from './client';
import { migrateToLatest } from './migrator';

const env = readEnv();
const db = createDb(createPool(env.DATABASE_URL));
const { error, results } = await migrateToLatest(db);
for (const r of results) {
  console.log(`${r.status === 'Success' ? 'applied' : r.status}: ${r.migrationName}`);
}
if (results.length === 0) console.log('Database is up to date (no pending migrations).');
await db.destroy();
if (error) {
  console.error('Migration failed:', error);
  process.exitCode = 1;
}
