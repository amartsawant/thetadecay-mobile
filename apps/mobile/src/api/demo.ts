// Demo mode (amar, 6 Dec 2026: "for now just use dummy login"): the app answers its own
// server calls on the phone, so every screen can be tried before the server is online. Any
// email and password signs in. The demo account is kept in this phone's secure storage and
// is never sent anywhere. It follows the real server's rules: the same request schemas (so a
// data-connection body carrying a token is refused here too), capital range and plan limits.
// Used when the build has no server address (VITE_API_URL empty).
import {
  checkStartingCapital,
  PLAN_LIMITS,
  RISK_DISCLOSURE,
  STARTING_CAPITAL,
} from '@optiq/config';
import { dataConnectionRequestSchema, onboardingRequestSchema } from '@optiq/shared';
import { z } from 'zod';
import type { Http, HttpResponse } from '../native/http';
import type { SecretStore } from '../native/secure';

const STATE_KEY = 'demo.state';
const YEAR_MS = 365 * 86_400_000;

const stateSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string() }).nullable(),
  paper: z.object({ startingCapitalPaise: z.number(), createdAt: z.string() }).nullable(),
  connection: z.object({ expiresOn: z.string(), connectedAt: z.string() }).nullable(),
});
type DemoState = z.infer<typeof stateSchema>;
const EMPTY: DemoState = { user: null, paper: null, connection: null };

const ok = (body: unknown, status = 200): HttpResponse => ({ status, body });
const fail = (status: number, error: string, message?: string): HttpResponse => ({
  status,
  body: { error, ...(message ? { message } : {}) },
});

export function createDemoHttp(store: SecretStore, now: () => number = Date.now): Http {
  async function load(): Promise<DemoState> {
    const raw = await store.get(STATE_KEY);
    if (!raw) return EMPTY;
    try {
      const parsed = stateSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : EMPTY;
    } catch {
      return EMPTY;
    }
  }
  const save = (s: DemoState) => store.set(STATE_KEY, JSON.stringify(s));

  function tokens() {
    const expires = new Date(now() + YEAR_MS).toISOString();
    return {
      accessToken: 'demo-access',
      accessExpiresAt: expires,
      refreshToken: 'demo-refresh-token',
      refreshExpiresAt: expires,
    };
  }

  return async (r) => {
    const path = new URL(r.url, 'https://demo.invalid').pathname;
    const s = await load();
    const body = (r.body ?? {}) as Record<string, unknown>;
    const route = `${r.method} ${path}`;

    if (route === 'GET /v1/auth/options') return ok({ google: false });
    if (route === 'POST /v1/auth/sign-up') return ok({ ok: true });
    if (route === 'POST /v1/auth/resend-verification') return ok({ ok: true });
    if (route === 'POST /v1/auth/forgot-password') return ok({ ok: true });
    if (route === 'POST /v1/auth/sign-in') {
      const email = typeof body.email === 'string' ? body.email : 'demo@optiq.local';
      // Signing in as someone else starts a fresh demo account.
      const user =
        s.user && s.user.email === email
          ? s.user
          : { id: `demo-${now()}`, name: email.split('@')[0] || 'Demo', email };
      const next = s.user?.email === email ? s : { ...EMPTY, user };
      await save({ ...next, user });
      return ok({ ...tokens(), user, deviceId: 'demo-device' });
    }
    if (route === 'POST /v1/auth/refresh') {
      return s.user ? ok(tokens()) : fail(401, 'signed_out');
    }

    if (!s.user) return fail(401, 'signed_out');
    switch (route) {
      case 'POST /v1/auth/sign-out':
        return ok(null, 204);
      case 'GET /v1/me': {
        const limits = PLAN_LIMITS.free;
        return ok({
          user: { ...s.user, emailVerified: true },
          plan: {
            code: 'free',
            maxRunning: limits.maxRunning,
            running: 0,
            indexes: limits.indexes === 'any' ? 'any' : [...limits.indexes],
            readyMadeOnly: limits.readyMadeOnly,
            changeCapital: limits.changeCapital,
            saveDrafts: limits.saveDrafts,
          },
          onboarded: s.paper !== null,
          paperAccount: s.paper ? { ...s.paper, capitalPaise: s.paper.startingCapitalPaise } : null,
        });
      }
      case 'GET /v1/onboarding':
        return ok({
          capital: { ...STARTING_CAPITAL, presetsPaise: [...STARTING_CAPITAL.presetsPaise] },
          disclosure: { ...RISK_DISCLOSURE, points: [...RISK_DISCLOSURE.points] },
        });
      case 'POST /v1/onboarding': {
        const input = onboardingRequestSchema.safeParse(body);
        if (!input.success) return fail(400, 'invalid_input');
        if (s.paper)
          return ok({
            created: false,
            paperAccount: { ...s.paper, capitalPaise: s.paper.startingCapitalPaise },
          });
        if (input.data.disclosureVersion !== RISK_DISCLOSURE.version)
          return fail(400, 'stale_disclosure');
        if (!checkStartingCapital(input.data.startingCapitalPaise).ok) {
          return fail(
            400,
            'capital_out_of_range',
            'Choose a starting capital inside the allowed range.',
          );
        }
        const paper = {
          startingCapitalPaise: input.data.startingCapitalPaise,
          createdAt: new Date(now()).toISOString(),
        };
        await save({ ...s, paper });
        return ok(
          { created: true, paperAccount: { ...paper, capitalPaise: paper.startingCapitalPaise } },
          201,
        );
      }
      case 'GET /v1/data-connection':
        return ok({ connection: s.connection ? { source: 'primary', ...s.connection } : null });
      case 'PUT /v1/data-connection': {
        const input = dataConnectionRequestSchema.safeParse(body);
        if (!input.success) return fail(400, 'invalid_input');
        const connection = {
          expiresOn: input.data.expiresOn,
          connectedAt: new Date(now()).toISOString(),
        };
        await save({ ...s, connection });
        return ok({ connection: { source: 'primary', ...connection } });
      }
      case 'DELETE /v1/data-connection':
        await save({ ...s, connection: null });
        return ok(null, 204);
      case 'POST /v1/account/delete':
        if (body.confirm !== 'DELETE') return fail(400, 'invalid_input');
        await store.remove(STATE_KEY);
        return ok(null, 204);
      default:
        return fail(404, 'not_found');
    }
  };
}
