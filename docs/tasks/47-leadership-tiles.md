# Task 47: the leadership page as five tiles, one per moment in a principal's year

Requirements: D9 (new), D10 (new), C13 (new), S14 (new), P18 (new), M8 (new); D1, D2, D3, C2 and H3 (changed). Lane C,
session 2. Scripts `048`, `049`, `050`.

## Why

`/admin` is a stack of cards in build order: a strip of six metrics, a participation table that is mostly "fewer than
5", the professional learning totals, the Culture Scan card, an embedded network graph, and static roster cards
(departments, archetypes, strengths, every pair). Read from a principal's chair (2026-12-14) it answers no question
in particular, and most of it can't be acted on.

A principal opens Mentorful at five moments in the year, each with one question:

1. **Before a cycle:** who should work with whom?
2. **During a cycle:** are we on pace?
3. **At the end of a cycle:** what do I tell staff and the district?
4. **In the Culture Scan window:** will enough teachers answer?
5. **Once a year:** is our culture changing?

Mockups: https://claude.ai/artifact/NsTD5HcHUBz43YMpymsaM3. **The page to build is the board "Leadership page · Alt
2, corrected to the data"** on the canvas page "The picks, corrected". Every state a tile can be in is on the board
"Leadership tiles: each tile in every state it can be in" (page "Data pass: every state"). The corrected board's
credit requests on tile 3 belong to task 48.

## Decided (2026-12-14, by the developer, from the mockups and a data pass)

- **Five tiles that never move**, one per moment, in year order, across the top of `/admin`. Each tile has its
  question, one headline number, a line of text and a small chart. Picking a tile shows its full view below
  (`?tile=1`…`5`, server-rendered links, `aria-current` on the picked one). Alt 2 was picked over grouping the tiles
  (Alt 2c) and over a page that changes with the year; a summary banner was dropped because no data rule drove it.
- **Tags.** "Now" marks the tile for the moment the school is in. "Needs you" marks a tile only when a screen exists
  where the lead can act on it, and says what ("59 links", "2 pairing requests").
- **Which tile opens** (no `?tile`): a Now tile that also Needs you, cycle tiles before tile 4; else the Now cycle
  tile; else tile 4 if Now, else tile 5 if Now; else tile 1.
- **A cycle's phase comes from its dates (C13)**, not its status, which goes stale (leads can't edit it):
  - no cycles: tile 1 is Now;
  - a cycle with `starts_at ≤ today ≤ ends_at` and status not `complete`: tile 2 is Now (that cycle);
  - otherwise a cycle that ended in the last 42 days: tile 3 is Now (that cycle);
  - otherwise tile 1 is Now (planning; it names the next cycle if one starts later).

  A cycle missing a date falls back to its status (`active` → 2, `complete` → 3 within 42 days of its end else 1,
  `upcoming` → 1). Tile 4 is Now while the school has an open survey; tile 5 for 42 days after a wave is released
  (its `closes_at`).
- **The demo's "today" is 2025-12-22 (M8)**, two days after Fall 2025 ended, for the cycle phase only (survey states
  use the real clock). Every demo number is then true as it stands. With task 48's credit requests on live, the demo
  opens on tile 3 (Now, Needs you); before that, on tile 4 (Now, Needs you: 59 links not sent).
- **The pace line counts visits by the week their record was submitted, floored to steps of 5 (D10).** A visit is a
  pairing with a submitted record, dated by its earliest submission. The visit dates are the pair's private times
  (H1), so they are not used. A step of 5 can't be tied to one pair. The headline count stays exact, as `/admin`'s
  visits figure is today: a lead who looks every day can still see it move by one, which was accepted.
- **The demo's Fall 2025 submission dates are spread out (`050`, M8).** 32 of its 33 records say 2026-03-01 (the day
  the seed was migrated), which gives a flat line. Each takes its debrief date plus two days.
- **Teachers never paired are a count on tile 1**, with the names on `/admin/pairings`, where the lead plans.
- **"Teachers taking part"** is a new `taking_part` in `completion_totals()` with `037`'s hiding, not
  `professional_learning_totals().teachers` (which counts only people with times). Past cycles show counts, never a
  percentage: the roster size at the time isn't stored. `professional_learning_totals().teachers` gains P14's
  complement rule (P18), a gap in `043`.
- **A released Culture Scan wave stays released (S14).** The floor uses the headcount of the survey's own school
  frozen at close, not today's, so a growing roster can't hide an old result.
- **The cycle picker goes (C2 changed).** Each tile names its cycle; tile 3 compares the latest ended cycle with the
  two before it. Cycles are listed on `/admin/cycles`.
- **Left out:** the three buttons that were mocked as new (remind all pairs, a one-page summary, suggest pairs to
  teachers); the participation table by department (D1 changed); the domain counts, archetype, department and
  strength cards and the pairs list (the list moves to `/admin/pairings`).

## What to build

Order: the scripts first (tested on a throwaway database), then the page.

### `scripts/048_lead_tile_totals.sql` (functions only)

One transaction. Echo each redefined function's previous body digest; assert privileges, `prosecdef`, `stable`, the
result types and no overloads; safe to re-run; `notify pgrst, 'reload schema'`.

- **`public.visit_pace(p_cycle uuid)` → jsonb**, `SECURITY DEFINER`, `stable`, `set search_path = ''`,
  `authenticated` only; `42501` unless `is_school_admin()` and the cycle is in `my_school_id()` (a missing cycle
  gets the same error). Returns `{pairs, visits, steps: [{week, visits}]}`:
  - `pairs`: the cycle's approved pairings;
  - `visits`: those with a submitted record (as `completion_totals().visits`);
  - `steps`: weeks (Monday, as a date) where the cumulative count of visits, each dated by its pairing's earliest
    `submitted_at`, floored to a multiple of 5, changes value; each entry carries the floored count.
- **`completion_totals(p_cycle)`** (`037`'s, redefined): adds `taking_part`, the distinct hosts and visitors of the
  cycle's approved pairings that have a submitted record. Hidden school-wide by `037`'s rules (`"few"` under 5,
  `"most"` when fewer than 5 of the school's teachers are left out), with its reason in `hidden`. Nothing else
  changes (asserted against `037`'s output for every demo cycle).
- **`professional_learning_totals(p_cycle)`** (`043`'s, redefined): `teachers` is also null when fewer than 5 of the
  school's teachers are left out (`"most"`), and a new `hidden` object names each null's reason (`"few"`, `"most"`).
  `hours` keeps `043`'s rule. Nothing else changes.

### `scripts/049_survey_headcount.sql`

- Adds `surveys.headcount integer` (null allowed; CHECK `headcount is null or headcount >= 0`).
- `launch_survey()` sets it to the school's headcount (every profile of the school, as `023` counts it).
- `close_survey()` sets it again at closing.
- `survey_private.culture_scan_result(...)` uses `headcount` for a survey that is not open and has one, else today's
  count. `culture_scan_aggregate()` and `school_culture_scan()` get the fix through it, with their answers otherwise
  unchanged.
- Backfill:
  - the demo school's waves 1 and 2: 53, the roster when they were released (CLAUDE.md, task 34);
  - every other closed survey: today's headcount;
  - open surveys: left null.
- Preflight: echo and assert the previous digests of the three redefined functions (`038`'s two, `039`'s helper).
- Rule 9: no visitor can change a demo survey's headcount (closing is refused in the demo; a launched wave is deleted
  by the reset), so `reset_demo()` is unchanged.
- Asserts its end state; safe to re-run; reloads the schema cache.

### `scripts/050_demo_submission_dates.sql` (demo data)

Apply on live right after a `reset_demo()`.

- **Change:** in `public.conversation_logs` and `demo_baseline.conversation_logs`, every submitted Fall 2025 record of
  the demo school whose `submitted_at` is on or after 2026-01-01 gets `submitted_at = debrief_date + 2 days at
  16:00 UTC`, the debrief date taken from `activity_times`. The one record submitted in 2025 (Grace's, Oct 21) keeps
  its date.
- **Preflight:** the seed state after `046` (3 / 78 / 77, 59 profiles, public equal to the snapshot), or the new dates
  already in both places (then nothing is written).
- **Asserts:** the weekly cumulative counts (1, 3, 5, 7, 10, 13, 17, 20, 22, 26, 27, 30, 33 for the weeks of Sep 1 to
  Dec 15, 2025, none in the weeks of Oct 27 and Nov 3) and that `visit_pace(Fall 2025)` gives steps 5, 10, 15, 20,
  25, 30.
- `reset_demo()` is unchanged: it restores records from the snapshot.

### Verify scripts and tooling

- Each script has a `_verify.sql` (rolled back; calls `reset_demo()` first).
- `048_verify`:
  - `visit_pace` as the lead, a teacher (`42501`), `anon` (`42501`) and a lead of another school;
  - `taking_part` 28 / 40 / 51 for Fall 2024, Spring 2025 and Fall 2025;
  - a cycle where all but 3 teachers took part hides it as `"most"`;
  - `professional_learning_totals` hides `teachers` the same way.
- `049_verify`:
  - waves 1 and 2 stay released when roster rows are added past the old floor;
  - a launched wave has a headcount;
  - closing a non-demo survey sets it.
- `050_verify`: the weekly counts above.
- Add the three scripts to `scripts/local-db.sh` (`APPLIED` and `VERIFY`). `privacy_verify.sql` passes (P12: `anon`
  gains nothing).
- Re-run every verify that pins Fall 2025's `submitted_at` or the functions' shapes, and update them where `050` or
  `048` changes the expected value, saying so in the commit.

### The page

- **`src/lib/cycle-phase.ts`** (pure, tested):
  - the rules under "Decided", from the school's cycles and today, returning the Now cycle tile and the cycles for
    tiles 2 and 3;
  - `leadToday(schoolId, now)`: `DEMO_TODAY` (`'2025-12-22'`, added to `src/lib/demo.ts`) for `DEMO_SCHOOL_ID`, else
    the UTC date.

  The comparison is task 46's `cycleHasEnded` in `src/lib/cycles.ts`: rebase on it if 46 merged first; otherwise add
  the same function there and let the second merge keep one.
- **`src/lib/lead-tiles.ts`** (pure, tested): each tile's model from the loaded data (headline, line, chart data,
  tags), following the states table on the "every state" board and below; the Needs-you rules; and which tile
  opens.
- **`src/app/admin/page.tsx`**, rebuilt:
  - The header: eyebrow, the school's name; in the demo school, one line saying the demo's date ("Demo date: Dec 22,
    2025, two days after Fall 2025 ended.").
  - The five tiles, then the picked tile's view.
  - Under the views, the Manage links: Cycles, Pairings (*k* waiting), People (*n*), Culture Scan, Full faculty map.
  - Every read on the session client, in parallel as task 30's fix does.
  - Removed if nothing else imports them: `CyclePicker.tsx`, `LearningTotalsCard.tsx` and `AdminScanCard.tsx`.
- **Tile 1, "Who should work with whom?"**
  - Headline: department pairs never paired across all cycles' approved pairings, teachers only (`faculty_directory`,
    `role = 'teacher'`). The line under it: "*x* of *y* pairs crossed departments in *latest cycle*".
  - View:
    - a department graph (departments around a circle, sized by teachers; a line per department pair that has worked
      together, thicker for more pairs; SVG, drawn on the server);
    - chips to pick a department, which highlights its lines and lists the departments it has never worked with
      (`?tile=1&dept=…`);
    - pairs across departments per cycle as bars;
    - the never-paired department pairs as chips;
    - "*n* teachers aren't in any pairing yet", linking to Pairings;
    - "Plan the next cycle" (to `/admin/cycles`).
  - When fewer than 2 departments have a teacher, or more than half the teachers have none, it says mixing shows once
    departments are set.
  - Pairing counts and names are not private (P1's note: the map shows them), so nothing here is hidden.
- **Tile 2, "Are we on pace?"**
  - While a cycle runs:
    - headline "*v* of *p*";
    - "visits · *k* behind an even pace" or "on an even pace", where the even pace = p × days elapsed ÷ the cycle's
      days, rounded; never "ahead" (P10);
    - the view's line from `visit_pace` against the dashed even pace, with a note that the line moves in steps of 5.
  - Once the cycle has ended: "*v* of *p*", "*Fall 2025* ended *Dec 20, 2025*", the whole line.
  - With no pairs approved: "0 pairs", plus requests waiting if any.
  - With no cycle: "No cycle yet".
  - A stretch of three or more weeks with no step is shaded and named ("flat for three weeks from late October").
  - The view also has "Waiting for you" (pending pairing requests, linking to Pairings).
- **Tile 3, "What do I tell staff and the district?"** For the latest ended cycle (the phase rules), with the two
  ended before it:
  - visits (`completion_totals().visits`);
  - teachers taking part (`taking_part`);
  - hours of peer learning (`professional_learning_totals().hours`);
  - records on the cycle's priority (`strategic_alignment()`, a whole percent, naming each cycle's priority);
  - the cycle's strengths (`school_themes()`: the shown ones, then "The other *n*: fewer than 5 each").

  Display rules:
  - Each value is a small bar chart of up to three cycles.
  - A hidden value reads as the functions say ("fewer than 5", "all but fewer than 5").
  - The headline: "*v* visits", "up from *u*" / "down from *u*" / "same as" the cycle before, or "first cycle: nothing
    to compare yet".
  - With no ended cycle: "No cycle has ended" and the running cycle's end date.
  - "Plan the next cycle" in its view.
  - Task 48 adds the credit requests here.
- **Tile 4, "Will enough teachers answer?"**
  - Data:
    - the open survey (`isSurveyClosed`);
    - answers so far, floor and headcount (`culture_scan_aggregate`);
    - links sent (`survey_invitations_sent`, against `school_roster()` members with an email);
    - the close date;
    - last wave's answers.
  - Headline "*n* of *floor*", "answers needed · *m* links not sent"; the view as the corrected board, with
    "Email links to *m* teachers" going to `/admin/survey`.
  - States:
    - closed below the floor: "No report", "wave *w* closed with *n* of *f* needed";
    - nothing open: "No scan open", "last: wave *w*, *n* answered";
    - never: "No Culture Scan yet".
  - Needs you:
    - "*m* links" when links are unsent;
    - "closes in *d* days" when closing within 7 days below the floor;
    - "close it to release" at the floor with no close date (never in the demo school, which can't close).
- **Tile 5, "Is our culture changing?"**
  - The latest released wave against the one before (`chooseReportSurvey`, `chooseComparisonSurvey`, `compareWaves`).
  - Headline: the dimension with the largest |difference| ÷ SE among those up or down ("Structural up"; "+1 more" if
    two), else "No clear change".
  - With one released wave: efficacy's mean (S3) and "nothing to compare yet".
  - With none: "No result yet".
  - View: the four dimensions' two means on the 1-6 scale, each labelled up / down / within noise; "Open the report"
    and "Plan who works with whom" (tile 1).
- **`/admin/pairings`:** below "Waiting for you", the cycle's pairs (moved from `/admin`) and "Not in any pairing
  yet" with the names. Lane C owns this page too.
- **CSS:** its own block in `globals.css` (Edit tool), existing variables, 44px targets; the tiles wrap to two or one
  column on narrow screens.
- **Docs:**
  - REQUIREMENTS: D9, D10, C13, S14, P18 and M8 to Built; D1, D2, D3, C2 and H3 updated (where each figure now lives);
    C5 notes `taking_part`.
  - CLAUDE.md: `048`, `049`, `050` in the script list (**WRITTEN, NOT YET APPLIED**), the page's description, and
    `DEMO_TODAY`.

## Know about

- **The demo, by tile (today 2025-12-22).** Tags appear only where shown.
  - **Tile 1:** "12", "department pairs never paired", "9 of 34 pairs crossed departments in Fall 2025"; 6 teachers
    in no pairing.
  - **Tile 2:** "33 of 34", "visits · Fall 2025 ended Dec 20".
  - **Tile 3 (Now):** "33 visits", "up from 26". Taking part 28 / 40 / 51; hours 34.8 / 49.9 / 64.8; priority 39%
    (Belonging), 50% (Assessment Literacy), 30% (AI Adoption); six strengths and "The other ten: fewer than 5 each".
  - **Tile 4 (Now, Needs you "59 links"):** "0 of 36", "answers needed · 59 links not sent".
  - **Tile 5:** "Structural up", "3.10 → 3.61 · the rest within noise".
- **Tile 4's Needs you is always on in the demo.** The demo school never emails; each press issues fresh links and
  the reset deletes them.
- **Credit requests can name a non-participant by subtraction.** The requests (task 48) plus "teachers taking part"
  plus paired names can do it. Showing `taking_part` with `037`'s hiding keeps the clean cases hidden; the rest was
  accepted with the PD feature.
- **`concern_domain_counts()` loses its only reader.** Leave the function.
- **H4's note leaves `/admin` with `LearningTotalsCard`.** The teacher's record page keeps it.
- **Rule 9:** `048` and `049` add no visitor write that outlives the reset; `050` changes demo data in both places.
- **The page must work before the scripts are on live.** A missing function shows its tile's "not set up on this site
  yet" line, as `/admin` does today. Live order: `048`, `049`, then `050` right after a `reset_demo()`.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55432` pass.
- Browser, against live after the three scripts, as the demo lead:
  - the tiles and views match the demo above and the corrected board, and the page opens on tile 4 (tile 3 once task
    48 is in);
  - each tile opens its view, and the department chips highlight;
  - the Manage links work; at phone width the tiles wrap and nothing overflows.
- As the demo teacher, `/admin` still sends them away.
- `docs/REQUIREMENTS.md` and CLAUDE.md updated as above.
