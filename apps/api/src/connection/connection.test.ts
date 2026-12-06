import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, signUpAndIn, testApp, type TestApp } from '../test/app';
import { noDatabase } from '../test/db';

describe.skipIf(noDatabase)('data connection', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
  });
  afterAll(async () => t.close());

  it('stores the source and expiry date, and nothing else', async () => {
    const s = await signUpAndIn(t);
    const put = await t.app.inject({
      method: 'PUT',
      url: '/v1/data-connection',
      headers: bearer(s.accessToken),
      payload: { source: 'primary', expiresOn: '2027-12-06' },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().connection).toMatchObject({ source: 'primary', expiresOn: '2027-12-06' });
    const got = await t.app.inject({
      method: 'GET',
      url: '/v1/data-connection',
      headers: bearer(s.accessToken),
    });
    expect(got.json().connection.expiresOn).toBe('2027-12-06');
  });

  it('refuses a body that carries a token, and stores nothing from it', async () => {
    const s = await signUpAndIn(t);
    const secret = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.fake-market-data-token';
    for (const extra of [{ token: secret }, { accessToken: secret }, { analyticsToken: secret }]) {
      const res = await t.app.inject({
        method: 'PUT',
        url: '/v1/data-connection',
        headers: bearer(s.accessToken),
        payload: { source: 'primary', expiresOn: '2027-12-06', ...extra },
      });
      expect(res.statusCode).toBe(400);
    }
    const rows = await t.db
      .selectFrom('data_connections')
      .selectAll()
      .where('user_id', '=', s.user.id)
      .execute();
    expect(rows).toEqual([]);
  });

  it('disconnecting removes the record', async () => {
    const s = await signUpAndIn(t);
    const headers = bearer(s.accessToken);
    await t.app.inject({
      method: 'PUT',
      url: '/v1/data-connection',
      headers,
      payload: { source: 'primary', expiresOn: '2027-01-31' },
    });
    const del = await t.app.inject({ method: 'DELETE', url: '/v1/data-connection', headers });
    expect(del.statusCode).toBe(204);
    const got = await t.app.inject({ method: 'GET', url: '/v1/data-connection', headers });
    expect(got.json()).toEqual({ connection: null });
  });
});
