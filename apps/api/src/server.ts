// Builds the Fastify app without starting it, so tests can call it with app.inject().
// Routes stay thin: validate, call a feature function, return.
import Fastify, { type FastifyInstance } from 'fastify';
import type { Kysely } from 'kysely';
import { accountRoutes } from './account/routes';
import type { Auth } from './auth/auth';
import { authPages } from './auth/pages';
import type { RateLimiter } from './auth/rate-limit';
import { authRoutes } from './auth/routes';
import type { TokenSigner } from './auth/tokens';
import { connectionRoutes } from './connection/routes';
import type { Database } from './db/client';
import { healthRoutes, type HealthDeps } from './health/routes';
import { requireUser } from './http/require-user';
import { meRoutes } from './me/routes';
import { loggerOptions } from './observability/logger';
import { onboardingRoutes } from './onboarding/routes';
import { runRoutes } from './runs/routes';

export type AccountDeps = {
  db: Kysely<Database>;
  auth: Auth;
  signer: TokenSigner;
  limiter: RateLimiter;
  apiUrl: string;
  googleEnabled: boolean;
  /** The clock for tokens and sessions. Tests move it. */
  now?: () => number;
  /** Development-only strategies (the test strategy) may be started. Never in production. */
  allowDevelopment?: boolean;
};

export type ServerOptions = {
  logLevel: string;
  health: HealthDeps;
  /** How many proxies in front of the API to trust for the client IP. */
  trustProxyHops?: number;
  /** Sign-in and account routes. Left out only by tests that exercise health alone. */
  account?: AccountDeps;
  /** Called for every route as it is added. Tests use it to check every route. */
  onRoute?: (route: { method: string | string[]; url: string }) => void;
};

export function buildServer(options: ServerOptions): FastifyInstance {
  const hops = options.trustProxyHops ?? 0;
  const app: FastifyInstance = Fastify({
    logger: loggerOptions(options.logLevel),
    bodyLimit: 64 * 1024,
    // Trust the nearest `hops` proxies for the client IP (Fastify counts from the socket).
    trustProxy: (_address: string, hop: number) => hop < hops,
  });

  const onRoute = options.onRoute;
  if (onRoute) app.addHook('onRoute', (r) => onRoute({ method: r.method, url: r.url }));

  app.setErrorHandler((error, request, reply) => {
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    if (statusCode >= 500) {
      request.log.error({ err: error }, 'request failed');
      // Never echo internal error details to the client.
      return reply.code(500).send({ error: 'internal_error' });
    }
    const message = error instanceof Error ? error.message : 'Bad request';
    return reply.code(statusCode).send({ error: 'bad_request', message });
  });

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');
    return payload;
  });

  healthRoutes(app, options.health);

  const account = options.account;
  if (account) {
    const sessions = { db: account.db, signer: account.signer, now: account.now ?? Date.now };
    const auth = requireUser(sessions);
    authRoutes(app, {
      ...sessions,
      auth: account.auth,
      limiter: account.limiter,
      googleEnabled: account.googleEnabled,
    });
    authPages(app, { auth: account.auth, limiter: account.limiter, apiUrl: account.apiUrl });
    meRoutes(app, account.db, auth);
    onboardingRoutes(app, account.db, auth);
    connectionRoutes(app, account.db, auth);
    accountRoutes(app, { db: account.db, limiter: account.limiter }, auth);
    runRoutes(
      app,
      { db: account.db, allowDevelopment: account.allowDevelopment ?? false, now: account.now },
      auth,
    );
  }
  return app;
}
