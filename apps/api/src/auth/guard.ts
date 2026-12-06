// Shared by the sign-in routes and the email-link pages: the rate-limit check and the headers
// passed to the auth library.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { CLIENT_IP_HEADER } from './client-ip';
import { checkAuthRateLimit, type RateLimiter, type RateRuleName } from './rate-limit';

export async function allowed(
  deps: { limiter: RateLimiter },
  request: FastifyRequest,
  reply: FastifyReply,
  rule: RateRuleName,
  email: string | undefined,
): Promise<boolean> {
  let result;
  try {
    result = await checkAuthRateLimit(deps.limiter, rule, request.ip, email);
  } catch (err) {
    request.log.error({ err }, 'rate limiter unavailable');
    await reply.code(503).send({ error: 'unavailable', message: 'Please try again in a minute.' });
    return false;
  }
  if (result.allowed) return true;
  await reply
    .code(429)
    .header('retry-after', String(result.retryAfterSeconds))
    .send({ error: 'rate_limited', message: 'Too many attempts. Please wait and try again.' });
  return false;
}

/** The library sees the client IP we trust, never one the client claims. */
export function forwardHeaders(request: FastifyRequest): Headers {
  const headers = new Headers();
  const agent = request.headers['user-agent'];
  if (agent) headers.set('user-agent', agent);
  headers.set(CLIENT_IP_HEADER, request.ip);
  return headers;
}
