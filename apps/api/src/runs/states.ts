// What the phone needs to carry on running: every run that is not finished, with its last
// state, revision and queued commands, plus the user's paper figures and the ledger totals the
// capital check uses. Finished runs are listed too, without commands, for the read-only copy.
import type { RecentRecordsResponse, RunStatesResponse } from '@optiq/shared';
import { sql } from 'kysely';
import type { UserTx } from '../db/tenant';

const iso = (d: Date | string): string => new Date(d).toISOString();

export async function loadRunStates(tx: UserTx): Promise<RunStatesResponse> {
  const rows = await tx
    .selectFrom('runs as r')
    .leftJoin('run_snapshots as s', 's.run_id', 'r.id')
    .select([
      'r.id',
      'r.definition_id',
      'r.definition',
      'r.index_code',
      'r.mode',
      'r.capital_paise',
      'r.max_loss_paise',
      'r.max_lots',
      'r.lot_multiplier',
      'r.holding',
      'r.expiry_pick',
      'r.status',
      'r.created_at',
      's.rev',
      's.seq',
      's.state',
    ])
    .orderBy('r.created_at')
    .execute();
  const commands = await tx
    .selectFrom('run_commands')
    .select(['id', 'run_id', 'request', 'created_at'])
    .where('processed_at', 'is', null)
    .orderBy('id')
    .execute();
  const ledger = await tx
    .selectFrom('ledger_entries')
    .select([
      'run_id',
      sql<string>`sum(amount_paise)`.as('total'),
      sql<string>`sum(amount_paise) filter (where kind in ('margin_block', 'margin_release'))`.as(
        'margin',
      ),
    ])
    .groupBy('run_id')
    .execute();
  const marginByRun: Record<string, number> = {};
  let total = 0;
  let margin = 0;
  for (const l of ledger) {
    total += Number(l.total ?? 0);
    const m = -Number(l.margin ?? 0);
    margin += m;
    if (l.run_id && m !== 0) marginByRun[l.run_id] = m;
  }
  return {
    runs: rows.map((r) => ({
      id: r.id,
      definitionId: r.definition_id,
      definition: r.definition,
      index: r.index_code,
      mode: r.mode,
      capitalPaise: Number(r.capital_paise),
      maxLossPaise: Number(r.max_loss_paise),
      maxLots: r.max_lots,
      lotMultiplier: r.lot_multiplier,
      holding: r.holding,
      expiryPick: r.expiry_pick,
      status: r.status,
      rev: r.rev ?? 0,
      seq: r.seq ?? 0,
      state: (r.state as Record<string, unknown> | null) ?? null,
      commands: commands
        .filter((c) => c.run_id === r.id)
        .map((c) => ({ id: String(c.id), request: c.request, createdAt: iso(c.created_at) })),
      createdAt: iso(r.created_at),
    })),
    paperOverrides: {},
    ledger: { totalPaise: total, marginInUsePaise: margin, marginByRun },
  };
}

/** The journal, fills and ledger of the last `days` days, for the phone's read-only copy. */
export async function loadRecent(tx: UserTx, since: Date): Promise<RecentRecordsResponse> {
  const events = await tx
    .selectFrom('run_events')
    .select(['run_id', 'seq', 'type', 'payload', 'created_at'])
    .where('created_at', '>=', since)
    .orderBy('created_at')
    .orderBy('seq')
    .limit(5000)
    .execute();
  const fills = await tx
    .selectFrom('run_fills as f')
    .innerJoin('run_orders as o', 'o.id', 'f.order_id')
    .select([
      'f.run_id',
      'o.leg_key',
      'o.instrument_key',
      'o.side',
      'f.quantity',
      'f.price_paise',
      'f.charges',
      'f.filled_at',
    ])
    .where('f.filled_at', '>=', since)
    .orderBy('f.filled_at')
    .limit(2000)
    .execute();
  const ledger = await tx
    .selectFrom('ledger_entries')
    .select(['id', 'run_id', 'kind', 'amount_paise', 'note', 'created_at'])
    .where('created_at', '>=', since)
    .orderBy('id')
    .limit(5000)
    .execute();
  const totalCharges = (c: unknown): number => {
    const v = (c as { totalPaise?: unknown } | null)?.totalPaise;
    return typeof v === 'number' ? v : 0;
  };
  return {
    since: since.toISOString(),
    events: events.map((e) => ({
      instanceId: e.run_id,
      seq: e.seq,
      type: e.type,
      payload: e.payload,
      createdAt: iso(e.created_at),
    })),
    fills: fills.map((f) => ({
      instanceId: f.run_id,
      legKey: f.leg_key,
      instrumentKey: f.instrument_key,
      side: f.side,
      quantity: f.quantity,
      pricePaise: Number(f.price_paise),
      chargesPaise: totalCharges(f.charges),
      filledAt: iso(f.filled_at),
    })),
    ledger: ledger.map((l) => ({
      id: Number(l.id),
      instanceId: l.run_id,
      kind: l.kind,
      amountPaise: Number(l.amount_paise),
      note: l.note,
      createdAt: iso(l.created_at),
    })),
  };
}
