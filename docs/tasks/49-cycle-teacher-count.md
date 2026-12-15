# Task 49: each ended cycle keeps the number of teachers it had

Requirements: D13 (new); C5 and P14 (changed). Lane C, session 1. Script `052`.

## Why

Task 50 shows the end-of-cycle figures as shares the lead's choices move, starting with "teachers who took part" as
a percent of the school's teachers. Raw totals mostly follow the school's size, which the lead can't change. That
needs the number of teachers each cycle had. Today `completion_totals().teachers` is the school's teacher count
*now*. That is why task 47 showed past cycles as counts, never percentages. As the roster grows, every past cycle's
share would drift down.

The Culture Scan solved the same problem with `surveys.headcount`, frozen at close (`049`, S14). A cycle has no close
action: it ends when its end date passes (C13), so nothing runs at that moment. A daily job freezes the count instead.

## Decided (2026-12-15, by the developer)

- **The end-of-cycle numbers are shares** (task 50). "Teachers who took part" divides by the cycle's own teacher
  count.
- **The count is frozen once, the day after the cycle ends,** by a daily job. Until then the function uses today's
  count. That is right for a running cycle, and for an ended one it is off by at most a day.
- **The demo's three cycles get today's count, 57.** The demo's story is that the six teachers added by `046` were on
  staff all along and never took part. They are the names on the Plan tab (task 50). The shares then read 49%, 70%
  and 89%, as on the mockups.

## What to build

### `scripts/052_cycle_teacher_counts.sql`

**Redefines `reset_demo()`.** Apply on live right after a `reset_demo()`. One transaction; safe to re-run; ends with
`notify pgrst, 'reload schema'`.

- **`public.cycle_teacher_counts`**:
  - Columns:
    - `cycle_id uuid primary key references public.cycles(id) on delete cascade`;
    - `teachers integer not null check (teachers >= 0)`;
    - `frozen_at timestamptz not null default now()`.
  - Access:
    - RLS on and FORCE, no policies;
    - `anon` and `authenticated` hold nothing;
    - `service_role` holds SELECT, INSERT and DELETE (for the job and `reset_demo()`).
  - Why a table, not a column on `cycles`: `reset_demo()` restores `cycles` by an explicit column list, and the
    snapshot checks compare whole rows (`to_jsonb`). A new column there would be wiped every night and would break
    the next script's preflight.
- **`public.freeze_cycle_teacher_counts()` → integer**:
  - `SECURITY DEFINER`, `set search_path = ''`, `service_role` only (revoked from PUBLIC, `anon` and
    `authenticated`).
  - For every cycle with no row that has ended by C13, it inserts the school's count of `role = 'teacher'` profiles
    (the same count `completion_totals()` uses). A cycle has ended when `ends_at < current_date`, or, with no
    `ends_at`, when `status = 'complete'`.
  - Returns how many it froze. Never updates a row.
- **`completion_totals(p_cycle)`** (`048`'s, redefined):
  - `teachers` is the cycle's frozen count when it has one, else today's count.
  - Every school-wide hiding rule that uses `teachers` uses that same value: `taking_part`'s `"most"`, and hosted,
    visited, debrief and complete's `"most"`.
  - A new key `teachers_frozen` (boolean) says which was used.
  - Department figures are unchanged (today's department counts). No page shows them since task 47.
  - Otherwise the output is unchanged: assert, for every demo cycle and impersonating the demo lead, that it equals
    `048`'s output once `teachers_frozen` is removed. That holds because the frozen count equals today's in the demo.
  - Echo `048`'s body digest before redefining. Assert privileges, `prosecdef`, `stable`, the result type and no
    overloads.
- **Backfill**, in one statement before the job is first called:
  - every ended cycle with no row: today's teacher count of its school;
  - for the demo school that is 57 for Fall 2024, Spring 2025 and Fall 2025 (asserted).
- **Rule 9:**
  - Add `demo_baseline.cycle_teacher_counts` (same columns; `service_role` SELECT only), filled from the demo
    school's rows.
  - Redefine `reset_demo()` as `051`'s exactly, plus one step: after the cycles are restored, insert the snapshot's
    counts. Deleting the cycles has already removed the counts, by the cascade.
  - Preflight: `reset_demo()`'s source hashes to `051`'s (`md5` `2cd0cf8689e3bce561a920b5ad3a9fb5`).
  - Assert the new source's hash, and say it in the header comment, as `051` did for `043`.
  - A visitor can't write the table. A cycle a visitor adds that has already ended may get a row from the job; the
    reset deletes that cycle, and its row goes with it.
- **Preflight:**
  - the seed state after `051`: 3 / 78 / 77, 59 profiles, 57 teachers, public equal to the snapshot, the 3 PD
    requests;
  - or the table and the snapshot rows already in place and equal, in which case nothing is written.

### `scripts/052_verify.sql` (rolled back; calls `reset_demo()` first)

- The demo's three cycles read `teachers` 57 with `teachers_frozen` true. `taking_part` is 28 / 40 / 51.
- Add three teacher roster rows (as `add_to_roster` would):
  - an ended cycle's `teachers` stays 57;
  - a running cycle (insert one dated around `current_date`) reads 60 with `teachers_frozen` false.
- The job:
  - freezes an ended cycle with no row, and leaves running and upcoming cycles alone;
  - a second call returns 0 and changes nothing.
- Hiding uses the frozen count: a cycle frozen at 30 teachers with 27 taking part hides `taking_part` as `"most"`,
  however large the roster has grown since.
- `reset_demo()` deletes a visitor's added cycle (and its row) and puts the three demo rows back.
- `anon` and a signed-in teacher or lead get `42501` on the table and on `freeze_cycle_teacher_counts()`.

Also:
- Add `052` to `scripts/local-db.sh` (`APPLIED`, `VERIFY`).
- `privacy_verify.sql` must pass (P12: `anon` gains nothing).
- Re-run every verify that pins `completion_totals()`'s keys (`029`, `037`, `048`) and allow the new key where one
  pins the exact key set, saying so in the commit.
  (Built: none pins the exact key set. `029_verify`'s added teacher with no department now reads school-wide 57, the
  cycle's frozen count, where the table exists, else 58; `037_verify` and `048_verify` pass unchanged.)
- The hiding case, as built: Fall 2025 frozen at 36 hides hosted, visited, debrief and `taking_part` as `"most"`
  (complete 14 shown), and Spring 2025 frozen at 43 hides `taking_part` (40) as `"most"`, with 60 teachers on the
  roster. Same rule as the 30 / 27 example, on the demo's own records.

### The daily job

- **`src/app/api/cron/freeze-cycle-counts/route.ts`**, modelled on `/api/cron/reset-demo`:
  - refuses without `CRON_SECRET` (`isAuthorizedCron`);
  - calls `freeze_cycle_teacher_counts()` with the service key (`createAdminClient`);
  - logs the count, never anything else.
- **`vercel.json`**: a second cron, `{ "path": "/api/cron/freeze-cycle-counts", "schedule": "0 9 * * *" }`. That is
  after the reset, so a demo night's reset doesn't race it. (Decided 2026-12-15: 09:00, not 08:30. Vercel Hobby runs a
  cron at some point within its hour, so 08:30 could run before the 08:00 reset; a whole hour apart, they never
  overlap.)
- The handler is in `src/lib/cron-freeze.ts` (tested in `cron-freeze.test.ts`: refusals, the count, errors); the
  route only wraps it, since a test can't import a route that uses `@/` and `next/server`.
- A test for the route's refusal, like the reset route's.

### Docs

- REQUIREMENTS: add D13 as Built (below); C5 notes the frozen count; P14 notes that the complement uses it.
- CLAUDE.md:
  - `052` in the script list (**WRITTEN, NOT YET APPLIED**), with "do not re-run `048` or `051` after it";
  - the new cron in the Env/deploy notes (no new variable; it uses `CRON_SECRET`).

## Know about

- **The count is the school's teachers (`role = 'teacher'`), as everywhere since `040`.** Leads are never counted.
- **`professional_learning_totals()` is not changed.** Task 50 divides hours by `taking_part`, not by its `teachers`.
- **A school that adds a cycle with past dates** gets it frozen at the next run, with today's count. That is the best
  the data allows; say so in the function's comment.
- **Applying on live:** right after a `reset_demo()`, then call `freeze_cycle_teacher_counts()` once with the service
  key (it should return 0, since the backfill did the work).

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55431` pass.
- On live after `052`:
  - as the demo lead, `completion_totals` for Fall 2025 returns `teachers` 57 and `teachers_frozen` true;
  - `anon` gets `42501` on the new function;
  - the cron route answers 401 without the secret.
- `docs/REQUIREMENTS.md` and CLAUDE.md updated as above.
