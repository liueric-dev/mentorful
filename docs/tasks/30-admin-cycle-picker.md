# Task 30: a cycle picker on `/admin`

Requirement: C2 (the admin dashboard has a cycle filter, and its numbers change with it). Lane C, session 1. No
script. **Starts after task 29** (same page) **and once task 31 is merged** (it uses 31's `pickCurrentCycle`).

## Why

`/admin` reads one cycle: the school's latest by `ends_at`. A lead can create cycles (task 08), but can't look at an
earlier one, and a newly created future cycle silently becomes the one the dashboard reports on.

## Decided (2026-12-14)

- The cycle is in the address: `/admin?cycle=<id>`. No `cycle` (or one that isn't a cycle of the lead's school) means
  the school's current cycle, chosen by `pickCurrentCycle` (task 31): the `active` cycle with the latest `ends_at`,
  else the latest by `ends_at`. That changes today's default only when a later cycle isn't active.
- The picker lists the school's cycles, newest first, each with its name, status and dates. Choosing one reloads the
  page with `?cycle=`. It works without JavaScript (a `<form method="get">` with a select and a button is enough).
- **Every cycle-scoped number follows the pick:** the header (name, status, priority), active pairs, conversations
  (`conversation_log_count`), visits and participation (`completion_totals`), alignment (`strategic_alignment`) and the
  domain chart. Numbers that aren't about a cycle (people on the roster, requests waiting) don't change; label them so
  that's clear if it isn't already.
- Links from `/admin` to `/admin/cycles` and `/admin/survey` keep working; they don't carry the cycle.

## What to build

- `src/app/admin/page.tsx`: read `searchParams.cycle` (Next 16: `searchParams` is a promise), choose the cycle as above,
  add the picker to the header.
- The choice is a pure, tested helper (a uuid that matches a cycle of the school → that cycle; anything else → the
  default). Never pass an unchecked id to a query.
- CSS as its own block in `globals.css` (Edit tool).

## Know about

- The functions already take a cycle and check it belongs to the caller's school (`028`, `029`/`037`); a foreign id
  gets `42501` there anyway, but the page should never send one.
- The demo has one cycle (Fall 2025, `active`) unless a visitor adds one; check the picker with a second cycle added
  through `/admin/cycles` (the nightly reset removes it; the coordinator calls `reset_demo()` after the check).
- `/admin/map` is out of scope: it keeps its own cycle choice.

## Not in this task

- A cycle filter on `/admin/map`, comparing two cycles side by side.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- <port>` pass.
- Browser, as the demo lead against live: with a second cycle added, the picker shows both; choosing the new one shows
  its (empty) numbers and choosing Fall 2025 shows the verified ones; a made-up `?cycle=` shows the default.
- `docs/REQUIREMENTS.md`: C2 Built.
