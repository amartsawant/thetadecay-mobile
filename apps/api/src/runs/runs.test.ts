import { RISK_DISCLOSURE, STARTING_CAPITAL } from '@optiq/config';
import type { RecordChange } from '@optiq/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eraseUser } from '../account/erase';
import { bearer, newDevice, signIn, signUpAndIn, testApp, type TestApp } from '../test/app';
import { noDatabase } from '../test/db';

const TEST_DEF = 'test-short-straddle@1';

describe.skipIf(noDatabase)('runs and records', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
  });
  afterAll(async () => t.close());

  async function onboarded(): Promise<{ token: string; userId: string; email: string }> {
    const s = await signUpAndIn(t);
    await t.app.inject({
      method: 'POST',
      url: '/v1/onboarding',
      headers: bearer(s.accessToken),
      payload: {
        startingCapitalPaise: STARTING_CAPITAL.defaultPaise,
        disclosureVersion: RISK_DISCLOSURE.version,
        acceptDisclosure: true,
      },
    });
    return { token: s.accessToken, userId: s.user.id, email: s.email };
  }

  const post = (token: string, url: string, payload: unknown = {}) =>
    t.app.inject({ method: 'POST', url, headers: bearer(token), payload: payload as object });
  const get = (token: string, url: string) =>
    t.app.inject({ method: 'GET', url, headers: bearer(token) });

  async function startRun(token: string): Promise<string> {
    const res = await post(token, '/v1/runs', {
      definitionId: TEST_DEF,
      index: 'NIFTY',
      maxLossPaise: 1_000_000,
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  function change(
    id: string,
    rev: number,
    baseSeq: number,
    extra: Partial<RecordChange> = {},
  ): RecordChange {
    const events = extra.events ?? [{ type: 'note', payload: { rev } }];
    return {
      instanceId: id,
      rev,
      baseSeq,
      at: Date.parse('2026-12-07T04:00:00Z') + rev * 60_000,
      events,
      status: 'running',
      state: { seq: baseSeq + events.length, rev },
      ...extra,
    };
  }

  it('starts a run with a queued start command, within the plan', async () => {
    const u = await onboarded();
    const id = await startRun(u.token);
    const state = (await get(u.token, '/v1/runs/state')).json();
    expect(state.runs).toHaveLength(1);
    expect(state.runs[0]).toMatchObject({ id, status: 'validating', rev: 0, seq: 0 });
    expect(state.runs[0].commands[0].request).toEqual({ command: 'start' });
    // Free plan: one running strategy
    const second = await post(u.token, '/v1/runs', {
      definitionId: TEST_DEF,
      index: 'NIFTY',
      maxLossPaise: 1_000_000,
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().error).toBe('limit_reached');
  });

  it('gives the lease to one phone at a time, and takes over only when asked', async () => {
    const u = await onboarded();
    const a = await post(u.token, '/v1/runs/lease');
    expect(a.json()).toMatchObject({ held: true });
    const again = await post(u.token, '/v1/runs/lease');
    expect(again.json().leaseId).toBe(a.json().leaseId);
    const other = (await signIn(t, u.email, newDevice())).json().accessToken as string;
    const b = await post(other, '/v1/runs/lease');
    expect(b.json()).toMatchObject({ held: false, holder: { platform: 'android' } });
    const taken = await post(other, '/v1/runs/lease', { takeOver: true });
    expect(taken.json().held).toBe(true);
    // the first phone's lease is gone: its writes are refused
    const id = await startRun(u.token);
    const write = await post(u.token, '/v1/runs/records', {
      leaseId: a.json().leaseId,
      changes: [change(id, 1, 0)],
    });
    expect(write.statusCode).toBe(409);
    expect(write.json().error).toBe('lease_lost');
  });

  it('writes changes in order, skips a resend, refuses a gap, and keeps the journal', async () => {
    const u = await onboarded();
    const id = await startRun(u.token);
    const leaseId = (await post(u.token, '/v1/runs/lease')).json().leaseId as string;
    const cmd = (await get(u.token, '/v1/runs/state')).json().runs[0].commands[0].id as string;
    const order = {
      legKey: `${id}:e1:CE`,
      positionId: 'CE#1',
      legId: 'CE',
      instrumentKey: 'NIFTY:2026-12-08:24500:CE',
      side: 'sell' as const,
      quantity: 75,
      lots: 1,
      optionType: 'CE' as const,
      expiry: '2026-12-08',
      strikePaise: 2_450_000,
      effect: 'open' as const,
      otmSteps: 0,
    };
    const c1 = change(id, 1, 0, { command: { id: cmd, result: 'started' } });
    const c2 = change(id, 2, 1, {
      events: [{ type: 'enter', payload: {} }],
      newOrders: { intentKey: `${id}:e1`, orders: [order] },
    });
    const c3 = change(id, 3, 2, {
      events: [{ type: 'fill', payload: {} }],
      orderStatus: [{ legKey: order.legKey, status: 'filled' }],
      fill: {
        legKey: order.legKey,
        pricePaise: 10_000,
        referencePricePaise: 10_050,
        slippagePaise: 50,
        quantity: 75,
        charges: { totalPaise: 4_000 },
        modelVersion: 'test',
        priceExchangeTs: Date.parse('2026-12-07T04:02:59Z'),
      },
      ledger: [
        { key: `${order.legKey}:charge`, kind: 'charge', amountPaise: -4_000, note: 'charges' },
        {
          key: `${order.legKey}:margin`,
          kind: 'margin_block',
          amountPaise: -500_000,
          note: 'margin',
        },
      ],
    });
    const first = await post(u.token, '/v1/runs/records', { leaseId, changes: [c1, c2] });
    expect(first.statusCode).toBe(200);
    expect(first.json().results.map((r: { outcome: string }) => r.outcome)).toEqual([
      'applied',
      'applied',
    ]);
    // the reply was lost: the phone sends c2 again with c3
    const resend = await post(u.token, '/v1/runs/records', { leaseId, changes: [c2, c3] });
    expect(resend.json().results.map((r: { outcome: string }) => r.outcome)).toEqual([
      'duplicate',
      'applied',
    ]);
    // a gap is refused and nothing of that request is written
    const gap = await post(u.token, '/v1/runs/records', { leaseId, changes: [change(id, 5, 3)] });
    expect(gap.statusCode).toBe(409);
    expect(gap.json()).toMatchObject({ error: 'revision_gap', rev: 3, seq: 3 });

    const state = (await get(u.token, '/v1/runs/state')).json();
    expect(state.runs[0]).toMatchObject({ rev: 3, seq: 3, status: 'running', commands: [] });
    expect(state.ledger.marginInUsePaise).toBe(500_000);
    expect(state.ledger.marginByRun[id]).toBe(500_000);
    const fills = await t.db.selectFrom('run_fills').selectAll().where('run_id', '=', id).execute();
    expect(fills).toHaveLength(1);
    const recent = (await get(u.token, '/v1/runs/recent')).json();
    expect(recent.events.map((e: { seq: number }) => e.seq)).toEqual([1, 2, 3]);
    expect(recent.fills[0]).toMatchObject({ pricePaise: 10_000, chargesPaise: 4_000 });
    // the journal is append-only
    await expect(
      t.db.updateTable('run_events').set({ type: 'changed' }).where('run_id', '=', id).execute(),
    ).rejects.toThrow(/append-only/);
  });

  it('never shows one user another user’s runs or records', async () => {
    const a = await onboarded();
    const b = await onboarded();
    const id = await startRun(a.token);
    const bLease = (await post(b.token, '/v1/runs/lease')).json().leaseId as string;
    const write = await post(b.token, '/v1/runs/records', {
      leaseId: bLease,
      changes: [change(id, 1, 0)],
    });
    expect(write.statusCode).toBe(404);
    expect((await get(b.token, '/v1/runs/state')).json().runs).toEqual([]);
    const cmd = await post(b.token, `/v1/runs/${id}/commands`, { command: 'stop' });
    expect(cmd.statusCode).toBe(404);
  });

  it('erasing the account removes every run row', async () => {
    const u = await onboarded();
    const id = await startRun(u.token);
    const leaseId = (await post(u.token, '/v1/runs/lease')).json().leaseId as string;
    await post(u.token, '/v1/runs/records', { leaseId, changes: [change(id, 1, 0)] });
    expect(await eraseUser(t.db, u.userId)).toBe(true);
    for (const table of [
      'runs',
      'run_events',
      'run_snapshots',
      'run_commands',
      'run_leases',
    ] as const) {
      const rows = await t.db
        .selectFrom(table)
        .select('user_id')
        .where('user_id', '=', u.userId)
        .execute();
      expect(rows).toEqual([]);
    }
  });
});
