# Task 06: colleagues read a restricted profile view

Requirement: T5. Lane E, run in session 4. Script `031`.

## Why

The policy "same school reads profiles" (`011`) is row-level, so a teacher can read every column of every colleague's
row: email, years teaching, inspiration, role. RLS cannot hide columns. `011`'s comments sketch the fix: a view with only
the columns colleagues need.

## Decided (Dec 2026)

The view includes **teaching style** and **archetype**, which the co-mentor cards (`src/app/dashboard/page.tsx`) and the
faculty map's side panel (`FacultyMapClient.tsx`) already show. T5 was reworded to match. A field a teacher hasn't
filled in is simply not shown, as today. Letting teachers choose which fields colleagues see is T6 (later); keep this
task simple.

## What to build

### Script `031_faculty_directory.sql`

- `public.faculty_directory` view: `id, school_id, first_name, last_name, department, strength_tags, teaching_style,
  archetype_id, is_demo`.
- **The view filters to the caller's school itself** (`where school_id = public.my_school_id()`). A view runs with its
  owner's rights and bypasses RLS on `profiles`, so without that filter every school would be visible. Comment this in
  the script; the Supabase linter flags such views, and here that's deliberate.
- `grant select` on the view to `authenticated` only; `anon` gets nothing (`018`'s defaults).
- Drop "same school reads profiles". Keep "read own profile": your own row stays fully readable through the table.
- Asserts its end state: exactly one SELECT policy on `profiles` (read own), the view exists and filters on
  `my_school_id()`, `anon` has no privilege on it.

### `scripts/031_verify.sql`

As a teacher: the view shows their school's colleagues and only the listed columns; the table shows only their own row;
another school's profiles show nowhere. As the admin: same. `anon`: nothing. Rolled back. `015`-`021` verify still pass.
Watch for verify scripts that read colleagues through the table; fix them in this task if any do.

### App: point colleague reads at the view

- `src/app/dashboard/page.tsx`: the partner query (`.in("id", partnerIds)`).
- `src/app/admin/map/page.tsx`: the people query.
- `src/app/admin/page.tsx`: the school-wide people query.
- Own-row reads (`.eq("auth_user_id", user.id)`) stay on `profiles`. These are query swaps in files other lanes own;
  keep them that small.

## Not in this task

- Teachers choosing which fields colleagues see (T6, later).
- Dropping the map's `is_demo = true` filter.
- Any column change on `profiles` (that would need the demo snapshot retaken).

## Done when

- `031_verify.sql` passes on a throwaway database; `015`-`021` verify still pass.
- In a browser, against a database with `031` applied: the demo teacher's co-mentor cards and the demo lead's
  `/admin` and `/admin/map` (51 people, 34 pairs) look as before.
- `docs/REQUIREMENTS.md`: T5 Built. The CLAUDE.md script list gets `031`, marked **WRITTEN, NOT YET APPLIED**, and
  "Debts that outlive the merge" drops the column-restricted-view item. The commit message says `031` must be applied
  before merging.
