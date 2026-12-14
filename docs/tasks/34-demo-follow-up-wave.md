# Task 34: the demo gets a closed follow-up wave

Requirement: S4 (part 1: two closed surveys to compare in the demo). Lane B, session 3. No script (demo data through
the existing setup scripts). **Starts first in its session.**

## Why

Comparing a baseline with a follow-up (task 36) needs two released surveys. The demo has one closed wave (wave 1, 50
synthetic respondents) and one open wave for visitors.

## Decided (2026-12-14)

- **Three demo surveys:** wave 1 closed (the seed's, unchanged), **wave 2 closed, new**, holding a synthetic follow-up,
  and the visitors' open survey, which keeps its id (`d3300000-0000-4000-8000-000000000301`) and moves from wave 2 to
  **wave 3**. Keeping the id keeps everything that names it working (the landing card, `demo_survey_code()`, the
  dashboard card, the nightly reset).
- The follow-up is on a new fixed id, `d3300000-0000-4000-8000-000000000302`, closed with a fixed past `closes_at`
  after wave 1's (choose one, say when, and keep it stable so re-runs converge).
- **The synthetic follow-up:** the same latent path model as wave 1, with the story "one mentoring cycle later":
  structural up clearly (about +0.5), relational up a little, cognitive about flat, efficacy up a little. 46
  respondents (above the floor of 32 for 53 profiles). Pick the seed the way wave 1's was picked (a scan for a draw
  near the model's population values, so the structural-efficacy partial stays near zero) and record the seed, the
  scan and the reference numbers in CLAUDE.md under "Synthetic demo data".
- Synthetic rows stay `synthetic = true`; the nightly reset doesn't touch them or the surveys (it deletes only real
  answers, invitations and used codes).

## What to build

- `scripts/seed-synthetic-culture-scan.ts`: a way to generate the follow-up (for example `--wave=2`, choosing the survey
  id, the model shift, the seed and n); wave 1's output must stay byte-identical (its reference numbers in CLAUDE.md
  must not move).
- `scripts/setup-demo-accounts.ts` (`npm run demo:setup`): writes the three surveys as above (moves `…0301` to wave 3,
  upserts `…0302`); `--remove` undoes it. `src/lib/demo.ts`: name the constants for what they are now (for example
  `DEMO_SURVEY_OPEN_ID` for `…0301`, `DEMO_SURVEY_FOLLOW_UP_ID` for `…0302`), updating every reader.
- `scripts/local-db.sh`'s `demo_surveys()`: the same three surveys, and the follow-up's synthetic answers (so the
  throwaway database matches live).
- Any verify script or test that assumes the open survey is wave 2: update it. Copy that says "wave 2" for the open
  survey: make it wave-neutral or wave 3.

## Know about

- **The coordinator runs it on live**: `npm run demo:setup`, then the seeder for the follow-up, then checks
  `/report` and the counts. Say in the commit message exactly which commands, in which order.
- `/report` picks the latest closed survey (`chooseReportSurvey`), so after this the demo lead's deck shows wave 2's
  numbers. Check the deck's text still reads true with them (it is computed from the data; look anyway).
- `022_verify` and `023_verify` pin wave 1's numbers by id; they should not change.
- `privacy_verify.sql` P9 (synthetic rows only in the demo school) must still pass.

## Not in this task

- Launching or closing surveys from the app (task 35), the comparison (task 36).

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- <port>` pass (the throwaway database has the three surveys).
- On live (coordinator): three demo surveys as above; wave 2 holds 46 × 26 synthetic answers; `/report` as the demo
  lead shows wave 2, released; the landing card still opens the open survey with a code.
- `docs/REQUIREMENTS.md`: S4 Partly (demo data for a comparison). CLAUDE.md: the demo surveys and the follow-up's
  reference numbers.
