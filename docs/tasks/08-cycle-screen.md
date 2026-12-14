# Task 08: the school lead creates a cycle

Requirement: C1. Lane C, session 4. No database script: `cycles` already has the columns and the admin insert policy
("admin writes cycles": admin of the row's school).

## What to build

- **A page at `/admin/cycles`**, admin only. Signed out → `/login?next=/admin/cycles`; not an admin → `/dashboard` with
  the admin-only notice (as `/admin/map` does).
- **Lists the school's cycles:** name, start and end dates, strategic priority, status. Newest first.
- **A form to create one:**
  - **Name** (required).
  - **Start date** (required).
  - **Length:** "Quarter (9 weeks)", the default, or "Semester (18 weeks)". This fills in the end date, which stays
    editable.
  - **End date** (required, after the start date).
  - **Strategic priority** (text).
  - **Status:** upcoming, active or complete. Default upcoming. Use the schema's words; the spec's "closed" is
    `complete`.
- Insert with a server action on the **session client**, so the policy is the check. `school_id` comes from the caller's
  profile, never from the form. Show the policy's refusal as a readable message.
- **A link to the page from `/admin`.** That file is this lane's.

## Know about

- `/admin` shows the cycle with the latest `ends_at`. A new cycle that ends later becomes the one `/admin` shows, and it
  has no pairings yet. That's expected until the cycle filter (C2). Mention it in the commit message.
- On the demo, a visitor's new cycle is removed by the nightly reset (`021` deletes the demo school's cycles and rebuilds
  them).
- Wording stays developmental (P10).

## Not in this task

- Editing, deleting or changing the status of an existing cycle.
- `academic_year` (leave it null).
- The cycle filter on `/admin` (C2).

## Done when

- As the demo lead, in a browser: create a cycle; it appears in the list; a bad date range is refused with a message.
- As the demo teacher, `/admin/cycles` sends you to `/dashboard` with the notice.
- Tests cover the length preset's end-date arithmetic and the form validation.
- `docs/REQUIREMENTS.md`: C1 Built.
