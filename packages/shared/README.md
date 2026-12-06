# @optiq/shared

Zod schemas and types used by the API, the web app and the worker, so all three agree on every shape.

- Must never: import server-only code (database, Redis, Node APIs) — the web app imports this package.
- Test: `pnpm test` from the repo root.
