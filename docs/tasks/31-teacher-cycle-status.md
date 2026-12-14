# Task 31: a teacher sees their own cycle status

Requirement: T1 (cycle status: hosted, visited, debrief complete). Lane D, session 4. No script. **Starts first in its
session.**

## Why

Each cycle a teacher hosts once, visits once and writes one debrief (C5). The lead sees school totals (task 23); the
teacher can't see where they stand.

## Decided (2026-12-14)

- **The rules are C5's**, for the teacher alone: hosted = an approved pairing of the cycle where they are the host has
  a submitted record; visited = one where they are the visitor has a submitted record; debrief = they wrote
  (`logged_by`) a submitted record in the cycle. Drafts don't count.
- **Which cycle:** the school's current one, from a new pure helper `pickCurrentCycle(cycles)` in
  `src/lib/cycles.ts`: the `active` cycle with the latest `ends_at`, else the latest by `ends_at`, else none. Task 30
  uses the same helper for `/admin`.
- **Read on the session client**, from what the teacher can already read: their school's cycles (`"same school"` policy),
  their own pairings and the records of their pairings (pair-private, `011`). No new function, nothing new stored, and
  nobody else's status is shown (T3).
- Shown on `/dashboard` as a small card near the top: the cycle's name and dates, then three ticks (Hosted, Visited,
  Debrief written), each done or not yet, and "All three done" when complete. A teacher with no pairing in the cycle
  sees "No pairing in this cycle yet" instead of three empty ticks.

## What to build

- `src/lib/cycles.ts`: `pickCurrentCycle`, tested (active beats later non-active; ties; none).
- A pure, tested helper for the three ticks from the teacher's id, the cycle's pairings and its records (with the
  draft and other-cycle cases).
- `src/app/dashboard/page.tsx`: read the school's cycles, compute, render the card (its own component file). The
  page's "this cycle" label on the pairings list uses the same cycle.
- CSS as its own block in `globals.css` (Edit tool).

## Know about

- The demo teacher (Priya Shah) hosts Jack Martin (`…0101`) and visits Grace Clark (`…0102`) in Fall 2025, with one
  submitted record (`…0201`). Work out her three ticks from the seed and write them in the commit message; the browser
  check must show them. Logging and submitting a record as her (then `reset_demo()`) should flip a tick.
- The pairings list currently shows approved pairings of every cycle under "this cycle"; filter it to the current
  cycle only if that is a one-line change, otherwise leave it and note it in REQUIREMENTS.

## Not in this task

- The lead's per-teacher view (D4, deferred), reminders, the Culture Scan card (task 33).

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- <port>` pass.
- Browser, as the demo teacher against live: the card shows Fall 2025 and the worked-out ticks; after submitting a
  record as the visitor of a pairing, Visited and Debrief written are done. The coordinator calls `reset_demo()` after.
- `docs/REQUIREMENTS.md`: T1 Built.
