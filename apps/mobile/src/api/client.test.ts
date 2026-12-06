// The phone's side of the Phase 2 gate: the market-data token is never in any request to
// Optiq's server, and the sign-in tokens refresh and sign out as they should.
import { describe, expect, it, vi } from 'vitest';
import { connectDataToken } from '../data/connect';
import type { HttpRequest, HttpResponse } from '../native/http';
import { memorySecretStore, SECRET } from '../native/secure';
import { createApi } from './client';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
  CapacitorHttp: {},
  registerPlugin: () => ({}),
}));

const DATA_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE4MjgxMzc2MDB9.market-data-secret-xyz';
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const tokens = (n: number) => ({
  accessToken: `access-${n}`,
  accessExpiresAt: later(15 * 60_000),
  refreshToken: 'refresh-token-0123456789',
  refreshExpiresAt: later(30 * 86_400_000),
});
const me = {
  user: { id: 'u1', name: 'Asha', email: 'a@x.test', emailVerified: true },
  plan: {
    code: 'free',
    maxRunning: 1,
    running: 0,
    indexes: ['NIFTY'],
    readyMadeOnly: true,
    changeCapital: false,
    saveDrafts: true,
  },
  onboarded: true,
  paperAccount: null,
};

function fakeServer(opts: { expireFirst?: boolean } = {}) {
  const seen: HttpRequest[] = [];
  let issued = 0;
  let rejectAccess = opts.expireFirst ?? false;
  const http = async (r: HttpRequest): Promise<HttpResponse> => {
    seen.push(r);
    const path = new URL(r.url).pathname;
    if (path === '/v1/auth/sign-in') {
      issued += 1;
      return {
        status: 200,
        body: { ...tokens(issued), user: me.user, deviceId: 'd1' },
      };
    }
    if (path === '/v1/auth/refresh') {
      issued += 1;
      return { status: 200, body: tokens(issued) };
    }
    if (path === '/v1/me') {
      if (rejectAccess) {
        rejectAccess = false;
        return { status: 401, body: { error: 'signed_out' } };
      }
      return { status: 200, body: me };
    }
    if (path === '/v1/data-connection' && r.method === 'PUT') {
      return {
        status: 200,
        body: { connection: { source: 'primary', expiresOn: '2027-12-06', connectedAt: later(0) } },
      };
    }
    if (path === '/v1/auth/sign-out') return { status: 204, body: null };
    return { status: 404, body: { error: 'not_found' } };
  };
  return { http, seen };
}

function setUp(opts: { expireFirst?: boolean } = {}) {
  const server = fakeServer(opts);
  const store = memorySecretStore();
  const api = createApi({
    baseUrl: 'https://api.test',
    http: server.http,
    store,
    device: async () => ({
      installId: '7d1f6f1e-8a3b-4a52-9d0e-2b8f7c6a5e41',
      platform: 'android',
    }),
  });
  return { ...server, store, api };
}

describe('api client', () => {
  it('never sends the market-data token to the server, through sign-in and connect', async () => {
    const t = setUp();
    expect((await t.api.signIn({ email: 'a@x.test', password: 'pw' })).ok).toBe(true);
    const result = await connectDataToken(
      {
        store: t.store,
        check: async (token) => {
          expect(token).toBe(DATA_TOKEN);
          return { spotPaise: 2_450_000 };
        },
        expiresOn: () => '2027-12-06',
        save: t.api.saveConnection,
      },
      `  ${DATA_TOKEN}  `,
    );
    expect(result.ok).toBe(true);
    await t.api.me();
    expect(await t.store.get(SECRET.dataToken)).toBe(DATA_TOKEN);
    expect(t.seen.length).toBeGreaterThanOrEqual(3);
    for (const r of t.seen) expect(JSON.stringify(r)).not.toContain('market-data-secret');
    const put = t.seen.find((r) => r.method === 'PUT');
    expect(put?.body).toEqual({ source: 'primary', expiresOn: '2027-12-06' });
  });

  it('a token that fails its check is not stored and nothing is sent', async () => {
    const t = setUp();
    await t.api.signIn({ email: 'a@x.test', password: 'pw' });
    const before = t.seen.length;
    const result = await connectDataToken(
      {
        store: t.store,
        check: async () => {
          throw new Error('401');
        },
        expiresOn: () => '2027-12-06',
        save: t.api.saveConnection,
      },
      DATA_TOKEN,
    );
    expect(result).toMatchObject({ ok: false, reason: 'rejected' });
    expect(await t.store.get(SECRET.dataToken)).toBeNull();
    expect(t.seen.length).toBe(before);
  });

  it('refreshes once when the server says the access token has expired', async () => {
    const t = setUp({ expireFirst: true });
    await t.api.signIn({ email: 'a@x.test', password: 'pw' });
    const res = await t.api.me();
    expect(res.ok).toBe(true);
    const paths = t.seen.map((r) => new URL(r.url).pathname);
    expect(paths).toEqual(['/v1/auth/sign-in', '/v1/me', '/v1/auth/refresh', '/v1/me']);
    expect(t.seen[3]?.headers.authorization).toBe('Bearer access-2');
  });

  it('keeps the sign-in tokens in secure storage and forgets them on sign-out', async () => {
    const t = setUp();
    await t.api.signIn({ email: 'a@x.test', password: 'pw' });
    expect(await t.store.get(SECRET.session)).toContain('refresh-token');
    await t.api.signOut();
    expect(await t.store.get(SECRET.session)).toBeNull();
    expect(await t.api.hasSession()).toBe(false);
  });

  it('says offline when the server cannot be reached, without signing out', async () => {
    const t = setUp();
    await t.api.signIn({ email: 'a@x.test', password: 'pw' });
    const offline = createApi({
      baseUrl: 'https://api.test',
      http: async () => {
        throw new Error('network');
      },
      store: t.store,
      device: async () => ({
        installId: '7d1f6f1e-8a3b-4a52-9d0e-2b8f7c6a5e41',
        platform: 'android',
      }),
    });
    expect(await offline.me()).toMatchObject({ ok: false, status: 0, error: 'offline' });
    expect(await offline.hasSession()).toBe(true);
  });

  it('returns an error instead of hanging when the phone itself fails', async () => {
    const broken = createApi({
      baseUrl: 'https://api.test',
      http: async () => ({ status: 200, body: {} }),
      store: memorySecretStore(),
      device: async () => {
        throw new Error('no device info');
      },
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await broken.signIn({ email: 'a@x.test', password: 'pw' })).toMatchObject({
      ok: false,
      status: 0,
      error: 'phone_error',
    });
  });
});
