# Task 38: two earlier cycles of sample data for the demo

Requirement: M1 (the spec asks for 3 cycles of demo data; the demo has 1). Lane B, session 3. Script `041`.
**Apply on live after `040` (task 37).**

## Why

The demo school has one cycle, Fall 2025, so the cycle picker on `/admin` (task 30) has one option and nothing changes
from one cycle to another. Two earlier, finished cycles let a visitor see the picker work and the numbers move.

## Decided (2026-12-14)

- **Static sample data, no new feature.** Two earlier cycles, both `complete`, each with approved pairings and one
  submitted record per pairing. The app gives no way to change a finished cycle (requests go into the active cycle,
  a lead approves only pending ones, nothing edits a cycle), so visitors can't change them.
- **Fall 2025 stays the current cycle** (active, latest end date), so the map, `/admin`'s default and the teacher's
  status card are unchanged.
- **Added to the nightly reset's snapshot directly**, in the same script, so the reset keeps them. No change to
  `reset_demo()` itself: it already rebuilds cycles, pairings and logs from `demo_baseline`.

## What to build

- **`scripts/041_demo_history.sql`**, demo school only, one transaction:
  - Preflight: the demo school is in its seed state, as `035`'s preflight defines it (1 / 34 / 33, no drafts, no
    pending, 53 profiles, rows equal to the snapshot), **or** this script's rows are already present in both
    `public` and `demo_baseline` (then do nothing). Anything else: refuse, saying to call `reset_demo()` first.
  - Two cycles: **Fall 2024** (2024-09-03 to 2024-12-20, academic year 2024-25) and **Spring 2025** (2025-01-21 to
    2025-05-30, 2024-25), `complete`, each with its own `strategic_priority`, neither "AI Adoption".
  - Approved pairings among the school's **teachers only** (task 37: never a lead), mostly across departments, C4's
    key respected, `approved_by` a demo lead, `approved_at` inside the cycle. Participation should grow towards Fall
    2025's 34: roughly 18 pairs in Fall 2024 and 26 in Spring 2025. Every count `/admin` shows must stay at 5 or more
    so nothing reads "fewer than 5" (P1, P14).
  - One submitted record per pairing, written by the visitor (as the seed does), matching its pairing (`017`'s
    foreign key), with domain, strategic tag (a share of them equal to the cycle's priority, a different share per
    cycle), `vision`, the text fields the log form uses and `submitted_at` inside the cycle. Domain mix differs per
    cycle.
  - **Priya Shah** (the demo teacher) has one pairing in each earlier cycle, once as host and once as visitor, and
    those two records are written with care: believable, specific, in the seed's voice. Other records can be short
    and plain but must read as real notes, not placeholders, and not copies of the seed's text.
  - Fixed uuids, no `random()`, so the script is deterministic and its rows can be checked by id.
  - The same rows into `demo_baseline.cycles`, `.pairings` and `.logs`.
  - Assert the end state (3 cycles; the new totals; public equal to the snapshot).
- **`scripts/041_verify.sql`** (rolled back): a bad night (delete an earlier cycle, edit one of its records, add a
  pairing to the current cycle), then `reset_demo()`, and everything is back, the history included.
- **`021_verify.sql` and `035_verify.sql`** hard-code the seed state (1 / 34 / 33): update them to the new totals.
- **`scripts/local-db.sh`:** add `041` to `APPLIED` (after `038`) and `VERIFY` in this task, since the updated verify
  scripts depend on it.
- **Docs in the same commit:** M1 Built; CLAUDE.md's script list gets `041` (**WRITTEN, NOT YET APPLIED**), noting
  that re-running `035` after `041` fails its preflight and changes nothing.

## Know about

- Fall 2025 (`16ddcc27-…`) runs 2025-09-01 to 2025-12-20 and is set `active` by `demo:setup`; `036` requires a cycle
  to end after it starts.
- `028`, `029` and `037`'s numbers for Fall 2025 must not move. Check their verify scripts still pass.
- After this, the snapshot can no longer be retaken by re-running `035`, `027`, `038`. That is accepted: from Wave 5,
  new features that change data are off for the demo accounts (README rule 9), so a retake should not be needed.
- `npm run demo:setup` must still run cleanly and change nothing (dry run, then a real run on the throwaway database).

## Not in this task

- A side-by-side comparison of two cycles on `/admin` (the picker shows one at a time). History for the map, which
  shows the latest cycle.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55433` pass.
- Browser, against live after `041` is applied: as the demo lead, `/admin`'s picker lists three cycles and the
  numbers change between them; as the demo teacher, the journal shows Priya's two earlier records. Then
  `reset_demo()`, and the state is 3 cycles with the new totals.
- The commit message lists the new totals (cycles, pairings, logs) and each cycle's participation and alignment.
