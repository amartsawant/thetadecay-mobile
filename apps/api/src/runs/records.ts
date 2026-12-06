// Writing the phone's record changes. All of a request's changes go in one transaction, in the
// order sent, and only while the phone holds the run lease. Each change is the run's next
// revision: one already stored is skipped (the phone resent it after a lost reply), a gap is
// refused and nothing is written, so the phone reloads and carries on from what is stored.
// Unique keys on journal sequence, leg key, fill-per-order and ledger key make sure a repeat
// can never write twice. The journal, fills and ledger are append-only.
import type { RecordChange, RecordsRequest, RecordsResponse } from '@optiq/shared';
import type { UserTx } from '../db/tenant';
import { holdsLease } from './lease';

export class RecordConflict extends Error {
  constructor(
    readonly error: 'lease_lost' | 'not_found' | 'revision_gap' | 'bad_change',
    readonly detail: { instanceId?: string; rev?: number; seq?: number; message?: string } = {},
  ) {
    super(error);
  }
}

async function applyOne(
  tx: UserTx,
  userId: string,
  c: RecordChange,
): Promise<'applied' | 'duplicate'> {
  const run = await tx
    .selectFrom('runs')
    .select(['id', 'paper_account_id'])
    .where('id', '=', c.instanceId)
    .executeTakeFirst();
  if (!run) throw new RecordConflict('not_found', { instanceId: c.instanceId });
  const snap = await tx
    .selectFrom('run_snapshots')
    .select(['rev', 'seq'])
    .where('run_id', '=', run.id)
    .forUpdate()
    .executeTakeFirst();
  const rev = snap?.rev ?? 0;
  const seq = snap?.seq ?? 0;
  if (c.rev <= rev) return 'duplicate';
  if (c.rev !== rev + 1 || c.baseSeq !== seq) {
    throw new RecordConflict('revision_gap', { instanceId: run.id, rev, seq });
  }
  const newSeq = c.baseSeq + c.events.length;
  if (c.state.seq !== newSeq) {
    throw new RecordConflict('bad_change', {
      instanceId: run.id,
      message: 'state.seq does not match the events',
    });
  }
  const at = new Date(c.at);
  if (c.events.length) {
    await tx
      .insertInto('run_events')
      .values(
        c.events.map((e, i) => ({
          run_id: run.id,
          seq: c.baseSeq + 1 + i,
          user_id: userId,
          type: e.type,
          payload: JSON.stringify(e.payload ?? null),
          decided_at: at,
        })),
      )
      .execute();
  }
  if (c.newOrders) {
    const intentKey = c.newOrders.intentKey;
    await tx
      .insertInto('run_orders')
      .values(
        c.newOrders.orders.map((o) => ({
          leg_key: o.legKey,
          intent_key: intentKey,
          run_id: run.id,
          user_id: userId,
          position_id: o.positionId,
          instrument_key: o.instrumentKey,
          side: o.side,
          effect: o.effect,
          quantity: o.quantity,
          lots: o.lots,
          status: 'pending' as const,
        })),
      )
      .onConflict((x) => x.column('leg_key').doNothing())
      .execute();
  }
  for (const u of c.orderStatus ?? []) {
    await tx
      .updateTable('run_orders')
      .set({ status: u.status, reason: u.reason ?? null, updated_at: new Date() })
      .where('leg_key', '=', u.legKey)
      .where('run_id', '=', run.id)
      .where('status', '=', 'pending')
      .execute();
  }
  if (c.fill) {
    const f = c.fill;
    const order = await tx
      .selectFrom('run_orders')
      .select('id')
      .where('leg_key', '=', f.legKey)
      .where('run_id', '=', run.id)
      .executeTakeFirst();
    if (!order)
      throw new RecordConflict('bad_change', {
        instanceId: run.id,
        message: 'fill for an unknown order',
      });
    await tx
      .insertInto('run_fills')
      .values({
        order_id: order.id,
        run_id: run.id,
        user_id: userId,
        price_paise: f.pricePaise,
        reference_price_paise: f.referencePricePaise,
        slippage_paise: f.slippagePaise,
        quantity: f.quantity,
        charges: JSON.stringify(f.charges),
        model_version: f.modelVersion,
        price_exchange_ts: new Date(f.priceExchangeTs),
        filled_at: at,
      })
      .execute();
  }
  if (c.ledger?.length) {
    await tx
      .insertInto('ledger_entries')
      .values(
        c.ledger.map((l) => ({
          idempotency_key: l.key,
          user_id: userId,
          paper_account_id: run.paper_account_id,
          run_id: run.id,
          kind: l.kind,
          amount_paise: l.amountPaise,
          note: l.note,
        })),
      )
      .onConflict((x) => x.column('idempotency_key').doNothing())
      .execute();
  }
  if (c.notify?.length) {
    await tx
      .insertInto('run_notifications')
      .values(
        c.notify.map((n) => ({
          idempotency_key: n.key,
          run_id: run.id,
          user_id: userId,
          type: n.type,
          message: n.message,
        })),
      )
      .onConflict((x) => x.column('idempotency_key').doNothing())
      .execute();
  }
  if (c.command) {
    await tx
      .updateTable('run_commands')
      .set({ processed_at: at, result: c.command.result })
      .where('id', '=', c.command.id)
      .where('run_id', '=', run.id)
      .where('processed_at', 'is', null)
      .execute();
  }
  await tx
    .updateTable('runs')
    .set({ status: c.status, updated_at: new Date(), ...(c.holding ? { holding: c.holding } : {}) })
    .where('id', '=', run.id)
    .execute();
  const state = JSON.stringify(c.state);
  await tx
    .insertInto('run_snapshots')
    .values({ run_id: run.id, user_id: userId, rev: c.rev, seq: newSeq, state })
    .onConflict((x) =>
      x.column('run_id').doUpdateSet({ rev: c.rev, seq: newSeq, state, updated_at: new Date() }),
    )
    .execute();
  return 'applied';
}

export async function applyChanges(
  tx: UserTx,
  userId: string,
  deviceId: string,
  request: RecordsRequest,
  now: Date,
): Promise<RecordsResponse> {
  if (!(await holdsLease(tx, deviceId, request.leaseId, now))) {
    throw new RecordConflict('lease_lost');
  }
  const results: RecordsResponse['results'] = [];
  for (const c of request.changes) {
    results.push({ instanceId: c.instanceId, rev: c.rev, outcome: await applyOne(tx, userId, c) });
  }
  return results.length ? { results } : { results: [] };
}
