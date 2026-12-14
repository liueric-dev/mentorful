# Task 04: the report reads totals only, and only the school lead sees it

Requirements: P6 (aggregates through an admin-only function, not the service key), P8 (`/report` needs a signed-in
school lead and shows only their school), P9 (the code half: the `INCLUDE_SYNTHETIC` flag goes), O3 (the report stops
using the key). Lane A, session 2. Script `022`.

**Starts after task 01 is merged**, since signed-out visitors will reach `/report` through `/login`'s "Try as" buttons.

## Why

`src/lib/report/data.ts` reads every survey answer with the service-role key and does the math in Node. The client's
requirement is that reports get totals from the database and the key leaves the report. Once only a signed-in school
lead can call the function, the page has to be gated too, which is P8.

## What to build

### Script `022_culture_scan_aggregate.sql`

A `SECURITY DEFINER` function, same pattern as `conversation_log_count()` in `014`:

- `public.culture_scan_aggregate(p_survey uuid)`. Raises `42501` unless `is_school_admin()`, and unless the survey
  belongs to `my_school_id()`.
- Returns **summary numbers only, never rows**. The report's math (`src/lib/report/stats.ts`: means, SDs, 95% CIs,
  Pearson and partial correlations) needs only these:
  - `n` (complete respondents), `dropped` (respondents missing a whole dimension, listwise-dropped as `stats.ts` does),
    `synthetic_n` (respondents whose rows are synthetic)
  - per dimension: item count, mean, SD
  - the 4×4 covariance (or correlation) matrix of per-respondent dimension scores
  - Per-respondent dimension score = mean of `scored_value` over that dimension's active items, as in `dimensionScores`.
- All answers to the survey are included, synthetic or not (P9: in this copy only the demo sandbox holds synthetic rows).
- `revoke ... from public, anon; grant execute ... to authenticated`. Asserts its end state, as `015`-`021` do.
- Ends with `notify pgrst, 'reload schema';` (see CLAUDE.md on `PGRST202`).

### `scripts/022_verify.sql`

Run as the demo admin, the result matches the reference numbers in CLAUDE.md ("Validated math": n 50; means 3.10 /
4.61 / 4.52 / 4.54; raw correlations .412 / .312 / .260 / .603 / .644 / .575). Also: a teacher gets `42501`; `anon`
cannot execute; another school's survey is refused; `survey_responses` stays unreadable. Everything rolled back.

### App

- `src/lib/report/stats.ts`: a function that builds `ReportStats` from the aggregate. Share the math with
  `computeReportStats`; don't fork it. `computeReportStats(rows, items)` stays, because `npm run synthetic:stats` uses it.
- **Test:** on the synthetic generator's output (`scripts/seed-synthetic-culture-scan.ts`), both paths give the same
  `ReportStats` to within 1e-9. The aggregate's arithmetic can be mirrored in TypeScript for the test.
- `src/lib/report/data.ts`: call the function with the **session client** (`src/lib/supabase/server.ts`). No
  `createAdminClient`, no `INCLUDE_SYNTHETIC`; `includesSynthetic` becomes `synthetic_n > 0`, so the amber banner stays
  honest. A `PGRST202` shows the "misconfigured" state, saying the schema cache needs a reload. `MIN_RESPONDENTS` stays
  at 1 (P2 is a later task).
- `src/app/report/page.tsx`: signed out → `/login?next=/report`. Signed in but not an admin → `/dashboard` with a notice
  that the report is for school leadership. Add that notice key to `NOTICES` in `src/app/dashboard/page.tsx`. Replace
  the "intentionally PUBLIC" comment.
- `src/app/page.tsx`: the comment saying the demo cards work without an account is no longer true for the report card.
  Fix the comment; keep the card.
- `src/lib/supabase/admin.ts`: the comment lists the key's remaining users (demo sign-in, the nightly reset).

## Not in this task

- The participation floor (P2), small-group hiding (P1), release after close (P5), CSV (S5).
- Deleting synthetic rows or the `synthetic` column.
- Removing the key from Vercel. That's the real copy's setup (O8).

## Done when

- `022_verify.sql` passes on a throwaway database, and `015`-`021` verify still pass.
- Locally, against a throwaway or live database with `022` applied: the demo lead sees the same six slides and numbers
  as before; the demo teacher is sent to `/dashboard` with the notice; signed out lands on `/login?next=/report`, and
  "Try as school lead" lands on the report.
- `grep -n createAdminClient src/lib/report` finds nothing.
- `docs/REQUIREMENTS.md`: P6 and P8 Built; P9 and O3 Status updated. The CLAUDE.md script list gets `022`, marked
  **WRITTEN, NOT YET APPLIED**. The commit message says `022` must be applied before merging.
