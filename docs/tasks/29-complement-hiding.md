# Task 29: completion totals don't give one person away by subtraction

Requirements: P14 (complement disclosure), P1 (small groups hidden). Lane C, session 1. Script `037`. **Starts first in
its session** (task 30 follows on the same page).

## Why

`completion_totals()` (script `029`, task 23) hides a count under 5. Two ways remain to work out who didn't take part:

- **The complement.** In a department of 6 where 5 hosted, the lead knows the sixth didn't. The people *outside* a
  count can be a group of one.
- **Subtraction across departments.** The department counts add up to the school total. If only one department's
  count is hidden, it is the total minus the others.

School data reporting handles both the same way: hide a count when either it or its complement is small (top-coding),
and hide a second cell whenever only one would be hidden (secondary suppression).

## Decided (2026-12-14)

- **Two bands.** A count under 5 (zero included) is shown as "fewer than 5", as now. A count whose complement
  (`teachers - count`) is under 5 is shown as "all but fewer than 5". A count where both hold (a department of under
  10) uses "fewer than 5".
- **Secondary suppression, per measure.** For each of hosted, visited, debrief and complete: if exactly one department
  cell is hidden while the school-wide count is shown, also hide the shown department cell with the smallest count
  (ties: department name, `collate "C"`). It is shown as "hidden".
- **School-wide counts follow the same two bands.** 49 of 51 hosted reads "all but fewer than 5": the lead still learns
  the program reached nearly everyone, which is what the number is for.
- `teachers` (a department's headcount) and `visits` stay shown, as in `029`: roster and pairing counts are not
  private (P1).

## What to build

### Script `037_completion_complement.sql`

- Redefines `public.completion_totals(p_cycle uuid)`: same gate (`42501` unless `is_school_admin()` and the cycle is in
  `my_school_id()`), same counting rules (C5), same `SECURITY DEFINER`, `stable`, EXECUTE to `authenticated` only.
- The shape gains one field per hidden value. Every measure (hosted, visited, debrief, complete), school-wide and in
  each department, is either a number or `null`. Next to it, a `hidden` object names why for each null:
  `"few"` (under 5), `"most"` (complement under 5) or `"secondary"`. For example
  `{"teachers": 6, "hosted": null, ..., "hidden": {"hosted": "most"}}`. A shown measure has no key in `hidden`.
- Asserts its end state (signature, grants, `SECURITY DEFINER`); safe to re-run; `notify pgrst, 'reload schema'`.

`scripts/037_verify.sql` (rolled back; calls `reset_demo()` first): the demo cycle's figures as `029_verify` has them,
with the new bands where they apply (work out from the seed which department cells change and write the real
figures in); a department of 6 where 5 hosted reads `"most"`; a measure with exactly one department hidden gets a
`"secondary"` cell, and the chosen one is the smallest; the school total stays shown; a teacher and another school's
admin get `42501`; anon can't execute it. Re-run `029_verify.sql` too: where its expected figures change because of
the new bands, update them in this task (say which, in the commit message).

### App (`src/app/admin/page.tsx`, `src/lib/admin-metrics.ts`)

- `parseCompletionTotals` reads `hidden`. A hidden cell shows "fewer than 5", "all but fewer than 5" or "hidden".
- The footnote: "Counts under 5, and counts where fewer than 5 people are left out, are hidden to protect privacy."
- Tests for the parser: each band, a missing `hidden` (an older function) treated as "fewer than 5".

## Know about

- Inference across measures is not covered (for example, "complete" can't exceed "hosted"). With counts this coarse,
  that narrows a range; it doesn't single out a person. Note it in P14's row; don't build more.
- `029_verify.sql` stays in `VERIFY` and must keep passing (with its figures updated where the bands change them).
- CLAUDE.md: `029`'s entry gets "**Redefined by `037`**; do not re-run `029` after `037`".

## Not in this task

- Per-teacher completion (D4, deferred), the cycle picker (task 30).

## Done when

- `037_verify.sql` passes on a throwaway database; every script in `VERIFY` and `privacy_verify.sql` still pass.
- Against live after `037` (coordinator): the demo lead's `/admin` shows the participation card with the verified
  figures and bands.
- `docs/REQUIREMENTS.md`: P14 Built. CLAUDE.md: `037` in the script list, **WRITTEN, NOT YET APPLIED**. The commit
  message says `037` must be applied before merging.
