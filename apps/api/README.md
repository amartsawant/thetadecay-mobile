# Optiq mobile API

The app's own server: accounts, sign-in, onboarding, the phone (device) records, the data
connection record (source and expiry date only) and account deletion. A trimmed copy of the
web app's API (`amartsawant/optiq`, `apps/api` at `8ef45a1`). It never calls a market-data
provider and never holds the user's data token.

## Run it

Needs Postgres 16. Set `DATABASE_URL` and `AUTH_SECRET` (32+ characters) in `.env` at the repo
root, then:

    pnpm --filter @optiq/api db:migrate
    pnpm --filter @optiq/api start

`API_URL` is the public address email links point to. Google sign-in is on when both
`GOOGLE_CLIENT_ID` (the web client the phone's Google sign-in issues ID tokens for) and
`GOOGLE_CLIENT_SECRET` are set.

## Sign-in on the phone

- `POST /v1/auth/sign-up`, then the emailed link confirms the address in a browser page.
- `POST /v1/auth/sign-in` or `POST /v1/auth/google` with the phone's install id returns a
  15-minute access token and a 30-day refresh token. The phone keeps both in the Keystore.
- Every other call sends `Authorization: Bearer <access token>`. `POST /v1/auth/refresh` gets a
  new access token. The database keeps only a hash of the refresh token.
- Signing in again on the same phone ends that phone's older session. Signing out, resetting
  the password, disabling or deleting the account stops the tokens at once.

## Differences from the web API

- No cookies, so no cross-site request checks; the phone sends a bearer token.
- No Valkey: sign-in rate limits are counted in Postgres (`rate_limits`).
- Fresh migrations (0001, 0002) for a new database, with only the tables Phase 2 needs. Later
  phases add theirs as new migrations.

## Tests

The database tests run when `DATABASE_URL` is set (CI always sets it, and fails without it).
They cover two-user isolation on every route and in the database, deletion of every row of a
user, and that no column can hold a market-data token.
