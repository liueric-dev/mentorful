# Task 33: teachers see their school's Culture Scan scores

Requirement: T2 (the school-wide Culture Scan score with its four dimensions; themes deferred). Lane D, session 4.
Script `039`. **Starts after task 31, and once task 32 is merged** (it reuses 32's `CultureScanScores`).

## Why

Teachers answer the Culture Scan and never see what it said. Sharing school-level results with the staff who answered
is the usual practice for school climate surveys, and it is part of the spec.

## Decided (2026-12-14)

- **What a teacher sees:** the four dimension means of their school's latest *released* survey (closed and at or above
  the floor, as `culture_scan_aggregate()` defines released), with *n* and the wave. Nothing while a survey is open or
  below the floor, no standard deviations, no correlations, no deck. The report stays the lead's (P8).
- **Themes are deferred.** "Themes (strengths, growth) from submitted records" would mean listing strength tags or
  domains from pair-private records school-wide. Strength tags are free text, so a list of them could carry a
  colleague's name or a pair's detail out of a private record. That needs the client's view of what a theme is; T2's
  row records it.
- **A new function, not a wider gate.** `culture_scan_aggregate()` stays admin-only.

## What to build

### Script `039_school_culture_scan.sql`

- `public.school_culture_scan()` (no arguments), `SECURITY DEFINER`, `stable`, EXECUTE to `authenticated` only:
  for the caller's school (`my_school_id()`; `42501` when the caller has no profile or school), the survey with the
  highest `wave` among those that are released, returning jsonb `{survey_id, wave, n, synthetic_n, dimensions:
  [{dimension, mean}]}`; jsonb `null` when none is released.
- Released and the means must be computed exactly as `culture_scan_aggregate()` (`023`) computes them: share the
  arithmetic through a private helper (nobody but its owner may execute it) rather than copying it, if that can be done
  without changing `023`'s results; otherwise copy it and have the verify prove they agree.
- Asserts its end state; safe to re-run; `notify pgrst, 'reload schema'`.

`scripts/039_verify.sql` (rolled back): as the demo teacher, the result equals the demo lead's
`culture_scan_aggregate()` means for the same survey (to 1e-12); an open survey with answers isn't returned; a survey
closed below the floor isn't returned; a profile of another school sees its own school's (or null); anon can't execute
it. Add the function to `privacy_verify.sql`'s map if P8's entry lists the report's functions.

### App

- `src/app/dashboard/page.tsx`: call it on the session client and show `CultureScanScores` (task 32) under the Culture
  Scan card, titled with the wave, with the demo-data note when `synthetic_n > 0`. Nothing when it returns null.
- Tests for the mapping from the function's jsonb to the component's props.

## Know about

- On live, after task 34 the demo's latest released survey is the closed follow-up wave; before it, wave 1. Check
  against whichever is there.
- P1: a released survey has at least 5 respondents and meets the floor, so the means are safe to show; the function
  must never return a survey that isn't released.

## Not in this task

- Themes (deferred), comparing waves (task 36, lead only).

## Done when

- `039_verify.sql` passes on a throwaway database; every script in `VERIFY` and `privacy_verify.sql` still pass.
- Against live after `039` (coordinator): the demo teacher's dashboard shows the four means matching `/report`'s for
  the same wave; over the API anon gets `42501`.
- `docs/REQUIREMENTS.md`: T2 Partly (scores built, themes deferred). CLAUDE.md: `039` in the script list, **WRITTEN,
  NOT YET APPLIED**. The commit message says `039` must be applied before merging.
