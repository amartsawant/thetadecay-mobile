// The phone's sign-in routes under /v1/auth. Each validates its body with Zod, checks the rate
// limit, then calls the auth library's function directly; none of the library's own HTTP routes
// are exposed except the two that email links open (auth/pages.ts).
import {
  emailOnlyRequestSchema,
  googleSignInRequestSchema,
  refreshRequestSchema,
  signInRequestSchema,
  signUpRequestSchema,
  type DeviceInfo,
} from '@optiq/shared';
import { isAPIError } from 'better-auth/api';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { parseOr400 } from '../http/validate';
import { requireUser, signedIn } from '../http/require-user';
import type { Auth } from './auth';
import { EMAIL_CONFIRMED_PATH, NEW_PASSWORD_PATH } from './pages';
import { allowed, forwardHeaders } from './guard';
import type { RateLimiter } from './rate-limit';
import { issueTokens, refreshTokens, signOut, type SessionDeps } from './sessions';

export type AuthRouteDeps = SessionDeps & {
  auth: Auth;
  limiter: RateLimiter;
  googleEnabled: boolean;
};

export function authRoutes(app: FastifyInstance, deps: AuthRouteDeps): void {
  app.get('/v1/auth/options', async () => ({ google: deps.googleEnabled }));

  app.post('/v1/auth/sign-up', async (request, reply) => {
    const input = await parseOr400(signUpRequestSchema, request.body, reply);
    if (!input || !(await allowed(deps, request, reply, 'sign-up', input.email))) return reply;
    return library(reply, async () => {
      await deps.auth.api.signUpEmail({
        body: { ...input, callbackURL: EMAIL_CONFIRMED_PATH },
        headers: forwardHeaders(request),
      });
      return reply.send({ ok: true });
    });
  });

  app.post('/v1/auth/sign-in', async (request, reply) => {
    const input = await parseOr400(signInRequestSchema, request.body, reply);
    if (!input || !(await allowed(deps, request, reply, 'sign-in', input.email))) return reply;
    return library(reply, async () => {
      const result = await deps.auth.api.signInEmail({
        body: { email: input.email, password: input.password, callbackURL: EMAIL_CONFIRMED_PATH },
        headers: forwardHeaders(request),
      });
      return reply.send(await finish(deps, request, result, input.device));
    });
  });

  app.post('/v1/auth/google', async (request, reply) => {
    if (!deps.googleEnabled) return reply.code(404).send({ error: 'not_found' });
    const input = await parseOr400(googleSignInRequestSchema, request.body, reply);
    if (!input || !(await allowed(deps, request, reply, 'google', undefined))) return reply;
    return library(reply, async () => {
      const result = await deps.auth.api.signInSocial({
        body: { provider: 'google', idToken: { token: input.idToken } },
        headers: forwardHeaders(request),
      });
      if (!('token' in result) || typeof result.token !== 'string' || !('user' in result)) {
        return reply.code(401).send({ error: 'google_failed' });
      }
      return reply.send(await finish(deps, request, result, input.device));
    });
  });

  app.post('/v1/auth/refresh', async (request, reply) => {
    const input = await parseOr400(refreshRequestSchema, request.body, reply);
    if (!input || !(await allowed(deps, request, reply, 'refresh', undefined))) return reply;
    const tokens = await refreshTokens(deps, input.refreshToken);
    if (!tokens) return reply.code(401).send({ error: 'signed_out' });
    return reply.send(tokens);
  });

  app.post('/v1/auth/sign-out', { preHandler: requireUser(deps) }, async (request, reply) => {
    await signOut(deps, signedIn(request));
    return reply.code(204).send();
  });

  // Both answer the same whether or not the address has an account.
  app.post('/v1/auth/resend-verification', async (request, reply) => {
    const input = await parseOr400(emailOnlyRequestSchema, request.body, reply);
    const rule = 'resend-verification';
    if (!input || !(await allowed(deps, request, reply, rule, input.email))) return reply;
    return library(reply, async () => {
      await deps.auth.api.sendVerificationEmail({
        body: { email: input.email, callbackURL: EMAIL_CONFIRMED_PATH },
        headers: forwardHeaders(request),
      });
      return reply.send({ ok: true });
    });
  });

  app.post('/v1/auth/forgot-password', async (request, reply) => {
    const input = await parseOr400(emailOnlyRequestSchema, request.body, reply);
    if (!input || !(await allowed(deps, request, reply, 'forgot-password', input.email))) {
      return reply;
    }
    return library(reply, async () => {
      await deps.auth.api.requestPasswordReset({
        body: { email: input.email, redirectTo: NEW_PASSWORD_PATH },
        headers: forwardHeaders(request),
      });
      return reply.send({ ok: true });
    });
  });
}

/** After the library signs someone in: register the phone and hand it the tokens. */
async function finish(
  deps: AuthRouteDeps,
  request: FastifyRequest,
  result: { token: string; user: { id: string; name: string; email: string } },
  device: DeviceInfo,
) {
  const issued = await issueTokens(deps, {
    libraryToken: result.token,
    userId: result.user.id,
    device,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] ?? null,
  });
  return {
    ...issued,
    user: { id: result.user.id, name: result.user.name, email: result.user.email },
  };
}

/** Turns the library's errors (wrong password, unverified email, ...) into plain answers. */
async function library(reply: FastifyReply, work: () => Promise<FastifyReply>) {
  try {
    return await work();
  } catch (err) {
    if (!isAPIError(err)) throw err;
    const status = err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 400;
    const code = typeof err.body?.code === 'string' ? err.body.code.toLowerCase() : 'auth_error';
    return reply.code(status).send({ error: code, message: err.body?.message ?? err.message });
  }
}
