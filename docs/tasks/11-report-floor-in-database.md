# Task 11: the report's floor, small groups and release, enforced in the database

Requirements: P11 (the floor lives in the database), P2 (30 respondents or 60% of faculty, whichever is higher; the
network needs 25), P1 (nothing under 5), P5 (results only after the survey closes, the database half and the demo's two
surveys), S11 (the report survives one or two respondents). Lane A, session 2. Script `023`.

## Why

`culture_scan_aggregate()` (script `022`) returns means and SDs at any n, to a lead who calls it over the API. The only
floor is `MIN_RESPONDENTS = 1` in `src/lib/report/data.ts`, and with fewer than 3 respondents `stats.ts` throws and the
page crashes. Nothing stops a lead reading results while the survey is still open.

## Decided (Dec 2026)

- **Headcount** = every profile in the survey's school, teachers and leads, signed in or not (roster rows added by
  task 14 count from the moment they're added).
- **Floor** = `greatest(30, ceil(0.6 * headcount))`. The demo school has 53 profiles, so its floor is 32 and wave 1's 50
  respondents clear it.
- **P1** covers private data only (survey answers and conversation logs). The aggregate has no subgroup breakdowns, so
  here P1 means: below 5, nothing but the count.
- **Closed** = `status = 'closed' or closes_at <= now()`. One definition, used by both the aggregate and
  `survey_is_open()`.
- **The demo gets two surveys** (P5): wave 1, closed, holding the 50 synthetic respondents behind the report; wave 2,
  open, for visitors. The nightly reset already deletes non-synthetic answers.

## What to build

### Script `023_report_release_floor.sql`

- **Redefine `public.culture_scan_aggregate(p_survey uuid)`.** Same gate (admin, own school, `42501` otherwise), same
  arithmetic, and the same jsonb shape, with three new keys: `status`, `headcount` and `floor`.
  - `status = 'open'` while the survey is not closed: `n`, `dropped`, `synthetic_n`, `headcount`, `floor` only. No
    `dimensions`, no `covariance`.
  - `status = 'below-floor'` when closed and `n < floor`: the same counts only.
  - `status = 'released'` when closed and `n >= floor`: everything, as today. `covariance` is null if `n < 25` (P2's
    network rule; unreachable while the floor is at least 30, but stated in the function).
  - Never `dimensions` or `covariance` when `n < 5`, whatever the floor (P1). Assert it.
- **Redefine `public.survey_is_open(sid uuid)`** as "exists and not closed", by the definition above. `create or replace`
  keeps `anon`'s EXECUTE grant (`018`); assert that it still holds.
- `notify pgrst, 'reload schema';` at the end. Assert the end state, as `022` does.

### `scripts/023_verify.sql`

As the demo admin, rolled back: wave 1 closed gives `released` with the reference numbers (n 50, means 3.10 / 4.61 /
4.52 / 4.54), `headcount` 53 and `floor` 32. Then, inside the transaction: reopen wave 1 → `open` and no means; close it
with the headcount raised to 84 or more (add roster rows; the floor becomes 51) → `below-floor`; a closed survey with 4 respondents → counts only; an
open survey → `survey_is_open()` true, a closed one → false (both `closes_at` and `status`). A teacher still gets
`42501`. `022_verify.sql` still passes once wave 1 is closed.

Update the P1/P2/P5 lines of the map at the top of `scripts/privacy_verify.sql` (task 10) to point here.

### The demo's two surveys

- `scripts/setup-demo-accounts.ts` (idempotent, converges on a second run): set wave 1 (`ec3b0a3a-1e4b-4f47-bc50-
  de5b2832e60f`) to `status = 'closed'` with `closes_at` = its `created_at` (or another fixed past time); upsert wave 2
  on a fixed id (`d3300000-0000-4000-8000-000000000301`): same school, "School Culture Scan", `wave = 2`,
  `status = 'active'`, `closes_at` null. `--remove` puts wave 1 back as the seed has it and deletes wave 2 with its answers.
- `src/lib/demo.ts`: export both ids (`DEMO_SURVEY_WAVE1_ID`, `DEMO_SURVEY_WAVE2_ID`). Task 15 links to wave 2.
- `scripts/local-db.sh`: the same two changes in SQL, as a function run by a new pseudo-entry `DEMO_SURVEYS` (the way
  `DEMO` works). Until the coordinator adds `023 DEMO_SURVEYS` to `APPLIED`, run it by hand with a new command,
  `scripts/local-db.sh demo-surveys <port>`, after applying `023`.

### App

- `src/lib/report/data.ts`: `MIN_RESPONDENTS` goes. `loadReportStats` maps the aggregate's `status`: `open` → a new
  `{ status: "open", n }`; `below-floor` → `{ status: "below-floor", n, floor }`; `released` → `ok`, through
  `reportStatsFromAggregate`. Nothing but `released` reaches `stats.ts`.
- `src/lib/report/stats.ts`: `CultureScanAggregate` gains the new keys. `reportStatsFromAggregate` refuses anything but
  `released`. A test feeds it n = 1 and n = 2 aggregates and checks `loadReportStats`-style mapping never throws
  (S11). Put the mapping in a pure function so it can be tested without Supabase.
- `src/app/report/page.tsx`: an "open" state: "*n* responses so far. Results are released after the survey closes."
  The below-floor message names the floor and says it is 30 or 60% of the faculty, whichever is higher.
- `/admin`'s CTE metric (it calls `loadReportStats`) shows "n/a" for the new states, with a note ("scan open" or "below
  floor"). A small edit in Lane C's file.

## Know about

- Until task 12, the report still reads `NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID`, which points at wave 1 on live, so the
  live report keeps working once wave 1 is closed.
- **Order on live:** apply `023`, then run `npm run demo:setup` straight away. Between the two, the live report shows
  "open". `survey_is_open()` returning false for wave 1 also closes the public `/survey` (it submits to wave 1 until
  task 15) until task 15 lands. That's acceptable on the sandbox for a short time; say so in the commit message.
- `reset_demo()` (`021`) doesn't snapshot surveys; no visitor can write them. Rule 9 doesn't apply.

## Not in this task

- Picking the survey from the lead's school (S12, task 12). Efficacy as the headline (S3, task 13).
- Small-group hiding on `/admin`'s roster or pairing bars (decided: P1 covers private data only).
- A screen to close a survey (S4, Wave 4).

## Done when

- `023_verify.sql` passes on a throwaway database with the demo surveys step run, and `015`-`022`, `025`, `031`, `032`
  verify and `privacy_verify.sql` still pass.
- Locally against live after `023` and `demo:setup` (coordinator): the demo lead sees the six slides with the reference
  numbers; with wave 1 reopened in a throwaway database, the page shows the open state instead of crashing.
- `npm test` covers the n = 1 and n = 2 cases.
- `docs/REQUIREMENTS.md`: P11, P2 and S11 Built; P1 and P5 updated (P1: private data only; P5: database half and demo
  surveys built). The CLAUDE.md script list gets `023`, marked **WRITTEN, NOT YET APPLIED**, and the pre-pilot gate's
  `MIN_RESPONDENTS` section a line saying it is done. The commit message says `023` and `demo:setup` must run before
  merging.
