# Task 32: the Culture Scan scores on `/admin`

Requirement: D2 (the Culture Scan score and its four dimensions on the admin dashboard). Lane A, session 2. No script.
**Starts first in its session.**

## Why

The scores are on `/report` only. The lead's dashboard has the leading indicators (visits, participation, alignment)
and nothing of the lagging one, which is the point of having both axes meet there (CLAUDE.md, "The two-axes rule").

## Decided (2026-12-14)

- **No single composite score.** The instrument defines four dimension means and no total; averaging them would weigh
  dimensions with 5 and 9 questions alike and invent a number nobody validated. "The score" is the four means.
- **Efficacy leads** (S3): efficacy first and larger, then structural, relational, cognitive, each as a mean on the
  1-6 scale with a bar.
- **Which survey:** the one `/report` shows (`chooseReportSurvey`, task 12), through `culture_scan_aggregate()` on the
  session client, exactly as the report does. Open: "Open, *n* responses so far" (as the report says it). Below the
  floor: "Closed below the floor: *n* of *floor* needed". Released: the four means, *n* respondents, the wave, and the
  amber "includes demo data" note when `synthetic_n > 0`. No survey: "No Culture Scan yet". A link to `/report` in
  every state.
- Read through the report's existing loader (`src/lib/report/load.ts`), not a second copy of its logic.

## What to build

- A presentational component `src/components/CultureScanScores.tsx` (four means, efficacy first, bars, optional
  note), with no data fetching, so task 33 can reuse it for teachers.
- A card on `/admin` using it. The page edit is small (an import, a fetch through the loader, one card) because
  `src/app/admin/page.tsx` is Lane C's (rule 7).
- Tests for whatever maps the loader's states to the card's text.
- CSS as its own block in `globals.css` (Edit tool).

## Know about

- Task 29 and 30 (Lane C) change the same page in the same wave. Keep the edit to one place so the merge stays simple.
- The demo report's numbers are in CLAUDE.md ("Reference output"): means 3.10 / 4.61 / 4.52 / 4.54 for wave 1. Task 34
  adds a closed wave 2 with its own numbers; whichever is on live when you check is the one to match.
- Correlations and the network stay on `/report`; this card shows means only.

## Not in this task

- The teacher's card (task 33), comparing waves (task 36).

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- <port>` pass.
- Browser, as the demo lead against live: `/admin` shows the card with the report's means, efficacy first, and the
  demo-data note; the link opens `/report`.
- `docs/REQUIREMENTS.md`: D2 Built.
