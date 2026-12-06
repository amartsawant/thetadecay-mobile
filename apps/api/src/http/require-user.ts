// Resolves the signed-in user from the phone's access token (Authorization: Bearer) for the
// /v1 data routes. No cookies are read, so there is no cross-site request to guard against.
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { authenticate, type SessionDeps, type SignedIn } from '../auth/sessions';

declare module 'fastify' {
  interface FastifyRequest {
    signedIn?: SignedIn;
  }
}

export function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 && token.length <= 2048 ? token : null;
}

export function requireUser(deps: SessionDeps): preHandlerAsyncHookHandler {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const token = bearerToken(request);
    const who = token ? await authenticate(deps, token) : null;
    if (!who) {
      await reply.code(401).send({ error: 'signed_out' });
      return;
    }
    request.signedIn = who;
  };
}

/** For handlers behind requireUser: the user is always set there. */
export function signedIn(request: FastifyRequest): SignedIn {
  if (!request.signedIn) throw new Error('route is missing the requireUser pre-handler');
  return request.signedIn;
}
