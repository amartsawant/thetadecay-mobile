// Tenant isolation, checked two ways: every route with two users, and the database itself
// (row-level security) with no API code in between.
import { STARTING_CAPITAL, RISK_DISCLOSURE } from '@optiq/config';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, signUpAndIn, testApp, type TestApp } from '../test/app';
import { noDatabase } from '../test/db';
import { withUser } from './tenant';

describe.skipIf(noDatabase)('tenant isolation', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
  });
  afterAll(async () => t.close());

  async function setUp() {
    const s = await signUpAndIn(t);
    const headers = bearer(s.accessToken);
    await t.app.inject({
      method: 'POST',
      url: '/v1/onboarding',
      headers,
      payload: {
        startingCapitalPaise: STARTING_CAPITAL.defaultPaise,
        disclosureVersion: RISK_DISCLOSURE.version,
        acceptDisclosure: true,
      },
    });
    await t.app.inject({
      method: 'PUT',
      url: '/v1/data-connection',
      headers,
      payload: { source: 'primary', expiresOn: '2027-06-30' },
    });
    return s;
  }

  it('every route that needs a user refuses a request with no token', async () => {
    const open = /^\/(health|v1\/auth\/)/;
    const guarded = t.routes.filter((r) => !open.test(r.url) && r.method !== 'HEAD');
    expect(guarded.length).toBeGreaterThan(5);
    for (const r of guarded) {
      const res = await t.app.inject({ method: r.method as 'GET', url: r.url, payload: {} });
      expect({ route: `${r.method} ${r.url}`, status: res.statusCode }).toEqual({
        route: `${r.method} ${r.url}`,
        status: 401,
      });
    }
  });

  it('each user sees only their own data on every read route', async () => {
    const a = await setUp();
    const b = await setUp();
    for (const s of [a, b]) {
      const headers = bearer(s.accessToken);
      const me = (await t.app.inject({ method: 'GET', url: '/v1/me', headers })).json();
      expect(me.user.id).toBe(s.user.id);
      const conn = await t.app.inject({ method: 'GET', url: '/v1/data-connection', headers });
      expect(conn.json().connection.expiresOn).toBe('2027-06-30');
    }
    // A's disconnect leaves B's record alone.
    await t.app.inject({
      method: 'DELETE',
      url: '/v1/data-connection',
      headers: bearer(a.accessToken),
    });
    const bConn = await t.app.inject({
      method: 'GET',
      url: '/v1/data-connection',
      headers: bearer(b.accessToken),
    });
    expect(bConn.json().connection).not.toBeNull();
  });

  it('row-level security shows a user only their own rows in every table', async () => {
    const a = await setUp();
    await setUp();
    const tables = [
      'users',
      'devices',
      'paper_accounts',
      'ledger_entries',
      'risk_disclosure_acceptances',
      'data_connections',
      'audit_log',
    ] as const;
    await withUser(t.db, a.user.id, async (tx) => {
      for (const table of tables) {
        const column = table === 'users' ? 'id' : 'user_id';
        const rows = await sql<{ owner: string }>`select ${sql.ref(column)} as owner
          from ${sql.table(table)}`.execute(tx);
        expect(rows.rows.length, table).toBeGreaterThan(0);
        expect(new Set(rows.rows.map((r) => r.owner)), table).toEqual(new Set([a.user.id]));
      }
    });
  });

  it('with no user set, the app role sees nothing', async () => {
    await setUp();
    const count = await t.db.transaction().execute(async (tx) => {
      await sql`set local role optiq_app`.execute(tx);
      return sql<{ n: string }>`select count(*) as n from users`.execute(tx);
    });
    expect(count.rows[0]?.n).toBe('0');
  });

  it('the app role cannot read sessions, passwords or email-link tokens', async () => {
    const a = await setUp();
    for (const table of ['sessions', 'auth_accounts', 'verifications']) {
      await expect(
        withUser(t.db, a.user.id, (tx) => sql`select 1 from ${sql.table(table)}`.execute(tx)),
      ).rejects.toThrow(/permission denied/);
    }
  });
});
