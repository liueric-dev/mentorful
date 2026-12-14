# Task 42: record the time of each visit and debrief

Requirements: H1, H3, H5 (professional learning record). Lane B, session 2. Script `043`. **Needs Wave 5's `041` on
live first.** Task 43 builds on it.

Read first: `docs/research/PD hours app responsibilities.md` ("what the app does").

## Why

Whoever ends up awarding PD credit (a district, a regional agency or Mentorful), they count hours from the same
evidence: who took part, on what date, from when to when. Mentorful records whether a visit and debrief happened, but
not how long they took. This task records the time, so every teacher's activity is ready for credit without the app
assuming who the sponsor is.

## Decided (2026-12-14)

- **Build the pipeline, not the credit.** No sponsor, approval, certificate, partner confirmation or evaluation (New
  York doesn't require a participant evaluation, 8 NYCRR §80-6.10; Pennsylvania and Illinois do; left to a sponsor).
- **The times live in their own table**, next to the record and separate from its text.
- **Local date and clock times**, no time zone: the visit's date, start and end; the debrief's date, start and end.
  Optional: a record without them shows no minutes.
- **Who may write them:** the record's author, while it is a draft, as with the record itself (`017`). Read by the two
  people in the pairing, as the record is.
- **Minutes per person (the rule task 43 shows):** the visitor gets the visit and the debrief; the host gets the
  debrief only (the lesson is their normal teaching). No rounding: a sponsor applies its own.

## What to build

- **`scripts/043_activity_times.sql`**, one transaction, asserting its end state:
  - `public.activity_times` (log id primary key, references `conversation_logs` on delete cascade; `visit_date`,
    `visit_start`, `visit_end`, `debrief_date`, `debrief_start`, `debrief_end`; each pair both set or both null;
    end after start; each at most 4 hours). RLS on (and FORCE, as `conversation_logs`). Policies for `authenticated`:
    read when the caller can read the record (through `conversation_logs`' own policy); insert and update by the
    record's author while it is a draft. Nothing for `anon`.
  - `public.professional_learning_totals(p_cycle)`: `SECURITY DEFINER`, `stable`, `authenticated` only, `42501`
    unless `is_school_admin()` and the cycle is in `my_school_id()`. Returns jsonb `{records, with_times, hours,
    teachers}`: `records` = the cycle's submitted records (always shown); `with_times` = those of them with times
    (null under 5); `hours` = the teacher-hours from those by the rule above, one decimal; `teachers` = distinct
    people credited (anyone with minutes above 0). `hours` and `teachers` are null when `with_times` or `teachers`
    is under 5 (P1; zero counts as under 5).
  - **Demo:** believable times for every submitted demo-school record, chosen deterministically from the record's
    id, in `public` **and** a new `demo_baseline.activity_times`: the visit 40-55 minutes during the school day (between
    08:00 and 15:30), on a weekday inside the cycle's dates; the debrief 25-45 minutes, on a weekday 0-7 days after the
    visit (after the visit's end on the same day), and no later than the cycle's end or the record's submitted date,
    whichever is earlier. **Don't place times from `submitted_at`:** Fall 2025's 32 seed records carry 2026-03-01 (the
    date of the Neon import), months after the cycle ended. List the resulting totals per cycle (records, with
    times, teacher-hours, teachers) in the script's header and assert them, as `041` does.
  - **`reset_demo()`:** redefine as `038`'s exactly (assert it; `041` didn't change it, so live's is `038`'s) plus
    putting the snapshot's times back after the records are restored (the reset deletes and reinserts the school's
    records, so the cascade has already removed every time of the school).
  - **Preflight** (not `041`'s, which expects the state before `041`): the demo school is at its seed state after
    `041`: 3 cycles, 78 pairings, 77 records, all submitted, no pending pairing, 53 profiles, the two seed admins
    (Morgan Reyes, Imani Ellis), the snapshot holding 3 / 78 / 77, and public equal to the snapshot. `strength_tags`
    must equal the snapshot's but need not be null: it passes whether or not task 41's `042` (which tags the sample
    records) is applied. Apply right after `reset_demo()`.
  - `notify pgrst, 'reload schema'`. Safe to re-run.
- **`scripts/043_verify.sql`** (rolled back): the author writes times on a draft and not on a submitted record; the
  partner reads but can't write; another teacher sees nothing; the checks refuse a bad pair; the totals (rule, hidden
  under 5, lead only); a bad night undone by `reset_demo()`. Update `privacy_verify.sql`'s catalogue check (P12) if
  needed. `scripts/local-db.sh`: add `043` to `APPLIED` and `VERIFY`.
- **The log form and the edit form** (`LogFields.tsx`, `actions.ts`): the six fields, optional, under "When was the
  visit and the debrief?", saved with the draft (`createLog`, `updateDraft`); a refusal keeps what was typed.
- **`src/lib/activity-time.ts`:** pure, tested helpers for the minutes rule and checking a pair of times; the
  database's checks match.
- **Docs:** H1, H5 Built; CLAUDE.md's script list gets `043` (**WRITTEN, NOT YET APPLIED**, and that it redefines
  `reset_demo()`).

## Know about

- Rule 9: a new table holding demo rows, so the reset is extended here. A visitor's own times go with their record,
  which the reset already removes. **Times are on for the demo accounts** (the reset covers them): the demo teacher
  can enter them on her own drafts.
- `017`'s column grant on `conversation_logs` is unchanged: the times are not columns there.

## Not in this task

- The teacher's record page, the lead's card and the "Ready for PD credit" note (task 43).

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55432` pass.
- Browser, as the demo teacher against live after `043`: log a visit with times, edit them on the draft, submit; the
  times are kept and can't be edited after. The coordinator calls `reset_demo()` after.
