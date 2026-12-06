# Optiq mobile (thetadecay-mobile)

Android-first paper-trading app for Indian index options. Paper trading only: it never
places real orders. See `CLAUDE.md` for the rules and the design documents.

## Phase 0

`apps/phase0` is a small Android test app that checks market data works on a phone before
the real app is built. How to install and run it: `docs/phase0_test_protocol.md`.

```sh
pnpm install
pnpm check          # lint, format, types, tests, audit
pnpm phase0:build   # build the test app's web part
```

The APK is built by the `Phase 0 APK` GitHub Actions workflow.
