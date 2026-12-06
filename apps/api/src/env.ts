// Reads and validates the API's environment once at start-up, so a missing or malformed
// setting stops the process with a clear message instead of failing later.
// Trimmed from the web app's API: no Valkey (rate limits are counted in Postgres), no admin
// panel and no web push yet.
import { z } from 'zod';

/** The value in .env.example starts with this; production refuses it. */
export const DEV_SECRET_PREFIX = 'dev-only-';

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    API_PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.url(),
    /** The API's public address. Email links (confirm email, reset password) point here. */
    API_URL: z.url().default('http://localhost:4000'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
    AUTH_SECRET: z
      .string()
      .min(32, 'must be at least 32 characters (try: openssl rand -base64 32)'),
    /** Google's web client: the phone's Google sign-in issues ID tokens for this client. */
    GOOGLE_CLIENT_ID: optional(z.string()),
    GOOGLE_CLIENT_SECRET: optional(z.string()),
    SMTP_URL: z.url().default('smtp://localhost:1025'),
    MAIL_FROM: z.string().min(3).default('Optiq <no-reply@optiq.local>'),
  })
  .refine((e) => Boolean(e.GOOGLE_CLIENT_ID) === Boolean(e.GOOGLE_CLIENT_SECRET), {
    message: 'set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither',
    path: ['GOOGLE_CLIENT_ID'],
  })
  .refine((e) => e.NODE_ENV !== 'production' || !e.AUTH_SECRET.startsWith(DEV_SECRET_PREFIX), {
    message: 'the development placeholder cannot be used in production',
    path: ['AUTH_SECRET'],
  })
  .refine((e) => e.NODE_ENV !== 'production' || e.API_URL.startsWith('https://'), {
    message: 'must be https in production',
    path: ['API_URL'],
  });

export type ApiEnv = z.infer<typeof envSchema>;

export function readEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Only names and reasons are printed, never values, so secrets cannot leak here.
    const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment. Check your .env file:\n${problems.join('\n')}`);
  }
  return result.data;
}
