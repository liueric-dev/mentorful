# Task 10: automated privacy tests

Requirement: O5 (the open half: automated tests for the privacy rules P1 to P9). Lane F, session 1. No numbered script.

## Why

The database rules are tested by `scripts/0*_verify.sql`, run by hand, one at a time. Nothing runs them all at once,
and a few privacy rules have no test at all. Decided Dec 2026: one local command, no CI (the repo has none).

## What to build

### `scripts/local-db.sh test <port>`

A new command: `up` on the given port (which already runs the `VERIFY` list), then `scripts/privacy_verify.sql`, then
`down`, whatever happened. Exits non-zero if any script failed, and prints which. Keeps the logs of a failed run (say
where) and removes the database files otherwise.

`package.json`: `"test:db": "scripts/local-db.sh test"`, run as `npm run test:db -- <port>` (each session uses its own
Postgres port; see the README).

### `scripts/privacy_verify.sql`

Rolled back, like the other verify scripts. It opens with a comment table mapping each of P1 to P9 to the file that
tests it (or "app only" / "not built yet"). Then it tests what nothing tests today:

- **P3:** signed in as the admin (the first login, linked to Morgan Reyes, as the verify scripts do), `select` on
  `conversation_logs` returns 0 rows and on `survey_responses` is refused or returns 0 rows.
- **P7:** as `anon`, `profiles`, `schools`, `cycles`, `pairings`, `conversation_logs`, `invites` and `surveys` are
  refused; `my_school_id()`, `is_school_admin()`, `conversation_log_count()`, `concern_domain_counts()` and
  `culture_scan_aggregate()` cannot be executed; `survey_items` can be read and `survey_is_open()` called.
- **P9:** neither `anon` nor `authenticated` can insert a `synthetic = true` answer.
- **P1 (conversation logs):** `concern_domain_counts()` returns no count below 5 (a domain with 1-4 submitted logs comes
  back null; one with none is absent).

Each check raises with a message naming the requirement on failure, and ends with a `notice` per requirement on pass.

## Know about

- Task 11 adds P1, P2 and P5 checks for the survey aggregate in `023_verify.sql` and updates the map at the top of
  `privacy_verify.sql`. Tasks that add a verify script don't edit `VERIFY`; the coordinator adds each script after
  applying it to live.
- `local-db.sh` is also edited by tasks 11 and 14 (small, separate places). Keep the new command self-contained.

## Not in this task

- CI (GitHub Actions). Decided Dec 2026: local only.
- Browser-level checks of P8 (`/report`'s gate). Those stay manual.

## Done when

- `npm run test:db -- 55431` passes on `main`, and fails with a readable message if one check is broken on purpose
  (try it, then revert).
- README rule 10 says `npm run test:db -- <port>` passes before a task is finished.
- `docs/REQUIREMENTS.md`: O5 Built (or Partly, saying what is left).
