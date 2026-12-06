// The user's own data for Phase 2: paper account and its opening ledger line, disclosure
// acceptance, the phone (device) each sign-in belongs to, the data connection (source name and
// expiry date only), rate-limit counters, and the append-only audit log. Row-level security on
// all of it. Adapted from the web app's migrations 0002, 0004 and 0005.
//
// How tenant isolation works: the API's ordinary data access runs inside `withUser()`
// (db/tenant.ts), which switches to the `optiq_app` role and sets `app.user_id` for one
// transaction. `optiq_app` cannot bypass row-level security, so every query sees only that
// user's rows, and with no user set it sees nothing (fails closed). The auth code uses the
// owner role, because sign-in has to look a user up before anyone is signed in.
//
// Append-only tables (ledger_entries, audit_log) refuse every update and delete, except the
// deletes of one user's rows inside an account erasure, which names that user in
// `optiq.erase_user` (account/erase.ts). A correction is a new entry.
//
// Hard rule: no column here can hold the user's market-data token.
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
  await sql`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'optiq_app') then
        create role optiq_app nologin noinherit nobypassrls;
      end if;
    end $$;
  `.execute(db);
  await sql`grant optiq_app to current_user`.execute(db);
  await sql`grant usage on schema public to optiq_app`.execute(db);

  // One row per phone the user signs in on. The install id is made by the app once per
  // install. Removing a device signs out every session on it.
  await db.schema
    .createTable('devices')
    .addColumn('id', 'text', (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()::text`))
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('install_id', 'text', (c) => c.notNull())
    .addColumn('platform', 'text', (c) => c.notNull().check(sql`platform in ('android', 'ios')`))
    .addColumn('model', 'text')
    .addColumn('app_version', 'text')
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('last_seen_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema
    .createIndex('devices_user_install_key')
    .on('devices')
    .columns(['user_id', 'install_id'])
    .unique()
    .execute();
  await sql`alter table sessions add column device_id text references devices (id)
    on delete cascade`.execute(db);
  await db.schema
    .createIndex('sessions_device_id_idx')
    .on('sessions')
    .column('device_id')
    .execute();

  await db.schema
    .createTable('paper_accounts')
    .addColumn('id', 'text', (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()::text`))
    .addColumn('user_id', 'text', (c) =>
      c.notNull().unique().references('users.id').onDelete('cascade'),
    )
    .addColumn('starting_capital_paise', 'bigint', (c) =>
      c.notNull().check(sql`starting_capital_paise > 0`),
    )
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();

  // Kinds are added by later migrations as features land (trades in Phase 4, bought capital in
  // Phase 8). One line per idempotency key, so a retried write is credited once.
  await db.schema
    .createTable('ledger_entries')
    .addColumn('id', 'bigserial', (c) => c.primaryKey())
    .addColumn('idempotency_key', 'text', (c) => c.notNull().unique())
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('paper_account_id', 'text', (c) =>
      c.notNull().references('paper_accounts.id').onDelete('cascade'),
    )
    .addColumn('kind', 'text', (c) =>
      c.notNull().check(sql`kind in ('opening_capital', 'correction')`),
    )
    .addColumn('amount_paise', 'bigint', (c) => c.notNull())
    .addColumn('note', 'text', (c) => c.notNull())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema
    .createIndex('ledger_entries_user_idx')
    .on('ledger_entries')
    .columns(['user_id', 'id'])
    .execute();
  await appendOnly(db, 'ledger_entries');

  await db.schema
    .createTable('risk_disclosure_acceptances')
    .addColumn('id', 'text', (c) => c.primaryKey().defaultTo(sql`gen_random_uuid()::text`))
    .addColumn('user_id', 'text', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('disclosure_version', 'text', (c) => c.notNull())
    .addColumn('accepted_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema
    .createIndex('risk_disclosure_acceptances_user_idx')
    .on('risk_disclosure_acceptances')
    .columns(['user_id', 'disclosure_version'])
    .unique()
    .execute();

  // Which data source the phone uses and when its token expires, for expiry reminders.
  // The token itself stays in the phone's Keystore and is never sent here.
  await db.schema
    .createTable('data_connections')
    .addColumn('user_id', 'text', (c) => c.primaryKey().references('users.id').onDelete('cascade'))
    .addColumn('source', 'text', (c) => c.notNull().check(sql`source in ('primary')`))
    .addColumn('expires_on', 'date', (c) => c.notNull())
    .addColumn('connected_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();

  // Fixed-window counters for the sign-in, sign-up and email routes. Keys hold hashes, never
  // email addresses. Old windows are removed as new ones are counted.
  await db.schema
    .createTable('rate_limits')
    .addColumn('key', 'text', (c) => c.primaryKey())
    .addColumn('count', 'integer', (c) => c.notNull())
    .addColumn('window_ends_at', 'timestamptz', (c) => c.notNull())
    .execute();
  await db.schema
    .createIndex('rate_limits_window_idx')
    .on('rate_limits')
    .column('window_ends_at')
    .execute();

  await db.schema
    .createTable('audit_log')
    .addColumn('id', 'bigserial', (c) => c.primaryKey())
    .addColumn('user_id', 'text', (c) => c.references('users.id'))
    .addColumn('action', 'text', (c) => c.notNull())
    .addColumn('ip_address', 'text')
    .addColumn('user_agent', 'text')
    .addColumn('details', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema
    .createIndex('audit_log_user_created_idx')
    .on('audit_log')
    .columns(['user_id', 'created_at'])
    .execute();
  await appendOnly(db, 'audit_log');

  // Row-level security. Each policy limits rows to the user set by withUser().
  const owned: Array<[table: string, column: string]> = [
    ['users', 'id'],
    ['sessions', 'user_id'],
    ['auth_accounts', 'user_id'],
    ['devices', 'user_id'],
    ['paper_accounts', 'user_id'],
    ['ledger_entries', 'user_id'],
    ['risk_disclosure_acceptances', 'user_id'],
    ['data_connections', 'user_id'],
    ['audit_log', 'user_id'],
  ];
  for (const [table, column] of owned) {
    const t = sql.table(table);
    await sql`alter table ${t} enable row level security`.execute(db);
    await sql`create policy tenant_isolation on ${t} to optiq_app
      using (${sql.ref(column)} = ${CURRENT_USER})
      with check (${sql.ref(column)} = ${CURRENT_USER})`.execute(db);
  }
  await sql`alter table verifications enable row level security`.execute(db);
  await sql`alter table rate_limits enable row level security`.execute(db);

  // What the app role may do. Anything not granted is refused even for the user's own rows.
  // auth_accounts holds password hashes, verifications holds email-link tokens and sessions
  // holds refresh-token hashes: the app role has no access to them.
  await sql`grant select on plans to optiq_app`.execute(db);
  await sql`grant select, update (name, updated_at) on users to optiq_app`.execute(db);
  await sql`grant select, insert on paper_accounts to optiq_app`.execute(db);
  await sql`grant select, insert on ledger_entries to optiq_app`.execute(db);
  await sql`grant usage on sequence ledger_entries_id_seq to optiq_app`.execute(db);
  await sql`grant select, insert on risk_disclosure_acceptances to optiq_app`.execute(db);
  await sql`grant select on devices to optiq_app`.execute(db);
  await sql`grant select, insert, update, delete on data_connections to optiq_app`.execute(db);
  await sql`grant select, insert on audit_log to optiq_app`.execute(db);
  await sql`grant usage on sequence audit_log_id_seq to optiq_app`.execute(db);
}
