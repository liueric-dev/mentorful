# Task 14: the admin adds teachers and sets roles

Requirements: A4 (invite teachers and assign roles), A10 (who may be admin is decided deliberately), A9 (a roster claim
needs a confirmed email). Lane E, session 3. Script `033`.

## Why

A teacher gets into a school by having a roster row in `profiles`: a login alone shows "No teacher profile is linked".
Today roster rows are added by hand in SQL, and a role can only be changed in SQL (`015` locks it).

## Decided (Dec 2026)

- **No email.** The app sends nothing. The admin adds the teacher, and the screen shows the sign-in address to pass on.
  The teacher signs in at `/login` with that email, and A5's `claim_my_profile()` links the login to the row. No service
  key, no new secret, and on the demo a visitor cannot use this to send mail.
- **An invite is a roster row in `profiles`** (`auth_user_id` null, `is_demo` false). It counts in P2's headcount from
  the moment it is added. The `invites` table stays unused.
- **A10:** the role on a roster row is chosen by an admin on this screen (or in SQL), deliberately, and claiming the row
  gives that role.

## What to build

### Script `033_roster_functions.sql`

Three `SECURITY DEFINER` functions, fixed `search_path`, `authenticated` only (`anon` and `PUBLIC` revoked), each raising
`42501` unless `is_school_admin()`:

- `public.add_to_roster(p_email text, p_first text, p_last text, p_department text, p_role text) returns uuid`. Inserts
  a profile in `my_school_id()`: new id (`profiles.id` has no default), `lower(trim(email))`, `auth_user_id` null,
  `is_demo` false, role `teacher` or `admin` only. Refuses (`23505`-style, readable message) an email already on any
  profile of this school, and an empty email or name.
- `public.set_member_role(p_profile uuid, p_role text) returns void`. Same school only; never the caller's own profile
  (so an admin can't remove the last admin by accident); `teacher` or `admin` only.
- `public.school_roster() returns table (id, first_name, last_name, email, department, role, is_demo, signed_in boolean)`
  for the caller's school; `signed_in` is `auth_user_id is not null`. `profiles` stays own-row only (`031`); this is how
  the admin sees emails.
- **A9:** redefine `public.claim_my_profile()` (`032`) so that it returns `none` unless the caller's `auth.users` row
  has `email_confirmed_at` set. Everything else unchanged.
- Asserts the end state; ends with `notify pgrst, 'reload schema';`.

### `scripts/033_verify.sql`

As the demo admin and a teacher, rolled back: add a teacher → a row with the right school, role and `is_demo = false`;
the same email again → refused; a teacher calling any of the three → `42501`; `anon` can't execute them;
`set_member_role` on yourself → refused, on another school's profile → refused; `school_roster()` lists the new row as
not signed in; then a login with that email claims it (`claimed`), and an unconfirmed login doesn't (`none`).
`015`'s column lock on `role` still holds for a direct update. `032_verify.sql` still passes.

`scripts/local-db.sh`: the stand-in `auth.users` gains `email_confirmed_at timestamptz`, set for the four logins it
creates. If `032_verify.sql` inserts logins, set the column there too.

### App

- New page `src/app/admin/people/page.tsx` (admin only, as `/admin/cycles` is; signed out → `/login?next=/admin/people`,
  not an admin → `/dashboard?notice=admin-only`):
  - the roster from `school_roster()`: name, department, email, role, "signed in" or "not yet";
  - an "Add a teacher" form (email, first name, last name, department, role, default teacher), with a server action
    calling `add_to_roster`, readable errors, and the typed values kept on a refusal (submit with `onSubmit`, as
    `CycleForm` does);
  - a role control per row (not on your own row) calling `set_member_role`;
  - after adding someone: "Tell them to sign in at `<site>/login` with `<email>`", with a copy button. No email is sent;
    say so on the page.
- `src/app/admin/page.tsx` (Lane C's file, small edit): a "People" link beside "Cycles".
- Session client throughout. Pure helpers (validation, the message) in `src/lib/` with tests.

## Know about

- **Rule 9:** on the demo, a visitor as the school lead can now add roster rows and change roles, and the nightly reset
  doesn't undo either. Task 19 extends `reset_demo()`. Don't change `021` here.
- New roster rows are `is_demo = false`, and `/admin` and `/admin/map` show only `is_demo = true` faculty, so they don't
  appear on the map. That filter is a known debt (CLAUDE.md, "Drop the `is_demo = true` filter"); not here.
- A roster row with no login has no `auth_user_id`, so it can't be in a pairing's policies as "me" until claimed. That's
  fine.

## Not in this task

- Sending any email. Removing someone from the roster. Editing a roster row's name or department.
- The `invites` table (unused; leave it and its policies alone).

## Done when

- `033_verify.sql` passes on a throwaway database; `015`-`022`, `025`, `031`, `032` verify and `privacy_verify.sql` still
  pass.
- Against live after `033` is applied (coordinator), as the demo lead: add a teacher with a throwaway address, see the
  sign-in message, change a seed teacher's role and back; as the demo teacher, `/admin/people` sends you to `/dashboard`
  with the notice. The coordinator removes the test row afterwards, or the nightly reset does once task 19 is in.
- `docs/REQUIREMENTS.md`: A4, A9 and A10 Built. The CLAUDE.md script list gets `033`, marked **WRITTEN, NOT YET
  APPLIED**. The commit message says `033` must be applied before merging.
