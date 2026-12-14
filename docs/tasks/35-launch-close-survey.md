# Task 35: the lead launches and closes a Culture Scan

Requirement: S4 (part 2: the admin launches a survey from a template). Lane B, session 3. Script `038`. **Starts after
task 34, once 34 is on live** (its snapshot of the demo's surveys must include the follow-up). Rule 9 applies: this
task redefines `reset_demo()`.

## Why

Surveys are written by `npm run demo:setup` and by hand. No screen creates a wave or closes one, so a real school
couldn't run a second wave.

## Decided (2026-12-14)

- **The template is the instrument.** There is one frozen instrument (v2, hash `d9ca364b…`); "launch from a template"
  means starting the next wave of the School Culture Scan. No other templates, no editing questions.
- **Launch:** the next wave number for the school (highest + 1, or 1), status `active`, an optional close date (must be
  in the future). Several open surveys are allowed (the dashboard and the links already pick by survey).
- **Close:** sets `status = 'closed'` and `closes_at = now()` on an open survey of the lead's school. Closing can't be
  undone from the app. A closed survey releases its report if it meets the floor (as now, `023`).
- **The demo:** a visitor may launch a survey, but **no survey of the demo school can be closed**, including one a
  visitor launched (decided by the developer while planning Wave 4). `/report` and `/admin` show the latest closed
  survey (`chooseReportSurvey`), so a visitor's closed, empty wave would replace the demo's report (and task 36's
  comparison) for everyone until the nightly reset. `close_survey` refuses with `42501` and a message the page shows
  ("Surveys can't be closed in the demo; a school lead closes them here"). The demo school is the one whose surveys
  this script snapshots (`demo_baseline.surveys`), not an id written into the function. The nightly reset deletes
  surveys a visitor launched, with their answers, invitations and used codes.

## What to build

### Script `038_launch_close_survey.sql`

- `public.launch_survey(p_closes_at timestamptz default null)` returns the new survey's id; `public.close_survey(p_survey
  uuid)`. Both `SECURITY DEFINER`, EXECUTE to `authenticated` only, `42501` unless `is_school_admin()`; `close_survey`
  also `42501` for another school's survey or any survey of the demo school, `22023` for one already closed; `launch_survey`
  `22023` for a close date not in the future. No table grants or policies change (`authenticated` keeps no write path
  to `surveys` through RLS: check, and say what you found).
- **Rule 9:** snapshot the demo school's surveys into `demo_baseline.surveys` (id, wave, status, closes_at, name), and
  redefine `reset_demo()` as `027`'s body exactly (assert it) plus: delete the demo school's surveys not in the
  snapshot (their answers, invitations and used codes first, explicitly), and put every snapshot survey's wave,
  status, closes_at and name back. Return `surveys_deleted` too. Refuse to snapshot unless the demo school's surveys
  are exactly the three task 34 makes. Re-running retakes the snapshot; only right after a reset.
- Asserts its end state; safe to re-run; `notify pgrst, 'reload schema'`.

`scripts/038_verify.sql` (rolled back): the demo lead launches (wave 4, open) and gets `42501` closing it and closing
the open demo survey; a lead of a temporary non-demo school made inside the verify launches, closes (status `closed`,
`closes_at` set) and gets `22023` closing it again; a teacher and anon get `42501`/no access; that other school's lead
can't close the demo's; a bad night (a launched survey with an answer and an invitation, the demo survey's status
changed by the service key) is undone by `reset_demo()`, with the snapshot untouched. Re-run `027_verify.sql` and
`035_verify.sql`.

### App (`src/app/admin/survey/page.tsx`, task 21's page)

- "Start the next Culture Scan" (an optional close date, then a button) above the surveys table; "Close now" on each
  open survey with a one-line warning (closing can't be undone, and releases the report if enough people answered).
  In the demo school, the note "Surveys can't be closed in the demo; a school lead closes them here" in place of
  "Close now" (the function refuses anyway). Server actions on the session client; the refusals' messages shown on
  the page.
- CSS as its own block in `globals.css` (Edit tool).

## Know about

- CLAUDE.md for `027` gets "**Redefined by `038`**"; after re-running `035`, re-run `027`, then `038`. Update README
  rule 9's note and the Wave 5 row (retaking the snapshot now ends with `038`).
- `local-db.sh`: the coordinator adds `038` to `APPLIED` after applying it; your throwaway database applies it by hand.

## Not in this task

- Other templates, editing questions, reopening a closed survey, the comparison (task 36).

## Done when

- `038_verify.sql` passes on a throwaway database; every script in `VERIFY` and `privacy_verify.sql` still pass.
- Against live after `038` (coordinator): as the demo lead, launching makes wave 4, and the page offers no close
  in the demo (the function refuses closing wave 4 or the open demo survey with the message, over the API); `reset_demo()` removes wave 4 (`surveys_deleted` 1) and the state is
  back to the baseline.
- `docs/REQUIREMENTS.md`: S4 Partly (launch and close built). CLAUDE.md: `038` in the script list, **WRITTEN, NOT YET
  APPLIED**. The commit message says `038` must be applied before merging.
