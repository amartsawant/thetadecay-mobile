# Optiq mobile: notes for Claude Code

Android-first paper-trading app for Indian index options. A separate project from the Optiq
web app (`amartsawant/optiq`); packages are copied from there once, from a tagged commit, not
linked.

Source of truth, highest first: amar's latest decisions in the project thread, then these docs:

- Development plan (11 phases, each with a gate): https://claude.ai/artifact/TG6VQP4N16AsMJhciZShDr
- Product and system design: https://claude.ai/artifact/HZEVtmC36mstZWibW5Hn3G
- Screen designs: https://claude.ai/artifact/85QNWj5vpcwhujY8RdHrW6

Never settle an open decision in code: write down the options and ask amar. Each phase starts
only after amar approves its plan, and any issue or improvement goes to amar before the
course changes.

## Hard rules (never break)

- No live orders, ever. Paper trading only. No broker order client, even unused.
- No user code execution. Strategies are versioned, validated JSON from fixed menus.
- No invented strategy parameters. Official strategies stay marked `unapproved` until amar signs off.
- Every data provider sits behind an adapter. No vendor SDK, URL or symbol outside `packages/adapters`.
- The user's data token stays on the phone, in the Android Keystore. Never sent to our server,
  never logged, never in web storage or plain preferences, never in an export.
- No one user's market data, prices, P&L or results are shown to another user.
- The ledger is append-only. A correction is a new entry. Deleting an account erases all of that user's rows.
- Every decision and order is journaled with timestamp, inputs, reason, action and result.
- Stale data never triggers an adjustment. Alert instead.
- Restarts are safe: idempotency keys and sequence numbers, no duplicate fills or adjustments.
- Tenant isolation in the API and the database. The app is never the security boundary.
- No secrets in the repo, logs or error messages.
- No result claims. Show descriptive numbers and the method.

`tests/hard-rules.test.ts` enforces the checks a text scan can catch.

## Working here

- Node 24 (Capacitor 9's CLI needs it), pnpm 10. `pnpm check` must pass before a PR (CI runs it).
- `apps/mobile` is the app (Capacitor, React, Vite). Its app ID is a placeholder until amar
  names the app; it must change before the first Play upload.
- `apps/api` is the app's server (Fastify, Postgres, Better Auth); see its README. Mobile only:
  one account for the whole app, no website for now (amar, 6 Dec 2026). Its database tests
  need `DATABASE_URL`.
- `apps/phase0` is the Phase 0 data test app only.
- `packages/engine`, `shared` and `config` were copied from the web app; see `packages/PROVENANCE.md`.
- Android builds run in GitHub Actions (`Mobile APK`, `Phase 0 APK`); each APK is a run artifact.
- Lowest Android version: Android 10 (minSdk 29), amar, 6 Dec 2026.
- Plain functions and objects, files under ~300 lines, organised by feature, Zod at every edge,
  no `any`, money in integer paise, times stored in UTC and shown in IST.
- New library: give a one-line reason in the PR. Database changes: forward-only migrations.
