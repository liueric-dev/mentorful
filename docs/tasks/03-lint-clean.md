# Task 03: lint passes

Requirement: O5 (the lint half; the automated privacy tests stay open). Lane F, session 1. No database script.

## Why

`npm run lint` reports 13 errors and 1 warning, all in files that predate this repo's changes. Every lane has to pass
lint before committing, so this goes first.

## What to fix (as of `78d0612`)

- `src/app/admin/map/FacultyMapClient.tsx`: 11 `no-explicit-any` errors. Give them real types; the node and edge shapes
  come from `src/app/admin/map/page.tsx` and reactflow / d3-force types.
- `src/app/dashboard/CultureScanCard.tsx:19` and `src/app/survey/page.tsx:105`: `setState` called synchronously
  inside an effect. Both read `localStorage` on mount. Use a pattern the rule accepts (a lazy state initialiser guarded
  for the server render, or `useSyncExternalStore`) without causing a hydration mismatch.
- `src/app/admin/page.tsx:14`: unused `ConcernDomain` import.

Behaviour must not change. Don't silence a rule with a disable comment unless there is no honest type, and say why in
the comment if so.

## Watch for

Task 05 also edits `src/app/survey/page.tsx` (the submit code, around line 262). Keep this change to the mount effect,
so the two merge cleanly.

## Done when

- `npm run lint` reports 0 errors and 0 warnings.
- In a browser: the faculty map renders and its colour modes and side panel work; the Culture Scan card shows Not
  started / In progress / Completed correctly; the survey resumes saved progress after a reload.
- `docs/REQUIREMENTS.md`: O5's Status says lint passes; the privacy tests are still open.
