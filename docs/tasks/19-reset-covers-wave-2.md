# Task 19: the nightly reset covers Wave 2's writes

Requirements: M4 (the demo school goes back to its seed state every night), kept true after Wave 2; README rule 9. Lane
F, session 1. Script `035`. **Starts after tasks 14 and 18 are merged.**

## Why

Wave 2 lets demo visitors write things `reset_demo()` (`021`) doesn't undo:

- **Task 14:** a visitor as the school lead can add roster rows and change roles. Left alone, a promoted demo teacher
  stays an admin, and every added row raises P2's headcount, so enough of them push the report below its floor for every
  visitor.
- **Task 18:** `conversation_logs` has a new column, `strength_tags`, which `reset_demo()`'s explicit column lists and
  `021_verify`'s "covers every column" check don't know.

Pending and rejected pairings (task 16) and wave 2 survey answers (task 15) are already covered: the reset rebuilds
pairings and deletes non-synthetic answers.

## Decision needed before this task starts: an active cycle on the demo

Task 16 sends a teacher's pairing request into the school's **active** cycle. The demo's only cycle, Fall 2025, is
`complete`, so the demo teacher can't try it. Choose one before building:

1. **(Recommended)** The demo's one cycle becomes `active` in the baseline. A request lands in the cycle `/admin`, the map
   and the dashboard already show, so a visitor sees approve → the new pair appears.
2. Add a second, empty, active "Spring 2026" cycle. `/admin` picks the newest cycle by `ends_at`, so it would open on 0
   pairs until the cycle filter (C2, Wave 4).
3. Leave the demo as it is; a visitor as the lead creates a cycle first.

Whichever is chosen also goes in `scripts/setup-demo-accounts.ts` and `local-db.sh`'s DEMO step, so a rebuilt demo
matches.

## What to build

### Script `035_demo_reset_wave2.sql`

- **Preflight**, as `021`'s: the school must be in its seed state, now also with no profiles beyond the seed's 53 in the
  demo school and no `strength_tags` on its logs. Refuse otherwise.
- **Snapshot:** add `strength_tags` to `demo_baseline.conversation_logs`; add `demo_baseline.roster` (id, role,
  first_name, last_name, department, email for every profile in the demo school); apply the cycle decision to
  `demo_baseline.cycles`.
- **Redefine `public.reset_demo()`**: everything `021` does, plus restoring `strength_tags`, then deleting demo-school
  profiles not in `demo_baseline.roster` (after logs and pairings, before rebuilding them), and putting every roster
  row's role, names, department and email back. The developer's logins (`auth_user_id`) are never changed or removed,
  and no auth user is deleted. Returns its counts as before, plus `profiles_deleted`.
- Still `service_role` only. Asserts the end state.

### `scripts/035_verify.sql`

A bad night, rolled back: as the demo lead, add two roster rows (`add_to_roster`), promote the demo teacher, approve a
pending request; as the demo teacher, log a tagged draft and request a pairing. Then `reset_demo()`: 53 profiles, the
demo teacher is a teacher again, the logs and pairings match the baseline including `strength_tags`, and the cycle is as
decided. `021_verify.sql` (with the column list it checks updated, if it needs it) passes after this script.

## Know about

- **Re-running `021` after this script would undo it.** Note it in `021`'s header and in CLAUDE.md, as `019`/`031`
  have their "do not re-run" notes.
- The README's Wave 5 row ("retake the demo snapshot") is partly done here; update it.
- Apply on live the same day as `033` and `034`.

## Done when

- `035_verify.sql` and `021_verify.sql` pass on a throwaway database with `033` and `034` applied; every other verify
  and `npm run test:db` pass.
- Against live after `035` (coordinator): make a visitor's mess as above, call `/api/cron/reset-demo` with the secret,
  and the counts are back to the seed's (1 cycle, 34 pairings, 33 logs, 53 profiles, 0 real answers).
- `docs/REQUIREMENTS.md`: M4's Status notes the wider reset. The CLAUDE.md script list gets `035`, marked **WRITTEN, NOT
  YET APPLIED**. The commit message says `035` must be applied before merging.
