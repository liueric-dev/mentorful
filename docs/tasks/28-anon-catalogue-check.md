# Task 28: a catalogue check of what signed-out visitors can reach

Requirement: P12. Lane F, session 1. No script. **Starts after task 20 is merged** (`027` changes exactly what `anon`
may reach).

## Why

`018` asserts anon's grants once, when applied; `privacy_verify.sql` checks named objects. A new table or function left
open to `anon` would pass `npm run test:db` unless someone listed it.

## What to build

- In `scripts/privacy_verify.sql`, a P12 check over the catalogue: every table, view, materialised view, sequence and
  function in `public` (and any other schema the API exposes), listing what `anon` holds directly or through `PUBLIC`
  (`has_table_privilege`, `has_sequence_privilege`, `has_function_privilege`), and comparing with the expected set after
  `027`: SELECT on `survey_items`; EXECUTE on `survey_is_open`, `survey_link_for`, `submit_survey`. Anything else
  fails, naming the object and the privilege. Also check that `anon` has no USAGE on `survey_private` and
  `demo_baseline`.
- Add P12 to the map at the top of the file and to `reqs`.
- Prove it bites: in the same rolled-back transaction, grant `anon` SELECT on a scratch table and expect the check to
  report it (then the transaction's rollback removes it), so the test can't pass vacuously.

## Done when

- `npm run test:db -- 55431` passes, and fails when an extra grant is added (shown in the commit message).
- `docs/REQUIREMENTS.md`: P12 Built.
