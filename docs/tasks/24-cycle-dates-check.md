# Task 24: a cycle ends after it starts

Requirement: C10 (the database refuses a cycle whose end is not after its start). Lane C, session 4. Script `036`.
**Starts after task 23** (same session).

## Why

`cycles` has no CHECK on its dates and both may be null; the cycle screen (C1) is the only guard, and the API isn't.

## What to build

### Script `036_cycle_dates_check.sql`

- Preflight: refuse (with the offending ids) if any cycle has `ends_at <= starts_at`. Changes no rows.
- Add `cycles_dates_check CHECK (starts_at is null or ends_at is null or ends_at > starts_at)`. Guard by **definition**,
  not name (the `007` lesson): if a CHECK with this definition already exists, do nothing; if a constraint of this name
  exists with another definition, stop.
- Asserts exactly one such CHECK at the end.

`scripts/036_verify.sql` (rolled back): as the demo lead, inserting a cycle that ends on or before its start is refused
(`23514`); a valid one and one with a null end are accepted; `reset_demo()` still runs (the demo cycle passes).

### App

- `/admin/cycles`' create action turns `23514` into the same message the form already shows for bad dates.

## Know about

- Nulls stay allowed: the seed's columns are nullable and the reset restores from the snapshot as is.

## Done when

- `036_verify.sql` passes; every script in `VERIFY` and `privacy_verify.sql` still pass.
- `docs/REQUIREMENTS.md`: C10 Built. CLAUDE.md: `036` in the script list, **WRITTEN, NOT YET APPLIED**. The app part
  works before or after the script, so merging needs no order; say so in the commit message.
