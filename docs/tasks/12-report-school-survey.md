# Task 12: the report picks the lead's own school's survey

Requirement: S12. Lane A, session 2. No database script. **Starts after task 11** (same lane, same files).

## Why

`loadReportStats` reads the survey id from `NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID`. A lead of any other school sees
"misconfigured", and with the demo's two surveys (task 11) the report has to pick the closed one.

## What to build

- `src/lib/report/data.ts`: read the lead's school's surveys on the session client (`"school members can read surveys"`
  already allows it) and pick the **latest closed** one: closed by the same definition as task 11 (`status =
  'closed'` or `closes_at <= now()`), newest by `wave`, then `closes_at`. If none is closed, fall back to the latest open
  one, so the page shows task 11's "open" state with its count. If the school has no survey, a new `no-survey` state.
  Put the choice in a pure function with tests (two closed waves, one closed and one open, none).
- `loadReportStats` returns the chosen survey's `wave` and name; no environment variable is read.
- `src/app/report/page.tsx`: the header, the footer (`footerLeft`) and the subtitle show that survey's wave instead of
  the hard-coded "wave 1". A `no-survey` message ("Your school has no Culture Scan yet").
- `src/app/admin/page.tsx` (Lane C's file, small edit): the CTE metric keeps using `loadReportStats`. Replace the stale
  header comment that says the CTE score comes from "the report engine's service-key path" (it has used the session
  since task 04).

## Know about

- The survey page still reads `NEXT_PUBLIC_CULTURE_SCAN_*` until task 15. Once both 12 and 15 are merged, the
  coordinator drops the two variables from CLAUDE.md's Env section and `.env.local`, and the developer from Vercel.
  Leave the CLAUDE.md Env section alone here, apart from noting that the report no longer reads them.

## Not in this task

- Comparing two waves (S4, Wave 4).

## Done when

- Against live (after task 11 is applied): the demo lead's `/report` shows wave 1 with the reference numbers, with no
  `NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID` in the environment of the dev server (unset it to check).
- `grep -rn CULTURE_SCAN_SURVEY_ID src/lib/report src/app/report src/app/admin` finds nothing.
- `docs/REQUIREMENTS.md`: S12 Built.
