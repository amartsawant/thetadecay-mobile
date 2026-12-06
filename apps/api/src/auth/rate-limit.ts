// Fixed-window rate limits for sign-in, sign-up, refresh and email-sending routes. The web app
// counts these in Valkey; the mobile API has no Valkey, so they are counted in Postgres with
// one atomic upsert per check. Limited by client IP and, where the request names one, by email
// address (so one attacker cannot spread guesses over many IPs).
//
// If the database cannot be reached the check throws, and the route refuses the request
// (fails closed) rather than allow unlimited password guessing.
import { createHash } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/client';

export type Limit = { max: number; windowSeconds: number };
export type RateRule = { ip: Limit; email?: Limit };
export type RateResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };
export type RateLimiter = (key: string, limit: Limit) => Promise<RateResult>;

const MIN = 60;
const HOUR = 60 * MIN;

/** Keyed by the route name. */
export const AUTH_RATE_RULES = {
  'sign-in': {
    ip: { max: 30, windowSeconds: 15 * MIN },
    email: { max: 5, windowSeconds: 15 * MIN },
  },
  'sign-up': { ip: { max: 10, windowSeconds: HOUR }, email: { max: 3, windowSeconds: HOUR } },
  'forgot-password': {
    ip: { max: 10, windowSeconds: HOUR },
    email: { max: 3, windowSeconds: HOUR },
  },
  'resend-verification': {
    ip: { max: 10, windowSeconds: HOUR },
    email: { max: 3, windowSeconds: HOUR },
  },
  'reset-password': { ip: { max: 10, windowSeconds: 15 * MIN } },
  google: { ip: { max: 30, windowSeconds: 15 * MIN } },
  refresh: { ip: { max: 120, windowSeconds: 15 * MIN } },
} as const satisfies Record<string, RateRule>;

export type RateRuleName = keyof typeof AUTH_RATE_RULES;

export function postgresRateLimiter(db: Kysely<Database>): RateLimiter {
  return async (key, limit) => {
    const row = await sql<{ count: number; window_ends_at: Date }>`
      insert into rate_limits (key, count, window_ends_at)
      values (${key}, 1, now() + make_interval(secs => ${limit.windowSeconds}))
      on conflict (key) do update set
        count = case when rate_limits.window_ends_at <= now() then 1 else rate_limits.count + 1 end,
        window_ends_at = case when rate_limits.window_ends_at <= now()
          then excluded.window_ends_at else rate_limits.window_ends_at end
      returning count, window_ends_at`
      .execute(db)
      .then((r) => r.rows[0]);
    if (!row) throw new Error('rate limit check failed');
    // Tidy up: drop a few long-expired windows so the table stays small.
    await sql`delete from rate_limits where key in (select key from rate_limits
      where window_ends_at < now() - interval '1 hour' limit 20)`.execute(db);
    if (row.count > limit.max) {
      const left = Math.ceil((new Date(row.window_ends_at).getTime() - Date.now()) / 1000);
      return { allowed: false, retryAfterSeconds: Math.max(1, left) };
    }
    return { allowed: true };
  };
}

/** Emails are hashed in keys so the table never holds a list of addresses. */
function emailKey(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32);
}

export async function checkAuthRateLimit(
  limiter: RateLimiter,
  rule: RateRuleName,
  ip: string,
  email: string | undefined,
): Promise<RateResult> {
  const limits: RateRule = AUTH_RATE_RULES[rule];
  const byIp = await limiter(`auth:${rule}:ip:${ip}`, limits.ip);
  if (!byIp.allowed) return byIp;
  if (limits.email && email) {
    return limiter(`auth:${rule}:email:${emailKey(email)}`, limits.email);
  }
  return { allowed: true };
}
