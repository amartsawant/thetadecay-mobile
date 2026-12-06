# Where these packages came from

`engine`, `shared` and `config` were copied once from the Optiq web app
(`amartsawant/optiq`, master at commit `8ef45a1`, 6 Dec 2026), with their tests. They are
not linked: the two projects now change separately.

Changes made here since the copy:

- `config/src/plans.ts`: Pro may no longer change paper capital for free. Starting capital is
  chosen once at sign-up and more is bought in the app (amar, 6 Dec 2026).
- `shared/src/health.ts`: readiness checks Postgres only (the mobile API has no Valkey).
- `shared/src/api/mobile-auth.ts` (new): the phone's sign-in, device and data-connection shapes.

The backtest and history code was kept, although the mobile plan listed it to leave out. It is
wired into the engine, it is pure code, and it may later run "Show what happens" on the phone.
It will be pruned once each piece is replaced.
