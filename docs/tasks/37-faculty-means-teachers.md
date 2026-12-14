# Task 37: faculty means teachers

Requirements: C11 (the pairing form's colleague list), D8 (`/admin` counts teachers two ways). Lane C, session 1.
Script `040`.

## Why

Screens disagree about who the faculty are. The faculty map and `/admin`'s "By department" and "Teaching archetypes"
cards count only `faculty_directory` rows with `is_demo = true`; the Participation card (`completion_totals()`, `029`)
counts profiles with `role = 'teacher'`; the pairing form offers everyone in `faculty_directory`, school leads included.
They agree in the demo only because every teacher there is a sample profile. A real roster row (`is_demo = false`)
would be counted in Participation and missing from the map, which is CLAUDE.md's debt "drop the `is_demo` filter".

## Decided (2026-12-14)

- **Faculty = profiles with `role = 'teacher'`.** School leads (`admin`) run the program: they are not on the map, not
  in the faculty cards or Participation, and are never paired. The spec's first principle is "developmental, not
  evaluative", and a principal visiting a teacher's class reads as evaluation.
- **`is_demo` no longer decides who is shown.** It stays a column; nothing on these screens filters on it.
- **Enforced in the database**, as every other pairing rule is: a pairing's host and visitor must both be teachers, for
  a teacher's request and for the admin's insert and update.
- The Culture Scan's headcount (`023`'s floor, every profile in the school) does **not** change: leads may answer the
  survey too.

## What to build

- **`scripts/040_faculty_teachers.sql`:**
  - Preflight: refuse, naming them, if any pairing in any school has a host or visitor whose role is not `teacher`
    (on live, apply right after `reset_demo()`, which removes a visitor's requests). Changes no rows.
  - `faculty_directory` gains `role` as its last column (`create or replace view`, same options, owner, filter and
    grants as `031`).
  - Enumerate and drop the three pairing write policies (`"teacher requests own pairing"`, `"admin writes
    pairings"`, `"admin updates pairings"`), echoing each, and recreate them as `031` has them with the people count
    changed to `... where p.id in (host_id, visitor_id) and p.role = 'teacher') = 2`.
  - Assert the end state (the view's column list, exactly those three write policies, each counting teachers), then
    `notify pgrst, 'reload schema'`. Safe to re-run.
- **`scripts/040_verify.sql`** (rolled back): as a teacher, a request with another teacher works and one with a lead is
  refused; as the lead, inserting or approving a pairing that has a lead in it is refused and a teachers-only one
  works; `anon` still gets nothing from the view. Update `031_verify.sql` if it checks the view's exact columns.
- **App:**
  - `src/app/admin/map/page.tsx` and `src/app/admin/page.tsx`: `faculty_directory` reads filter `role = 'teacher'`
    instead of `is_demo = true`; remove the "DROP THIS FILTER" comment.
  - `src/app/dashboard/PairingRequests.tsx`: the colleague list offers teachers only (never yourself, as now).
  - `src/app/dashboard/pairing-actions.ts`: the early colleague check also requires `role = 'teacher'` ("You can
    only pair with a teacher."). The policy stays the real check.
- **Docs in the same commit:** C11 and D8 Built; CLAUDE.md's script list gets `040` (**WRITTEN, NOT YET APPLIED**,
  "do not re-run `031` after `040`"); strike the "drop the `is_demo = true` filter" debt in CLAUDE.md.

## Know about

- The demo school has 51 teachers (the 50 sample teachers and Priya Shah) and 2 leads (Morgan Reyes, Imani Ellis).
  The map and cards should still show 51, matching Participation.
- A roster row a visitor adds on `/admin/people` (`is_demo = false`) now appears on the map and in the cards until the
  nightly reset. That is the point of the task, and the reset already removes it.
- A pairing whose person is later made a lead (`set_member_role`) stays readable, but the lead can no longer update it.
  Note it as a row in REQUIREMENTS, don't build around it.
- Rule 9: no column is added to the four snapshot tables (the view is not one) and visitors can't write anything new.

## Not in this task

- Who answers the Culture Scan, or its headcount. The demo's history (task 38).

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55431` pass (with `040` and its verify run on the throwaway
  database).
- Browser, against live after `040` is applied: as the demo lead, the map and the two cards show 51 and agree with
  Participation; a teacher added on `/admin/people` appears on the map. As the demo teacher, the pairing form lists no
  lead. The coordinator calls `reset_demo()` after.
