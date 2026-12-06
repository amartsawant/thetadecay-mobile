// The app's client for its own server. It keeps the sign-in tokens in secure storage, sends the
// access token on each call, and refreshes it once when it has expired. Every response is
// checked with the same Zod schema the server uses.
//
// Hard rule: nothing here ever reads the market-data token. Only the adapter does.
import {
  authTokensSchema,
  dataConnectionResponseSchema,
  meResponseSchema,
  onboardingConfigResponseSchema,
  onboardingResponseSchema,
  recentRecordsResponseSchema,
  recordsResponseSchema,
  runLeaseResponseSchema,
  runStatesResponseSchema,
  type RecordsRequest,
  signInResponseSchema,
  signInOptionsResponseSchema,
  type AuthTokens,
  type DataConnectionRequest,
  type DeviceInfo,
  type OnboardingRequest,
} from '@optiq/shared';
import { z } from 'zod';
import type { Http } from '../native/http';
import { SECRET, type SecretStore } from '../native/secure';

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; status: number; error: string; message?: string };

export type ApiDeps = {
  baseUrl: string;
  http: Http;
  store: SecretStore;
  device: () => Promise<DeviceInfo>;
  now?: () => number;
};

const errorSchema = z.object({ error: z.string(), message: z.string().optional() });
const okSchema = z.object({ ok: z.literal(true) });
const empty = z.unknown();
/** Refresh a little before the access token runs out, so a call never races its expiry. */
const EARLY_MS = 60_000;

type CallOptions<S extends z.ZodType> = { body?: unknown; schema: S; auth: boolean };

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function createApi(deps: ApiDeps) {
  const now = deps.now ?? Date.now;
  let session: AuthTokens | null | undefined;

  async function loadSession(): Promise<AuthTokens | null> {
    if (session !== undefined) return session;
    const raw = await deps.store.get(SECRET.session);
    const parsed = raw ? authTokensSchema.safeParse(safeJson(raw)) : null;
    session = parsed?.success ? parsed.data : null;
    return session;
  }

  async function saveSession(next: AuthTokens | null): Promise<void> {
    session = next;
    if (next) await deps.store.set(SECRET.session, JSON.stringify(next));
    else await deps.store.remove(SECRET.session);
  }

  async function send<S extends z.ZodType>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    o: CallOptions<S>,
    access: string | null,
  ): Promise<ApiResult<z.infer<S>>> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (o.body !== undefined) headers['content-type'] = 'application/json';
    if (access) headers.authorization = `Bearer ${access}`;
    let res;
    try {
      res = await deps.http({ method, url: deps.baseUrl + path, headers, body: o.body });
    } catch {
      return { ok: false, status: 0, error: 'offline', message: "Can't reach Optiq." };
    }
    if (res.status >= 200 && res.status < 300) {
      const data = o.schema.safeParse(res.status === 204 ? null : res.body);
      if (data.success) return { ok: true, data: data.data };
      return { ok: false, status: res.status, error: 'bad_response' };
    }
    const err = errorSchema.safeParse(res.body);
    return {
      ok: false,
      status: res.status,
      error: err.success ? err.data.error : 'error',
      message: err.success ? err.data.message : undefined,
    };
  }

  async function refresh(current: AuthTokens): Promise<AuthTokens | null> {
    const res = await send(
      'POST',
      '/v1/auth/refresh',
      { body: { refreshToken: current.refreshToken }, schema: authTokensSchema, auth: false },
      null,
    );
    if (res.ok) {
      await saveSession(res.data);
      return res.data;
    }
    // Only a clear "no" from the server signs the phone out; being offline does not.
    if (res.status === 401) await saveSession(null);
    return null;
  }

  function call<S extends z.ZodType>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    o: CallOptions<S>,
  ): Promise<ApiResult<z.infer<S>>> {
    return guard(() => callUnguarded(method, path, o));
  }

  async function callUnguarded<S extends z.ZodType>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    o: CallOptions<S>,
  ): Promise<ApiResult<z.infer<S>>> {
    if (!o.auth) return send(method, path, o, null);
    let current = await loadSession();
    if (!current) return { ok: false, status: 401, error: 'signed_out' };
    if (Date.parse(current.accessExpiresAt) - EARLY_MS <= now()) {
      current = await refresh(current);
      if (!current) return { ok: false, status: 401, error: 'signed_out' };
    }
    const first = await send(method, path, o, current.accessToken);
    if (first.ok || first.status !== 401) return first;
    const renewed = await refresh(current);
    if (!renewed) return first;
    return send(method, path, o, renewed.accessToken);
  }

  async function signedIn(
    res: ApiResult<z.infer<typeof signInResponseSchema>>,
  ): Promise<ApiResult<z.infer<typeof signInResponseSchema>>> {
    if (res.ok) {
      const { accessToken, accessExpiresAt, refreshToken, refreshExpiresAt } = res.data;
      await saveSession({ accessToken, accessExpiresAt, refreshToken, refreshExpiresAt });
    }
    return res;
  }

  return {
    hasSession: async () => (await loadSession()) !== null,
    options: () =>
      call('GET', '/v1/auth/options', { schema: signInOptionsResponseSchema, auth: false }),
    signUp: (body: { name: string; email: string; password: string }) =>
      call('POST', '/v1/auth/sign-up', { body, schema: okSchema, auth: false }),
    signIn: (body: { email: string; password: string }) =>
      guard(async () =>
        signedIn(
          await call('POST', '/v1/auth/sign-in', {
            body: { ...body, device: await deps.device() },
            schema: signInResponseSchema,
            auth: false,
          }),
        ),
      ),
    resendVerification: (email: string) =>
      call('POST', '/v1/auth/resend-verification', {
        body: { email },
        schema: okSchema,
        auth: false,
      }),
    forgotPassword: (email: string) =>
      call('POST', '/v1/auth/forgot-password', { body: { email }, schema: okSchema, auth: false }),
    signOut: () =>
      guard(async () => {
        const res = await call('POST', '/v1/auth/sign-out', { schema: empty, auth: true });
        await saveSession(null);
        return res;
      }),
    /** Forgets the session on this phone without calling the server (after deletion). */
    forget: () => saveSession(null),
    me: () => call('GET', '/v1/me', { schema: meResponseSchema, auth: true }),
    onboardingConfig: () =>
      call('GET', '/v1/onboarding', { schema: onboardingConfigResponseSchema, auth: true }),
    completeOnboarding: (body: OnboardingRequest) =>
      call('POST', '/v1/onboarding', { body, schema: onboardingResponseSchema, auth: true }),
    connection: () =>
      call('GET', '/v1/data-connection', { schema: dataConnectionResponseSchema, auth: true }),
    saveConnection: (body: DataConnectionRequest) =>
      call('PUT', '/v1/data-connection', {
        body,
        schema: dataConnectionResponseSchema,
        auth: true,
      }),
    removeConnection: () => call('DELETE', '/v1/data-connection', { schema: empty, auth: true }),
    // Strategy runs (Phase 4): the lease, the state to carry on from, record writes, recent.
    runLease: (takeOver = false) =>
      call('POST', '/v1/runs/lease', {
        body: { takeOver },
        schema: runLeaseResponseSchema,
        auth: true,
      }),
    releaseRunLease: () => call('DELETE', '/v1/runs/lease', { schema: empty, auth: true }),
    runStates: () => call('GET', '/v1/runs/state', { schema: runStatesResponseSchema, auth: true }),
    sendRecords: (body: RecordsRequest) =>
      call('POST', '/v1/runs/records', { body, schema: recordsResponseSchema, auth: true }),
    recentRecords: () =>
      call('GET', '/v1/runs/recent', { schema: recentRecordsResponseSchema, auth: true }),
    deleteAccount: (body: { password?: string; confirm: 'DELETE' }) =>
      call('POST', '/v1/account/delete', { body, schema: empty, auth: true }),
  };
}

export type Api = ReturnType<typeof createApi>;

/**
 * Turns anything that throws on the phone (secure storage, device info, a bug) into an error
 * result, so a screen always shows a message instead of waiting forever. The message names
 * the failure for debugging; none of these errors carry a token or other secret.
 */
async function guard<T>(run: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  try {
    return await run();
  } catch (e) {
    console.error('[optiq] app call failed', e);
    const detail = e instanceof Error ? e.message.slice(0, 120) : '';
    return {
      ok: false,
      status: 0,
      error: 'phone_error',
      message: `Something went wrong on this phone${detail ? `: ${detail}` : ''}. Please try again.`,
    };
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
