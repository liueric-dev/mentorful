# Task 15: a per-school survey link

Requirement: S6 (the survey is resolved from a link, not from an environment variable). Lane B, session 3. Script
`026`. **Starts after task 11 is merged** (it adds the demo's wave 2 survey and its id in `src/lib/demo.ts`).

## Why

`/survey` submits to `NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID` and `NEXT_PUBLIC_CULTURE_SCAN_SCHOOL_ID`, so the whole site has
one survey, and the client chooses which school an answer belongs to. After task 11, that survey (the demo's wave 1) is
closed.

## What to build

### Script `026_response_school_from_survey.sql`

- A `BEFORE INSERT` trigger on `survey_responses` that sets `school_id` from `surveys.school_id` for the row's
  `survey_id`, overwriting whatever the client sent (the same pattern as `025`'s scoring trigger; `SECURITY DEFINER`,
  since `anon` can't read `surveys`; nobody may call the function directly). A survey with no school is refused.
- Order it with `025`'s trigger deliberately (Postgres fires triggers alphabetically); both only set columns.
- Asserts the end state. `scripts/026_verify.sql`: as `anon` and as a teacher, an answer sent with a wrong or missing
  `school_id` is stored with the survey's school; an answer to a closed survey is still refused; `025_verify.sql` still
  passes. Rolled back.

### App

- The survey moves to `src/app/survey/[surveyId]/page.tsx`; `/survey/complete` stays. Before the intro, call
  `survey_is_open(surveyId)` (`anon` may) and show "This survey is closed" (or "not found") instead of the questions.
  Submit sends `survey_id` from the link and no `school_id`.
- `src/app/survey/page.tsx` (bare `/survey`): a short page saying to use the link your school sent, with no form.
- `localStorage` keys include the survey id (`mentorful:culture-scan-v2:<surveyId>:progress` and `:completed`), so
  finishing one wave doesn't mark the next as done. Keep the one-time cleanup of the v1 keys; also clear the old
  un-keyed v2 keys once.
- `src/app/page.tsx`: the landing page's Culture Scan card links to `/survey/<DEMO_SURVEY_WAVE2_ID>` (from
  `src/lib/demo.ts`).
- `src/app/dashboard/CultureScanCard.tsx` takes the survey id as a prop and links to it; with none, it says the school
  has no open scan. `src/app/dashboard/page.tsx` (Lane D's file, small edit) reads the school's open survey (newest open
  by `wave`; surveys are readable same-school) and passes its id.
- No code reads `NEXT_PUBLIC_CULTURE_SCAN_*` afterwards (task 12 removes the report's read). `.env.local` and Vercel keep
  them until the coordinator removes them after the wave.

## Know about

- The survey id in the link isn't secret. One-time codes (P4, Wave 3) will go in the link too; keep the route easy to
  extend with a code.
- Who sees the link in a real school: for now, only the dashboard card. A screen to launch a survey and copy its link is
  S4 (Wave 4).

## Not in this task

- One-time codes (P4). The survey page's unused `reverse` read (S10).

## Done when

- `026_verify.sql` passes on a throwaway database; `015`-`025`, `031`, `032` verify still pass.
- Against live after `026` (coordinator): signed out, the landing card opens the wave 2 survey, submitting stores 26
  answers with the demo school (check the count by script with the service key; the nightly reset clears them); wave 1's
  link says closed; bare `/survey` explains; the demo teacher's dashboard card links to wave 2.
- `grep -rn NEXT_PUBLIC_CULTURE_SCAN src` finds nothing.
- `docs/REQUIREMENTS.md`: S6 Built. The CLAUDE.md script list gets `026`, marked **WRITTEN, NOT YET APPLIED**; its
  "Survey-taking flow" section describes the new route. The commit message says `026` must be applied before merging.
