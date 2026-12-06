import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database } from '../db/client';
import { noDatabase, testDb } from '../test/db';
import { checkAuthRateLimit, postgresRateLimiter } from './rate-limit';

describe.skipIf(noDatabase)('rate limits in Postgres', () => {
  let db: Kysely<Database>;
  beforeAll(async () => {
    db = await testDb();
  });
  afterAll(async () => db.destroy());

  it('counts within the window and then refuses with a retry time', async () => {
    const limiter = postgresRateLimiter(db);
    const key = `test:${randomUUID()}`;
    const limit = { max: 3, windowSeconds: 60 };
    for (let i = 0; i < 3; i++) expect((await limiter(key, limit)).allowed).toBe(true);
    const refused = await limiter(key, limit);
    expect(refused.allowed).toBe(false);
    if (!refused.allowed) expect(refused.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('limits sign-in by email across IPs, and keeps no address in the table', async () => {
    const limiter = postgresRateLimiter(db);
    const email = `${randomUUID()}@test.optiq.local`;
    const results = [];
    for (let i = 0; i < 6; i++) {
      results.push((await checkAuthRateLimit(limiter, 'sign-in', `10.0.0.${i}`, email)).allowed);
    }
    expect(results).toEqual([true, true, true, true, true, false]);
    const leaked = await db
      .selectFrom('rate_limits')
      .select('key')
      .where('key', 'like', `%${email}%`)
      .execute();
    expect(leaked).toEqual([]);
  });
});
