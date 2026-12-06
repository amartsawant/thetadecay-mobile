// Phase 4: the user's strategy runs and their records. The phone runs the engine and writes
// every result here first (the server is the source of truth); this database never sees a
// market-data token or calls a data provider. Adapted from the web app's migration 0004.
//
// - runs: one row per started strategy, with the definition it was started from (copied, so a
//   later version of the strategy never changes a running one).
// - run_snapshots: the engine state after the latest change, its revision and journal sequence.
// - run_events: the journal, append-only, numbered per run.
// - run_orders and run_fills: paper orders by leg key, and one fill per order (append-only).
// - ledger_entries gains the paper-trading kinds and a run reference.
// - run_commands: what the user asked (pause, stop, approve...) for the phone to apply.
// - run_leases: which phone runs this user's strategies now (one at a time).
//
// Every table has row-level security by user. Append-only tables allow deletes only inside an
// account erasure (optiq.erase_user), as in migration 0002.
import { sql, type Kysely } from 'kysely';

const CURRENT_USER = sql.raw(`nullif(current_setting('app.user_id', true), '')`);

async function appendOnly(db: Kysely<unknown>, table: string): Promise<void> {
  const fn = sql.raw(`${table}_append_only`);
  await sql`create function ${fn}() returns trigger language plpgsql as $$
    begin
      if tg_op = 'DELETE'
        and old.user_id is not null
        and old.user_id = nullif(current_setting('optiq.erase_user', true), '') then
        return old;
      end if;
      raise exception '${sql.raw(table)} is append-only';
    end $$`.execute(db);
  await sql`create trigger ${sql.raw(`${table}_no_change`)} before update or delete
    on ${sql.table(table)} for each row execute function ${fn}()`.execute(db);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('runs')
    .addColumn('id', 'text', (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()::text`))
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('paper_account_id', 'text', (c) => c.notNull().references('paper_accounts.id'))
    .addColumn('definition_id', 'text', (c) => c.notNull())
    .addColumn('definition', 'jsonb', (c) => c.notNull())
    .addColumn('index_code', 'text', (c) => c.notNull())
    .addColumn('mode', 'text', (c) =>
      c.notNull().check(sql`mode in ('automatic', 'approval', 'alert')`),
    )
    .addColumn('capital_paise', 'bigint', (c) => c.notNull().check(sql`capital_paise > 0`))
    .addColumn('max_loss_paise', 'bigint', (c) => c.notNull().check(sql`max_loss_paise > 0`))
    .addColumn('max_lots', 'integer', (c) => c.notNull().check(sql`max_lots > 0`))
    .addColumn('lot_multiplier', 'integer', (c) => c.notNull().defaultTo(1))
    .addColumn('holding', 'text')
    .addColumn('expiry_pick', 'text')
    .addColumn('status', 'text', (c) => c.notNull().defaultTo('validating'))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema.createIndex('runs_user_idx').on('runs').columns(['user_id', 'status']).execute();

  await db.schema
    .createTable('run_snapshots')
    .addColumn('run_id', 'text', (c) => c.primaryKey().references('runs.id').onDelete('cascade'))
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('rev', 'integer', (c) => c.notNull())
    .addColumn('seq', 'integer', (c) => c.notNull())
    .addColumn('state', 'jsonb', (c) => c.notNull())
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();

  await db.schema
    .createTable('run_events')
    .addColumn('run_id', 'text', (c) => c.notNull().references('runs.id').onDelete('cascade'))
    .addColumn('seq', 'integer', (c) => c.notNull())
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('type', 'text', (c) => c.notNull())
    .addColumn('payload', 'jsonb', (c) => c.notNull())
    .addColumn('decided_at', 'timestamptz', (c) => c.notNull())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addPrimaryKeyConstraint('run_events_pkey', ['run_id', 'seq'])
    .execute();
  await db.schema
    .createIndex('run_events_user_idx')
    .on('run_events')
    .columns(['user_id', 'created_at'])
    .execute();
  await appendOnly(db, 'run_events');

  await db.schema
    .createTable('run_orders')
    .addColumn('id', 'text', (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()::text`))
    .addColumn('leg_key', 'text', (c) => c.notNull().unique())
    .addColumn('intent_key', 'text', (c) => c.notNull())
    .addColumn('run_id', 'text', (c) => c.notNull().references('runs.id').onDelete('cascade'))
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('position_id', 'text', (c) => c.notNull())
    .addColumn('instrument_key', 'text', (c) => c.notNull())
    .addColumn('side', 'text', (c) => c.notNull().check(sql`side in ('buy', 'sell')`))
    .addColumn('effect', 'text', (c) => c.notNull().check(sql`effect in ('open', 'close')`))
    .addColumn('quantity', 'integer', (c) => c.notNull().check(sql`quantity > 0`))
    .addColumn('lots', 'integer', (c) => c.notNull())
    .addColumn('status', 'text', (c) =>
      c.notNull().check(sql`status in ('pending', 'filled', 'cancelled', 'rejected')`),
    )
    .addColumn('reason', 'text')
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema
    .createIndex('run_orders_user_idx')
    .on('run_orders')
    .columns(['user_id', 'created_at'])
    .execute();

  await db.schema
    .createTable('run_fills')
    .addColumn('id', 'text', (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()::text`))
    .addColumn('order_id', 'text', (c) => c.notNull().unique().references('run_orders.id'))
    .addColumn('run_id', 'text', (c) => c.notNull().references('runs.id').onDelete('cascade'))
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('price_paise', 'bigint', (c) => c.notNull())
    .addColumn('reference_price_paise', 'bigint', (c) => c.notNull())
    .addColumn('slippage_paise', 'bigint', (c) => c.notNull())
    .addColumn('quantity', 'integer', (c) => c.notNull())
    .addColumn('charges', 'jsonb', (c) => c.notNull())
    .addColumn('model_version', 'text', (c) => c.notNull())
    .addColumn('price_exchange_ts', 'timestamptz', (c) => c.notNull())
    .addColumn('filled_at', 'timestamptz', (c) => c.notNull())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema
    .createIndex('run_fills_user_idx')
    .on('run_fills')
    .columns(['user_id', 'filled_at'])
    .execute();
  await appendOnly(db, 'run_fills');

  await sql`alter table ledger_entries drop constraint ledger_entries_kind_check`.execute(db);
  await sql`alter table ledger_entries add constraint ledger_entries_kind_check check (kind in
    ('opening_capital', 'correction', 'realised_pnl', 'settlement', 'charge', 'margin_block',
     'margin_release'))`.execute(db);
  await db.schema
    .alterTable('ledger_entries')
    .addColumn('run_id', 'text', (c) => c.references('runs.id').onDelete('cascade'))
    .execute();
  await db.schema
    .createIndex('ledger_entries_run_idx')
    .on('ledger_entries')
    .column('run_id')
    .execute();

  await db.schema
    .createTable('run_commands')
    .addColumn('id', 'bigserial', (c) => c.primaryKey())
    .addColumn('run_id', 'text', (c) => c.notNull().references('runs.id').onDelete('cascade'))
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('request', 'jsonb', (c) => c.notNull())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('processed_at', 'timestamptz')
    .addColumn('result', 'text')
    .execute();
  await sql`create index run_commands_pending_idx on run_commands (user_id, id)
    where processed_at is null`.execute(db);

  // Things to tell the user (alerts, proposals), written with the change; push reads them later.
  await db.schema
    .createTable('run_notifications')
    .addColumn('id', 'bigserial', (c) => c.primaryKey())
    .addColumn('idempotency_key', 'text', (c) => c.notNull().unique())
    .addColumn('run_id', 'text', (c) => c.notNull().references('runs.id').onDelete('cascade'))
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('type', 'text', (c) => c.notNull())
    .addColumn('message', 'text', (c) => c.notNull())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('sent_at', 'timestamptz')
    .execute();

  await db.schema
    .createTable('run_leases')
    .addColumn('user_id', 'text', (c) => c.primaryKey().references('users.id').onDelete('cascade'))
    .addColumn('lease_id', 'text', (c) => c.notNull())
    .addColumn('device_id', 'text', (c) => c.notNull().references('devices.id').onDelete('cascade'))
    .addColumn('expires_at', 'timestamptz', (c) => c.notNull())
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();

  const owned = [
    'runs',
    'run_snapshots',
    'run_events',
    'run_orders',
    'run_fills',
    'run_commands',
    'run_notifications',
    'run_leases',
  ];
  for (const table of owned) {
    const t = sql.table(table);
    await sql`alter table ${t} enable row level security`.execute(db);
    await sql`create policy tenant_isolation on ${t} to optiq_app
      using (user_id = ${CURRENT_USER}) with check (user_id = ${CURRENT_USER})`.execute(db);
  }
  await sql`grant select, insert, update (status, holding, updated_at) on runs to optiq_app`.execute(
    db,
  );
  await sql`grant select, insert, update on run_snapshots to optiq_app`.execute(db);
  await sql`grant select, insert on run_events to optiq_app`.execute(db);
  await sql`grant select, insert, update (status, reason, updated_at) on run_orders to optiq_app`.execute(
    db,
  );
  await sql`grant select, insert on run_fills to optiq_app`.execute(db);
  await sql`grant select, insert, update (processed_at, result) on run_commands to optiq_app`.execute(
    db,
  );
  await sql`grant usage on sequence run_commands_id_seq to optiq_app`.execute(db);
  await sql`grant select, insert on run_notifications to optiq_app`.execute(db);
  await sql`grant usage on sequence run_notifications_id_seq to optiq_app`.execute(db);
  await sql`grant select, insert, update, delete on run_leases to optiq_app`.execute(db);
}
