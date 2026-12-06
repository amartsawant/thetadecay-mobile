// Starts the API process: reads env, connects to Postgres, listens, and shuts down cleanly.
import { createAuth } from './auth/auth';
import { postgresRateLimiter } from './auth/rate-limit';
import { createTokenSigner } from './auth/tokens';
import { createDb, createPool } from './db/client';
import { smtpMailer } from './email/mailer';
import { readEnv } from './env';
import { postgresCheck } from './health/checks';
import { buildServer } from './server';

const env = readEnv();
const pool = createPool(env.DATABASE_URL);
const db = createDb(pool);

const google =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
    : undefined;

const auth = createAuth({
  pool,
  db,
  mailer: smtpMailer(env.SMTP_URL, env.MAIL_FROM),
  apiUrl: env.API_URL,
  secret: env.AUTH_SECRET,
  google,
});

const app = buildServer({
  logLevel: env.LOG_LEVEL,
  trustProxyHops: env.TRUST_PROXY_HOPS,
  health: {
    version: process.env.npm_package_version ?? '0.0.0',
    checks: { postgres: postgresCheck(pool) },
  },
  account: {
    db,
    auth,
    signer: createTokenSigner(env.AUTH_SECRET),
    limiter: postgresRateLimiter(db),
    apiUrl: env.API_URL,
    googleEnabled: google !== undefined,
    allowDevelopment: env.NODE_ENV !== 'production',
  },
});

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await db.destroy();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ port: env.API_PORT, host: '0.0.0.0' });
app.log.info({ google: google ? 'on' : 'off' }, 'api ready');
