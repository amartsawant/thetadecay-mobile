# @optiq/config

Versioned JSON configuration: index profiles, plan limits, official strategy definitions.

- Must never: contain invented strategy parameters. Official strategies stay marked `unapproved` until the owner approves them.
- Must never: contain secrets.

## Official strategies

`src/strategies/official/` holds the three official strategies: 45 DTE positional, weekly short strangle and weekly long straddle. Their values are placeholders from the approved Phase 4 plan, marked `unapproved` and labelled "Values not approved" on every screen, until the owner gives or approves the real ones (decision register rows 1 to 4).

To approve a version: a stored version is frozen, so add a new version (same code, version + 1) with `status: 'approved'` and `approval: { by, on }`, then run `pnpm db:seed`. A test refuses an approved strategy without that record.
