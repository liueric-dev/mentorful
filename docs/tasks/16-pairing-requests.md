# Task 16: request and approve pairings

Requirement: C3 (a teacher proposes a pairing: host, visitor, domain, strategic tag; it stays pending until the admin
approves it, then both teachers see it). Lane C, session 4. No database script.

## Why

The database already allows both halves: a teacher may insert a `pending` pairing for themselves with a colleague in
their school (`016`, `019`, `031`), and an admin may approve it (`019`'s "admin updates pairings"). There is no screen
for either.

## Decided (Dec 2026)

- A request goes into the school's **active** cycle (`status = 'active'`; if several, the newest by `starts_at`). With no
  active cycle, the form says so and offers nothing. On the demo, task 19 makes the one cycle (Fall 2025) active.

## What to build

### Teacher side

- `src/app/dashboard/PairingRequestForm.tsx` (client component), with a server action in
  `src/app/dashboard/pairing-actions.ts`:
  - colleague: from `faculty_directory`, same school, not yourself;
  - direction: "They visit my classroom" (you host) or "I visit theirs" (you visit);
  - domain (required, the five `CONCERN_DOMAINS`) and strategic tag (required, prefilled with the active cycle's
    `strategic_priority`, editable; reuse `src/lib/strategic-tag.ts`);
  - inserts `status = 'pending'`, `requested_by` = you, `school_id` and `cycle_id` from the active cycle. Nothing about
    who is in it beyond the chosen colleague comes from the client.
  - Readable errors: no active cycle; the pair already exists this cycle (C4's unique key); a refusal by RLS. Keep the
    typed values on a refusal (submit with `onSubmit`, as `CycleForm` does).
- `src/app/dashboard/page.tsx` (Lane D's file, small edits): render the form, and list your pending and rejected
  requests (pairings you're in with those statuses) as "Waiting for your school lead" / "Not approved". Both people see
  them (pairings are readable by either participant). Approved ones already show as co-mentors.

### Admin side

- New page `src/app/admin/pairings/page.tsx`, admin only as `/admin/cycles` is (signed out →
  `/login?next=/admin/pairings`; not an admin → `/dashboard?notice=admin-only`). Lists the school's pending requests,
  any cycle, with both names and departments (`faculty_directory`), direction, domain, tag, cycle and who asked.
  Approve sets `status = 'approved'`, `approved_by` = your profile, `approved_at = now()`; Reject sets `status =
  'rejected'`. Server actions in `src/app/admin/pairings/actions.ts`, session client.
- `src/app/admin/page.tsx` (this lane's file): a "Pairings" link beside "Cycles", with the pending count.
- Pure helpers (the active-cycle choice, the request's validation) in `src/lib/` with tests.

## Know about

- `/admin`, the map and the teacher dashboard read **approved** pairings only, in the newest cycle by `ends_at`
  (`/admin`) or any cycle (the dashboard). An approval in the active cycle appears there straight away.
- On the demo, the only cycle (Fall 2025) is `complete` until task 19 makes it active, so until then the demo teacher
  sees "no active cycle". `/admin/cycles` only creates cycles, so to test before 19, create a new active cycle there as
  the demo lead (the nightly reset removes it).
- The admin can't create a pairing from scratch on this screen (the spec lists approve only). The database allows it;
  leave it.

## Not in this task

- Pairing suggestions (C6). Editing a pairing after approval. Completion tracking (C5, Wave 3).

## Done when

- Against live, with an active cycle in the demo school (make one on `/admin/cycles` as the demo lead, or after task 19):
  the demo teacher requests a pairing with a colleague; it shows as waiting on the dashboard; the demo lead sees it on
  `/admin/pairings`, approves it, and the teacher's dashboard shows the new co-mentor. A second request is rejected and
  shows as not approved. The nightly reset clears all of it.
- A duplicate request shows a readable message.
- `docs/REQUIREMENTS.md`: C3 Built.
