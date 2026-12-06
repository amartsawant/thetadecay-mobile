// GET /v1/onboarding (the capital choices and disclosure text) and POST /v1/onboarding.
import { RISK_DISCLOSURE, STARTING_CAPITAL } from '@optiq/config';
import { onboardingRequestSchema, type OnboardingConfigResponse } from '@optiq/shared';
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type { Kysely } from 'kysely';
import type { Database } from '../db/client';
import { withUser } from '../db/tenant';
import { signedIn } from '../http/require-user';
import { parseOr400 } from '../http/validate';
import { completeOnboarding } from './onboarding';

const MESSAGES = {
  stale_disclosure: 'The risk disclosure has changed. Please read the new version and accept it.',
  capital_out_of_range: 'Choose a starting capital inside the allowed range.',
  capital_bad_step: 'Starting capital must be a multiple of ₹1,000.',
} as const;

export function onboardingRoutes(
  app: FastifyInstance,
  db: Kysely<Database>,
  auth: preHandlerAsyncHookHandler,
): void {
  app.get('/v1/onboarding', { preHandler: auth }, async (): Promise<OnboardingConfigResponse> => ({
    capital: { ...STARTING_CAPITAL, presetsPaise: [...STARTING_CAPITAL.presetsPaise] },
    disclosure: { ...RISK_DISCLOSURE, points: [...RISK_DISCLOSURE.points] },
  }));

  app.post('/v1/onboarding', { preHandler: auth }, async (request, reply) => {
    const input = await parseOr400(onboardingRequestSchema, request.body, reply);
    if (!input) return reply;
    const { userId } = signedIn(request);
    const result = await withUser(db, userId, (tx) => completeOnboarding(tx, userId, input));
    if (!result.ok)
      return reply.code(400).send({ error: result.reason, message: MESSAGES[result.reason] });
    return reply.code(result.value.created ? 201 : 200).send(result.value);
  });
}
