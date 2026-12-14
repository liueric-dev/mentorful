# Task 07: first sign-in claims your roster row

Requirement: A5. Lane E, session 3. Script `032`.

## Why

A login is linked to its profile by hand in SQL (`docs/SETUP.md` step 5). A real school's teachers have to be linked
automatically: on first sign-in, match the login's email to an unclaimed roster row, once, and never guess.

## What to build

### Script `032_claim_profile.sql`

`public.claim_my_profile()`, `SECURITY DEFINER`, fixed `search_path`, executable by `authenticated` only. It returns one
of:

- `linked`: the caller already has a profile (`auth_user_id = auth.uid()`). Changes nothing.
- `claimed`: exactly one profile has `lower(email) = public.my_email()`, `auth_user_id is null` and `is_demo = false`.
  The function sets its `auth_user_id` to `auth.uid()`.
- `none`: no such profile. Changes nothing.
- `ambiguous`: more than one such profile (two schools' rosters, or a duplicate in one). Changes nothing.

A profile already linked to another login is never touched. The email comes from the verified session (`my_email()`),
never from an argument. Asserts its end state; no table or policy changes.

### `scripts/032_verify.sql`

Each outcome above, plus: calling twice gives `claimed` then `linked`; case differences in the email still match; an
`is_demo` row is never claimed; `anon` cannot execute; `015`'s column lock on `auth_user_id` still holds for a direct
update. Rolled back. `015`-`021` verify still pass.

### App

- `src/app/auth/callback/route.ts`: after `exchangeCodeForSession`, call `claim_my_profile()`. On `ambiguous`, redirect
  to `/dashboard?notice=roster-ambiguous` instead of `next`. Otherwise continue as now. If the call itself fails (for
  example `PGRST202` before the schema cache reloads), log it and continue; sign-in must not break.
- `src/app/dashboard/page.tsx`: add the `roster-ambiguous` notice to `NOTICES` (your email is on more than one roster;
  ask your school lead). A small edit in a file Lane D owns.
- Demo sign-in (`src/app/demo/actions.ts`) doesn't need it: the demo accounts are linked already.

## Not in this task

- The invite screen (A4).
- Changing how signup creates rows. There is no `handle_new_user()` trigger on `auth.users`; keep it that way.

## Done when

- `032_verify.sql` passes on a throwaway database; `015`-`021` verify still pass.
- On a throwaway database: a new login whose email matches an unclaimed roster row lands on its dashboard after sign-in
  with no manual SQL. If browser sign-in can't run against a local database, say so and show the callback logic covered
  by a test instead.
- `docs/SETUP.md` step 5: the seed's sample profiles still need the manual link (their emails are fake), and a real
  roster is claimed on first sign-in.
- `docs/REQUIREMENTS.md`: A5 Built. The CLAUDE.md script list gets `032`, marked **WRITTEN, NOT YET APPLIED**. The
  commit message says `032` must be applied before merging.
