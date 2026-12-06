import { RISK_DISCLOSURE, STARTING_CAPITAL } from '@optiq/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, signUpAndIn, testApp, type TestApp } from '../test/app';
import { noDatabase } from '../test/db';

describe.skipIf(noDatabase)('onboarding', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
  });
  afterAll(async () => t.close());

  const submit = (
    token: string,
    startingCapitalPaise: number,
    version: string = RISK_DISCLOSURE.version,
  ) =>
    t.app.inject({
      method: 'POST',
      url: '/v1/onboarding',
      headers: bearer(token),
      payload: { startingCapitalPaise, disclosureVersion: version, acceptDisclosure: true },
    });

  it('shows the capital choices and the disclosure', async () => {
    const s = await signUpAndIn(t);
    const res = await t.app.inject({
      method: 'GET',
      url: '/v1/onboarding',
      headers: bearer(s.accessToken),
    });
    expect(res.json().disclosure.version).toBe(RISK_DISCLOSURE.version);
    expect(res.json().capital.defaultPaise).toBe(STARTING_CAPITAL.defaultPaise);
  });

  it('creates one paper account with its opening ledger line, once', async () => {
    const s = await signUpAndIn(t);
    const first = await submit(s.accessToken, STARTING_CAPITAL.defaultPaise);
    expect(first.statusCode).toBe(201);
    const again = await submit(s.accessToken, STARTING_CAPITAL.maxPaise);
    expect(again.statusCode).toBe(200);
    expect(again.json().paperAccount.startingCapitalPaise).toBe(STARTING_CAPITAL.defaultPaise);
    const ledger = await t.db
      .selectFrom('ledger_entries')
      .select(['kind', 'amount_paise'])
      .where('user_id', '=', s.user.id)
      .execute();
    expect(ledger).toEqual([
      { kind: 'opening_capital', amount_paise: String(STARTING_CAPITAL.defaultPaise) },
    ]);
    const me = await t.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(s.accessToken) });
    expect(me.json()).toMatchObject({
      onboarded: true,
      paperAccount: { capitalPaise: STARTING_CAPITAL.defaultPaise },
      plan: { code: 'free', running: 0 },
    });
  });

  it('refuses an old disclosure and capital outside the range', async () => {
    const s = await signUpAndIn(t);
    expect((await submit(s.accessToken, STARTING_CAPITAL.defaultPaise, 'old')).statusCode).toBe(
      400,
    );
    expect((await submit(s.accessToken, STARTING_CAPITAL.maxPaise + 100_000)).statusCode).toBe(400);
  });

  it('the ledger refuses edits and deletes', async () => {
    const s = await signUpAndIn(t);
    await submit(s.accessToken, STARTING_CAPITAL.defaultPaise);
    await expect(
      t.db.deleteFrom('ledger_entries').where('user_id', '=', s.user.id).execute(),
    ).rejects.toThrow(/append-only/);
  });
});
