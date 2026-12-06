// The single Postgres pool and Kysely instance for the API process, and the table types.
import { Kysely, PostgresDialect, type ColumnType, type Generated } from 'kysely';
import pg from 'pg';

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;

export interface Database {
  plans: { code: string; name: string; created_at: Timestamp };
  users: {
    id: string;
    name: string;
    email: string;
    email_verified: boolean;
    image: string | null;
    plan_code: Generated<string>;
    status: Generated<'active' | 'disabled'>;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  // Owner role only. `token` holds the SHA-256 of the phone's refresh token, never the token.
  sessions: {
    id: string;
    user_id: string;
    token: string;
    device_id: string | null;
    expires_at: Timestamp;
    ip_address: string | null;
    user_agent: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  // Owner role only (the auth library). The app role has no access to these two tables.
  auth_accounts: {
    id: string;
    user_id: string;
    account_id: string;
    provider_id: string;
    password: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  verifications: {
    id: string;
    identifier: string;
    value: string;
    expires_at: Timestamp;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  devices: {
    id: Generated<string>;
    user_id: string;
    install_id: string;
    platform: 'android' | 'ios';
    model: string | null;
    app_version: string | null;
    created_at: Timestamp;
    last_seen_at: Timestamp;
  };
  paper_accounts: {
    id: Generated<string>;
    user_id: string;
    // bigint comes back from pg as a string; convert with Number() (safe below 2^53 paise).
    starting_capital_paise: ColumnType<string, number, number>;
    created_at: Timestamp;
  };
  ledger_entries: {
    id: Generated<string>;
    idempotency_key: string;
    user_id: string;
    paper_account_id: string;
    kind:
      | 'opening_capital'
      | 'correction'
      | 'realised_pnl'
      | 'settlement'
      | 'charge'
      | 'margin_block'
      | 'margin_release';
    amount_paise: ColumnType<string, number, never>;
    note: string;
    run_id: ColumnType<string | null, string | null | undefined, never>;
    created_at: Timestamp;
  };
  runs: {
    id: Generated<string>;
    user_id: string;
    paper_account_id: string;
    definition_id: string;
    definition: ColumnType<unknown, string, never>;
    index_code: string;
    mode: string;
    capital_paise: ColumnType<string, number, never>;
    max_loss_paise: ColumnType<string, number, never>;
    max_lots: number;
    lot_multiplier: ColumnType<number, number | undefined, never>;
    holding: string | null;
    expiry_pick: string | null;
    status: ColumnType<string, string | undefined, string>;
    created_at: Timestamp;
    updated_at: ColumnType<Date, Date | undefined, Date>;
  };
  run_snapshots: {
    run_id: string;
    user_id: string;
    rev: number;
    seq: number;
    state: ColumnType<unknown, string, string>;
    updated_at: ColumnType<Date, Date | undefined, Date>;
  };
  run_events: {
    run_id: string;
    seq: number;
    user_id: string;
    type: string;
    payload: ColumnType<unknown, string, never>;
    decided_at: ColumnType<Date, Date, never>;
    created_at: Timestamp;
  };
  run_orders: {
    id: Generated<string>;
    leg_key: string;
    intent_key: string;
    run_id: string;
    user_id: string;
    position_id: string;
    instrument_key: string;
    side: 'buy' | 'sell';
    effect: 'open' | 'close';
    quantity: number;
    lots: number;
    status: 'pending' | 'filled' | 'cancelled' | 'rejected';
    reason: string | null;
    created_at: Timestamp;
    updated_at: ColumnType<Date, Date | undefined, Date>;
  };
  run_fills: {
    id: Generated<string>;
    order_id: string;
    run_id: string;
    user_id: string;
    price_paise: ColumnType<string, number, never>;
    reference_price_paise: ColumnType<string, number, never>;
    slippage_paise: ColumnType<string, number, never>;
    quantity: number;
    charges: ColumnType<unknown, string, never>;
    model_version: string;
    price_exchange_ts: ColumnType<Date, Date, never>;
    filled_at: ColumnType<Date, Date, never>;
    created_at: Timestamp;
  };
  run_commands: {
    id: Generated<string>;
    run_id: string;
    user_id: string;
    request: ColumnType<unknown, string, never>;
    created_at: Timestamp;
    processed_at: Date | null;
    result: string | null;
  };
  run_notifications: {
    id: Generated<string>;
    idempotency_key: string;
    run_id: string;
    user_id: string;
    type: string;
    message: string;
    created_at: Timestamp;
    sent_at: Date | null;
  };
  run_leases: {
    user_id: string;
    lease_id: string;
    device_id: string;
    expires_at: Date;
    updated_at: ColumnType<Date, Date | undefined, Date>;
  };
  risk_disclosure_acceptances: {
    id: Generated<string>;
    user_id: string;
    disclosure_version: string;
    accepted_at: Timestamp;
  };
  data_connections: {
    user_id: string;
    source: 'primary';
    // A date column: read it with to_char() so no time zone can shift the day.
    expires_on: ColumnType<Date, string, string>;
    connected_at: Timestamp;
    updated_at: Timestamp;
  };
  rate_limits: { key: string; count: number; window_ends_at: Timestamp };
  audit_log: {
    id: Generated<string>;
    user_id: string | null;
    action: string;
    ip_address: string | null;
    user_agent: string | null;
    details: ColumnType<unknown, string | undefined, never>;
    created_at: Timestamp;
  };
}

export function createPool(databaseUrl: string): pg.Pool {
  return new pg.Pool({ connectionString: databaseUrl, max: 10 });
}

export function createDb(pool: pg.Pool): Kysely<Database> {
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
