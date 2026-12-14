# Task 05: reverse scoring happens in the database

Requirement: S7. Lane B, session 3. Script `025`.

## Why

The browser computes `scored_value = reverse ? 7 - raw : raw` (`src/app/survey/page.tsx`, around line 262) and the
database stores whatever it sends. Anyone posting to the API can store any `scored_value` from 1 to 6, whatever the
question's direction, and the report trusts it.

## What to build

### Script `025_score_in_database.sql`

- A `BEFORE INSERT OR UPDATE` trigger on `survey_responses` that sets
  `scored_value = scale_min + scale_max - raw_value` for a reverse item and `raw_value` otherwise. It reads the item by
  `item_id` from `survey_items` and **overwrites** whatever the client sent. For the current 1-6 items that's
  `7 - raw`, as now.
- The function is `SECURITY DEFINER` with a fixed `search_path`, so it works for `anon` and `authenticated` inserts
  alike. Callers get no new privileges.
- **Before creating the trigger**, assert that every existing row already matches the rule (count of mismatches = 0).
  If any don't, abort and report them; don't rewrite stored answers.
- Asserts its end state.

### `scripts/025_verify.sql`

As `anon` and as a signed-in teacher: an insert with a wrong `scored_value`, and one with none, both store the correct
value, for a reverse and a non-reverse item. Existing rows unchanged. Rolled back. The `019` and `021` verify scripts
still pass (they insert survey answers).

### App

- `src/app/survey/page.tsx`: stop computing `scored_value` and leave it out of the insert. The trigger fills it in before
  the `NOT NULL` and policy checks run. Confirm that on the throwaway database.
- `scripts/seed-synthetic-culture-scan.ts` keeps writing `scored_value` and keeps its invariant check (the trigger
  stores the same value).
- `npm run items:dry` still prints instrument hash `d9ca364b…` (nothing about the items changes).

## Watch for

Task 03 edits the mount effect in the same file (around line 105). Keep this change to the submit code.

## Done when

- `025_verify.sql` passes on a throwaway database; `015`-`021` verify still pass.
- In a browser, against a database with `025` applied: submitting the survey stores 26 rows with correct
  `scored_value`s. Check them on the throwaway database, never by reading the live table.
- CLAUDE.md's "Survey-taking flow" bullet no longer says the browser computes `scored_value`. The script list gets
  `025`, marked **WRITTEN, NOT YET APPLIED**. `docs/REQUIREMENTS.md`: S7 Built. The commit message says `025` must be
  applied before merging.
