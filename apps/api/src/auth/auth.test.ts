import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashRefreshToken } from './tokens';
import {
  bearer,
  linkFrom,
  newDevice,
  newEmail,
  PASSWORD,
  signIn,
  signUpAndIn,
  testApp,
  type TestApp,
} from '../test/app';
import { noDatabase } from '../test/db';

describe.skipIf(noDatabase)('phone sign-in', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
  });
  afterAll(async () => t.close());

  it('signs up, confirms the email in a browser page, then signs in with tokens', async () => {
    const email = newEmail();
    const up = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/sign-up',
      payload: { email, password: PASSWORD, name: 'Asha' },
    });
    expect(up.statusCode).toBe(200);

    const early = await signIn(t, email);
    expect(early.statusCode).toBe(403);

    const link = linkFrom(t.mail, email);
    expect(link.pathname).toBe('/v1/auth/verify-email');
    const verified = await t.app.inject({ method: 'GET', url: link.pathname + link.search });
    expect(verified.statusCode).toBe(302);
    expect(verified.headers.location).toContain('/v1/auth/email-confirmed');
    expect(verified.headers['set-cookie']).toBeUndefined();
    const page = await t.app.inject({ method: 'GET', url: '/v1/auth/email-confirmed' });
    expect(page.body).toContain('Email confirmed');

    const res = await signIn(t, email);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.user.email).toBe(email);
    expect(res.headers['set-cookie']).toBeUndefined();
    const me = await t.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: bearer(body.accessToken),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().onboarded).toBe(false);
  });

  it('refuses a wrong password, a missing token and a tampered token', async () => {
    const s = await signUpAndIn(t);
    expect((await signIn(t, s.email, newDevice(), 'wrong password!!')).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'GET', url: '/v1/me' })).statusCode).toBe(401);
    const tampered = `${s.accessToken.slice(0, -2)}xx`;
    const res = await t.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(tampered) });
    expect(res.statusCode).toBe(401);
  });

  it('stores only a hash of the refresh token, and links the session to the phone', async () => {
    const s = await signUpAndIn(t);
    const rows = await t.db
      .selectFrom('sessions')
      .select(['token', 'device_id'])
      .where('user_id', '=', s.user.id)
      .execute();
    expect(rows).toEqual([{ token: hashRefreshToken(s.refreshToken), device_id: s.deviceId }]);
  });

  it('access tokens expire after 15 minutes and the refresh token gets a new one', async () => {
    const s = await signUpAndIn(t);
    t.clock.ms = Date.now() + 16 * 60 * 1000;
    try {
      const old = await t.app.inject({
        method: 'GET',
        url: '/v1/me',
        headers: bearer(s.accessToken),
      });
      expect(old.statusCode).toBe(401);
      const refreshed = await t.app.inject({
        method: 'POST',
        url: '/v1/auth/refresh',
        payload: { refreshToken: s.refreshToken },
      });
      expect(refreshed.statusCode).toBe(200);
      const me = await t.app.inject({
        method: 'GET',
        url: '/v1/me',
        headers: bearer(refreshed.json().accessToken),
      });
      expect(me.statusCode).toBe(200);
    } finally {
      t.clock.ms = null;
    }
  });

  it('signing out stops both tokens at once', async () => {
    const s = await signUpAndIn(t);
    const out = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/sign-out',
      headers: bearer(s.accessToken),
    });
    expect(out.statusCode).toBe(204);
    const me = await t.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(s.accessToken) });
    expect(me.statusCode).toBe(401);
    const refreshed = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: s.refreshToken },
    });
    expect(refreshed.statusCode).toBe(401);
  });

  it('signing in again on the same phone ends that phone’s older session', async () => {
    const s = await signUpAndIn(t);
    const device = newDevice();
    const first = (await signIn(t, s.email, device)).json();
    const second = (await signIn(t, s.email, device)).json();
    expect(second.deviceId).toBe(first.deviceId);
    const old = await t.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: bearer(first.accessToken),
    });
    expect(old.statusCode).toBe(401);
    const devices = await t.db
      .selectFrom('devices')
      .select('id')
      .where('user_id', '=', s.user.id)
      .execute();
    expect(devices).toHaveLength(2);
  });

  it('a disabled account is signed out everywhere', async () => {
    const s = await signUpAndIn(t);
    await t.db
      .updateTable('users')
      .set({ status: 'disabled' })
      .where('id', '=', s.user.id)
      .execute();
    const me = await t.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(s.accessToken) });
    expect(me.statusCode).toBe(401);
    expect((await signIn(t, s.email)).statusCode).toBe(403);
  });

  it('resets a password through the emailed page', async () => {
    const s = await signUpAndIn(t);
    const asked = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/forgot-password',
      payload: { email: s.email },
    });
    expect(asked.statusCode).toBe(200);
    const link = linkFrom(t.mail, s.email);
    const redirect = await t.app.inject({ method: 'GET', url: link.pathname + link.search });
    expect(redirect.statusCode).toBe(302);
    const location = new URL(String(redirect.headers.location), 'http://localhost:4000');
    expect(location.pathname).toBe('/v1/auth/new-password');
    const form = await t.app.inject({ method: 'GET', url: location.pathname + location.search });
    expect(form.body).toContain('<form');
    expect(form.headers['content-security-policy']).toContain("default-src 'none'");
    const saved = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/new-password',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({
        token: location.searchParams.get('token') ?? '',
        newPassword: 'a brand new password',
      }).toString(),
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.body).toContain('Password saved');
    // Resetting signs every phone out.
    const me = await t.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(s.accessToken) });
    expect(me.statusCode).toBe(401);
    expect((await signIn(t, s.email, newDevice(), 'a brand new password')).statusCode).toBe(200);
  });

  it('refuses unknown fields and turns Google off when it is not set up', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/sign-in',
      payload: { email: newEmail(), password: PASSWORD, device: newDevice(), extra: 1 },
    });
    expect(res.statusCode).toBe(400);
    const google = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/google',
      payload: { idToken: 'x'.repeat(40), device: newDevice() },
    });
    expect(google.statusCode).toBe(404);
    const options = await t.app.inject({ method: 'GET', url: '/v1/auth/options' });
    expect(options.json()).toEqual({ google: false });
  });

  it('the library’s own routes are not exposed', async () => {
    for (const url of [
      '/v1/auth/sign-in/email',
      '/v1/auth/get-session',
      '/v1/auth/sign-up/email',
    ]) {
      const res = await t.app.inject({ method: 'POST', url, payload: {} });
      expect(res.statusCode).toBe(404);
    }
  });
});
