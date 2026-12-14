# Task 23: completion totals on `/admin`

Requirements: C5 (hosted, visited, debrief, worked out from submitted records), D1 (participation percents, by
department). Lane C, session 4. Script `029`. **Starts after task 22** (same lane, same page).

## Why

The spec asks each teacher, each cycle, to host once, visit once and write one debrief, and the lead to see how the
school is doing. Nothing computes it; `/admin`'s "Visits" metric is the number of pairs ("one per pair"), not visits.

## Decided (Dec 2026)

- **The rule (C5):** hosted = the approved pairing you host in the cycle has a submitted record; visited = the approved
  pairing you visit has one; debrief = you wrote a submitted record (`logged_by`); fully complete = all three. Drafts
  don't count. Nothing new is stored.
- **Totals only for the lead.** School-wide and by department; no per-teacher view. Per-teacher completion (D4) and an
  "anonymous reminder" (the app reminds everyone not finished, without showing the lead who) are questions for the
  client.
- **Teachers** = the school's profiles with `role = 'teacher'`, signed in or not. A department is `profiles.department`
  (null → "Unassigned").
- **P1:** any count under 5, zero included, is null. A department's headcount is shown (roster information).

## What to build

### Script `029_completion_totals.sql`

- `public.completion_totals(p_cycle uuid)` returns jsonb:
  `{teachers, hosted, visited, debrief, complete, visits, departments: [{department, teachers, hosted, visited,
  debrief, complete}]}`. `visits` = approved pairings in the cycle with a submitted record. `SECURITY DEFINER`,
  `stable`, EXECUTE to `authenticated` only; `42501` unless `is_school_admin()` and the cycle is in `my_school_id()`.
  Every count except `teachers` and `visits` is null under 5 (`visits` is a pairing count, which the map already shows).
- Asserts its end state; safe to re-run; `notify pgrst, 'reload schema'`.

`scripts/029_verify.sql` (rolled back): the demo cycle's numbers equal a hand count from the seed (the visitor writes
every record, so visited and debrief match; work out and write in the real figures); a draft changes nothing; a
department with fewer than 5 completions shows null; a teacher and another school's admin get `42501`; anon can't
execute it.

### App (`src/app/admin/page.tsx`)

- The "Visits" metric shows `visits` (note: "pairs with a submitted record").
- A "Participation" card: hosted, visited, debrief and fully complete as percents of `teachers`; a by-department table
  with the same four; a hidden cell reads "fewer than 5". A one-line footnote says counts under 5 are hidden to protect
  privacy.
- Percents from a pure, tested helper (null in, "fewer than 5" out).

## Know about

- **Complement disclosure** (P14): in a department of 6 where 5 hosted, the lead can tell the sixth didn't. The under-5
  rule hides small counts only; this is a question for the client, not for this task.
- `/admin` counts the `is_demo = true` people for its map (C11); the completion function counts every teacher.

## Not in this task

- The teacher's own ticks (T1), the roster with per-teacher completion (D4), the cycle filter (C2).

## Done when

- `029_verify.sql` passes on a throwaway database; every script in `VERIFY` and `privacy_verify.sql` still pass.
- Against live after `029` (coordinator): the demo lead's `/admin` shows the participation card with the verified
  figures; a teacher can't call the function over the API.
- `docs/REQUIREMENTS.md`: C5 Built (totals), D1 Built. CLAUDE.md: `029` in the script list, **WRITTEN, NOT YET
  APPLIED**. The commit message says `029` must be applied before merging.
