// Account deletion erases every row of the user's, in every table, and nothing of anyone
// else's. The check finds the tables from the database itself, so a new table is covered too.
import { STARTING_CAPITAL, RISK_DISCLOSURE } from '@optiq/config';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, PASSWORD, signUpAndIn, testApp, type TestApp } from '../test/app';
import { noDatabase } from '../test/db';

describe.skipIf(noDatabase)('delete account', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
  });
  afterAll(async () => t.close());

  async function fullUser() {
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
    await t.app.inject({
      method: 'POST',
      url: '/v1/auth/forgot-password',
      payload: { email: s.email },
    });
    return s;
  }

  /** Rows per table that belong to the user, for every table with a user column. */
  async function rowsOf(userId: string): Promise<Record<string, number>> {
    const tables = await sql<{ table_name: string; column_name: string }>`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public' and column_name in ('user_id', 'id') and table_name in (
        select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'user_id' or table_name = 'users')`.execute(
      t.db,
    );
    const out: Record<string, number> = {};
    for (const { table_name, column_name } of tables.rows) {
      if (column_name === 'id' && table_name !== 'users') continue;
      const res = await sql<{ n: string }>`select count(*) as n from ${sql.table(table_name)}
        where ${sql.ref(column_name)} = ${userId}`.execute(t.db);
      out[table_name] = Number(res.rows[0]?.n ?? 0);
    }
    return out;
  }

  it('needs the typed confirmation and the password', async () => {
    const s = await signUpAndIn(t);
    const headers = bearer(s.accessToken);
    const noConfirm = await t.app.inject({
      method: 'POST',
      url: '/v1/account/delete',
      headers,
      payload: { password: PASSWORD },
    });
    expect(noConfirm.statusCode).toBe(400);
    const wrong = await t.app.inject({
      method: 'POST',
      url: '/v1/account/delete',
      headers,
      payload: { password: 'not the password', confirm: 'DELETE' },
    });
    expect(wrong.statusCode).toBe(403);
  });

  it('erases every row of the user and keeps everyone else’s', async () => {
    const gone = await fullUser();
    const kept = await fullUser();
    const before = await rowsOf(gone.user.id);
    for (const table of ['users', 'sessions', 'auth_accounts', 'devices', 'paper_accounts']) {
      expect(before[table], table).toBeGreaterThan(0);
    }
    for (const table of ['ledger_entries', 'risk_disclosure_acceptances', 'data_connections']) {
      expect(before[table], table).toBeGreaterThan(0);
    }
    expect(before.audit_log).toBeGreaterThan(0);
    const keptBefore = await rowsOf(kept.user.id);

    const res = await t.app.inject({
      method: 'POST',
      url: '/v1/account/delete',
      headers: bearer(gone.accessToken),
      payload: { password: PASSWORD, confirm: 'DELETE' },
    });
    expect(res.statusCode).toBe(204);

    const after = await rowsOf(gone.user.id);
    expect(
      Object.values(after).every((n) => n === 0),
      JSON.stringify(after),
    ).toBe(true);
    const links = await t.db
      .selectFrom('verifications')
      .select('id')
      .where('value', '=', gone.user.id)
      .execute();
    expect(links).toEqual([]);
    expect(await rowsOf(kept.user.id)).toEqual(keptBefore);
    // The deleted user's tokens stop at once.
    const me = await t.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: bearer(gone.accessToken),
    });
    expect(me.statusCode).toBe(401);
  });
});
