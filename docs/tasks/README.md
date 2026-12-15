# Task specs

One file per task. Run a task with `/task docs/tasks/<file>` in a session of its own. Requirement IDs (A5, P6, ...) are
rows in `docs/REQUIREMENTS.md`, which has the full decisions. A task implements only what its spec says. Anything else it
finds goes into `REQUIREMENTS.md` as a new row, not into the code.

## Wave 1

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [01](01-login-try-as.md) | "Try as" on `/login`, return to the page asked for (O8, M5) | F | 1 | none | none |
| [02](02-session-refresh.md) | Session refresh proxy (O7) | F | 1 | none | none |
| [03](03-lint-clean.md) | Lint passes (O5, part) | F | 1 | none | none |
| [04](04-report-aggregate.md) | Report reads aggregates only, gated to the school lead (P6, P8, P9 code half) | A | 2 | `022` | 01 merged first |
| [05](05-db-scoring.md) | Reverse scoring in the database (S7) | B | 3 | `025` | none |
| [07](07-roster-claim.md) | First sign-in claims your roster row (A5) | E | 3 | `032` | none |
| [06](06-faculty-directory-view.md) | Colleagues read a restricted profile view (T5) | E | 4 | `031` | none |
| [08](08-cycle-screen.md) | Admin creates a cycle (C1) | C | 4 | none | none |
| [09](09-log-strategic-tag.md) | Strategic tag on the log form (V2) | D | 4 | none | none |

Session 1 runs 01, 02, 03 in that order. Session 2 starts 04 once 01 is merged. Sessions 3 and 4 run their tasks in the
order listed. **Done** (2026-12-13).

## Wave 2

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [10](10-privacy-tests.md) | Automated privacy tests: `npm run test:db` (O5) | F | 1 | none | none |
| [11](11-report-floor-in-database.md) | Report floor, small groups and release enforced in the database; the demo's two surveys (P11, P2, P1, P5, S11) | A | 2 | `023` | none |
| [12](12-report-school-survey.md) | Report picks the lead's own school's survey (S12) | A | 2 | none | 11 |
| [13](13-efficacy-headline.md) | Efficacy leads the report (S3) | A | 2 | none | 12 |
| [14](14-roster-and-roles.md) | The admin adds teachers and sets roles; no email (A4, A10, A9) | E | 3 | `033` | none |
| [15](15-survey-link.md) | Per-school survey link (S6) | B | 3 | `026` | 11 merged |
| [16](16-pairing-requests.md) | Request and approve pairings (C3) | C | 4 | none | none |
| [17](17-edit-draft.md) | Edit a draft (V4, V10-V14) | D | 5 | `030` | none |
| [18](18-log-strength-tags.md) | Strength tags on a log (V3) | D | 5 | `034` | 17 |
| [19](19-reset-covers-wave-2.md) | The nightly reset covers Wave 2's writes (rule 9) | F | 1 | `035` | 14 and 18 merged |

Each session runs its tasks in the order listed. Session 1 runs 10, then waits for 14 and 18 before 19. Session 3 runs
14, then starts 15 once 11 is merged. **Applying on live:** `023` is followed straight away by `npm run demo:setup`
(it closes wave 1 and adds wave 2); `033`, `034` and `035` go on the same day, since until `035` the nightly reset doesn't
undo a visitor's roster rows or role changes.

**Shared files in Wave 2:** `src/app/dashboard/page.tsx` (Lane D) gets small edits from 15 and 16;
`src/app/admin/page.tsx` (Lane C) from 11, 12 and 14; `scripts/local-db.sh` from 10, 11 and 14; `src/lib/demo.ts` from
11 (read by 15).

**After Wave 2:** once 12 and 15 are both merged, drop `NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID` and
`NEXT_PUBLIC_CULTURE_SCAN_SCHOOL_ID` from CLAUDE.md's Env section and `.env.local` (and the developer removes them from
Vercel). Add `023 DEMO_SURVEYS`, `026`, `030`, `033`, `034`, `035` to `APPLIED` in `local-db.sh` in the order they were
applied on live, and their verify scripts to `VERIFY`.

**Done** (2026-12-13). Live order was `030`, `023` + `demo:setup`, `033`, `034`, `035`, `026`.

## Wave 3

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [20](20-survey-codes.md) | One-time survey codes in the database; the survey takes a code (P4, S10) | B | 3 | `027` | none |
| [21](21-email-survey-links.md) | The school lead emails survey links (P4, part 2) | B | 3 | none | 20 |
| [22](22-alignment-percent.md) | Alignment percent; `/admin` shows the cycle's priority (D3, D7) | C | 4 | `028` | none |
| [23](23-completion-totals.md) | Completion totals on `/admin` (C5, D1) | C | 4 | `029` | 22 |
| [24](24-cycle-dates-check.md) | A cycle ends after it starts (C10) | C | 4 | `036` | 23 |
| [25](25-report-csv.md) | CSV export of the released report (S5) | A | 2 | none | none |
| [26](26-journal-strategic-tag.md) | The journal shows a log's strategic tag (V15) | D | 2 | none | 25 (same session) |
| [27](27-self-hosted-fonts.md) | Self-hosted fonts (O11) | F | 1 | none | none |
| [28](28-anon-catalogue-check.md) | Catalogue check of what signed-out visitors can reach (P12) | F | 1 | none | 20 merged |

Each session runs its tasks in the order listed. Session 1 runs 27, then waits for 20 to be merged before 28. Session 2
runs 25 then 26. **Applying on live:** apply `027` right before pushing task 20, since from then on the old survey
page's direct insert is refused. Task 21 needs the developer's setup first: a Resend API key and a send key in Vercel
and `.env.local`, and the send key's hash stored on live (the task says how). `028`, `029` and `036` are independent of
the rest.

**Rule 9 in Wave 3:** only task 20 needs it (`027` redefines `reset_demo()` to clear invitations and used codes). After
`027`, retaking the demo snapshot means re-running `035`, then `027`.

**Shared files in Wave 3:** `src/app/admin/page.tsx` (Lane C) gets a link from 21; `scripts/privacy_verify.sql` from 20,
then 28; `scripts/018_verify.sql`, `019_verify.sql`, `025_verify.sql`, `026_verify.sql` and `scripts/local-db.sh` from 20;
`src/app/page.tsx`, `src/app/demo/actions.ts` and `src/app/dashboard/CultureScanCard.tsx` from 20; `src/app/layout.tsx`
from 27; `globals.css` from 23 and 26 (own blocks).

**Done** (2026-12-14). Live order was `028`, `029`, `036`, `027` (right before task 20's push); task 21's send key
stored after `027`; its real-email test sent one email, which arrived (setup record in CLAUDE.md).

## Wave 4

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [29](29-complement-hiding.md) | Completion totals don't give one person away by subtraction (P14) | C | 1 | `037` | none |
| [30](30-admin-cycle-picker.md) | A cycle picker on `/admin` (C2) | C | 1 | none | 29; 31 merged |
| [31](31-teacher-cycle-status.md) | A teacher sees their own cycle status (T1) | D | 4 | none | none |
| [32](32-admin-scan-card.md) | The Culture Scan scores on `/admin` (D2) | A | 2 | none | none |
| [33](33-teacher-scan-card.md) | Teachers see their school's Culture Scan scores (T2, themes deferred) | D | 4 | `039` | 31; 32 merged |
| [34](34-demo-follow-up-wave.md) | The demo gets a closed follow-up wave (S4, part 1) | B | 3 | none (demo data) | none |
| [35](35-launch-close-survey.md) | The lead launches and closes a Culture Scan (S4, part 2) | B | 3 | `038` | 34 on live |
| [36](36-wave-comparison.md) | Compare baseline and follow-up on `/report` (S4, part 3) | A | 2 | none | 32; 34 on live |

Each session runs its tasks in the order listed. **Decided 2026-12-14 for this wave:** the lead sees completion totals
only (D4 deferred); one survey link per person, no resend (P13 deferred); counts whose complement is under 5 are hidden
too, with secondary suppression (P14, task 29); teachers see the released school-wide means, and themes from records
are deferred (T2); no composite Culture Scan score (D2); the frozen instrument is the only survey template (S4).

**Applying on live:** `037` and `039` are independent. Task 34's demo data (`npm run demo:setup`, then the follow-up
seeder) goes on before task 35, and `038` right after a `reset_demo()`, since it snapshots the demo's surveys.

**Rule 9 in Wave 4:** only task 35 needs it (`038` snapshots the demo's surveys and redefines `reset_demo()` to remove
surveys a visitor launched). After `038`, retaking the demo snapshot means re-running `035`, then `027`, then `038`.

**Shared files in Wave 4:** `src/app/admin/page.tsx` (Lane C: 29, 30) gets one card from 32;
`src/app/dashboard/page.tsx` (Lane D: 31, 33); `src/lib/cycles.ts` from 31 (read by 30);
`src/components/CultureScanScores.tsx` from 32 (read by 33); `src/lib/demo.ts`, `scripts/setup-demo-accounts.ts`,
`scripts/seed-synthetic-culture-scan.ts` and `scripts/local-db.sh` from 34; `src/app/admin/survey/page.tsx` from 35;
`src/app/report/page.tsx` and `src/lib/report/csv.ts` from 36; `globals.css` from 30, 31, 32, 35 and 36 (own blocks).

**Done** (2026-12-14). Live order was `037`, task 34's demo data (`demo:setup`, then `synthetic:follow-up`), `039`,
then `reset_demo()` and `038`. Decided while running it: no survey of the demo school can be closed (task 35's spec
was changed before the wave started); the demo lead's department table shows bands only (accepted); a visitor's
launched wave takes over the demo teacher's card until the reset (S13, accepted).

## Wave 5

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [37](37-faculty-means-teachers.md) | Faculty means teachers: the map, `/admin`'s cards and the pairing form count `role = 'teacher'` (C11, D8) | C | 1 | `040` | none |
| [38](38-demo-history.md) | Two earlier cycles of sample data for the demo (M1) | B | 3 | `041` | `040` on live first |
| [39](39-map-speed.md) | The faculty map's speed, measured on a test page (D6) | F | 2 | none | none |
| [40](40-small-fixes.md) | A failed demo sign-in keeps `next`; `@types/d3-force`; P1's status (M6, O9, P1) | F | 2 | none | 39 (same session) |

Each session runs its tasks in the order listed. **Decided 2026-12-14 for this wave:** faculty = profiles with
`role = 'teacher'`; school leads run the program and are never paired, on the map or in the faculty counts (C11, D8),
enforced in the database (`040`); the Culture Scan's headcount is unchanged. The demo gets two earlier, finished
cycles of static sample data, added to the reset's snapshot by `041` itself (M1). D6 is measured on a local test page
with a fixed 100-teacher sample, never on live. New features that change data are off for the demo accounts (rule 9).

**Applying on live:** `040` right after a `reset_demo()` (its preflight refuses while a pairing has a lead in it);
then `041`, also right after a `reset_demo()`, since it requires the demo school's seed state.

**Rule 9 in Wave 5:** no task adds a column to the snapshot tables or a visitor write. `041` adds rows to the snapshot
itself; after it, re-running `035` fails its preflight.

**Shared files in Wave 5:** `src/app/admin/page.tsx` and `src/app/admin/map/page.tsx` from 37;
`src/app/admin/map/FacultyMapClient.tsx` from 39 (one performance mark); `scripts/local-db.sh`, `021_verify.sql` and
`035_verify.sql` from 38; `031_verify.sql` from 37 if needed; `package.json` from 39 and 40 (same session).

**Done** (2026-12-14). Live order was `040`, then `041`, each right after `reset_demo()`. Decided while running it:
a lead sees "School leads aren't paired." instead of the request form (task 37); the log form offers only the current
cycle's pairings, so nobody adds a record to a finished cycle (task 38). Found: P1 is Partly, since
`strategic_alignment()` can show an aligned count under 5 (new row P17); C12 (a request whose person became a lead
can't be approved or rejected). D6 met: 771 ms median at 4× CPU for 100 teachers.

## Wave 6

**Starts after Wave 5 is done** (its `041` must be on live: tasks 41 and 42 both build on the demo's history).

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [41](41-themes.md) | Themes on the teacher dashboard: preset strength tags and domains, under 5 hidden (T2) | D | 1 | `042` | `041` on live |
| [42](42-activity-times.md) | Record the time of each visit and debrief; the lead's totals function; demo times and the reset (H1, H3, H5) | B | 2 | `043` | `041` on live |
| [43](43-learning-record.md) | The teacher's professional learning record, the lead's card, "Ready for PD credit" (H2-H4) | B | 2 | none | 42 (same session) |
| [44](44-alignment-hiding.md) | Alignment and domain counts hide 1-4 and 0, and the complement (P17, P1) | C | 3 | `044` | none |
| [45](45-promote-with-pending.md) | A teacher with a pending request can't be made a lead (C12) | C | 3 | `045` | 44 (same session) |

Each session runs its tasks in the order listed. **Decided 2026-12-14 for this wave:** themes use fixed labels only
(preset strength tags, domains), never free text. For PD credit, Mentorful builds the pipeline and assumes no sponsor:
it records the date and times of each visit and debrief (separate from the record's text), shows each teacher their
own record and the lead totals only, and says in the demo that the records are ready for a district or sponsor to
credit. No sponsor, approval, partner confirmation, evaluation or certificate. Research: `docs/research/`. Also in this wave (decided by the
developer while reviewing the specs): P17 (task 44) and C12 (task 45).

**Applying on live:** `042` and `043` each right after a `reset_demo()` (both check the demo's seed state after
`041`, 3 / 78 / 77, not `041`'s own preflight; each passes whether the other is on; `042` tags the sample records in
the snapshot too, `043` adds sample times to it and redefines the reset). Live order is merge order. `044` and `045`
are functions only (no reset needed around them; applied after one so the live verifies see the baseline).

**Rule 9 in Wave 6:** task 42 redefines `reset_demo()` (asserted to be `038`'s plus restoring the times).

**Shared files in Wave 6:** `src/app/dashboard/page.tsx` (Lane D) gets a card from 41 and a card from 43;
`src/app/admin/page.tsx` (Lane C: 44's alignment wording) a card from 43; `035_verify.sql` from 41;
`040_verify.sql` (a comment) from 45; `LogFields.tsx` and `src/app/dashboard/actions.ts` from 42;
`scripts/local-db.sh` from 41 and 42; `privacy_verify.sql` from 42 if needed; `globals.css` from 41 and 43 (own
blocks).

**Done** (2026-12-14). Live order was `042`, `044`, `045`, `043`, each right after `reset_demo()`. Decided while
running it: when an alignment count is hidden, `/admin` says which side ("fewer than 5" or "all but fewer than 5",
task 44); a debrief can't be dated before its visit (task 42, a CHECK and the form). Known (task 45): a teacher's
request whose permission check runs while the lead is promoting that person can still land; the lead demotes,
decides the request, then promotes again.

## Wave 7

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [46](46-teacher-dashboard-layout.md) | The teacher dashboard, organised around the cycle's two visits; partners' email (T7, T1, T5, C3, C13) | D | 1 | `047` | none |
| [47](47-leadership-tiles.md) | The leadership page as five tiles, one per moment in a principal's year (D9, D10, C13, S14, P18, M8) | C | 2 | `048`, `049`, `050` | none |

**Decided 2026-12-14 for this wave** (by the developer, from the mockups at
https://claude.ai/artifact/NsTD5HcHUBz43YMpymsaM3, page "The picks, corrected", and two data passes):
- **Task 46:** layout A with A2's visit cards. A visit is done when its pairing has a submitted record, and the
  teacher's page drops "Debrief written". Pairing requests are made from an empty visit card. Teachers see their
  partners' email addresses only. No date proposals or chat.
- **Task 47:** Alt 2, five fixed tiles. The page opens on the tile that needs the lead now. The pace line moves in
  steps of 5 by submission week. Past cycles are shown as counts, not percentages. The cycle picker and the
  participation table go.
- **Both:** a cycle has ended when its end date has passed (C13). Both tasks add `cycleHasEnded` to
  `src/lib/cycles.ts`; the second to merge keeps one copy.

**Shared files:**
- `src/lib/cycles.ts` (both add the same function);
- `src/lib/demo.ts` (task 47 adds `DEMO_TODAY`);
- `src/app/globals.css` (each its own block);
- `scripts/local-db.sh` (each its own entries);
- `docs/REQUIREMENTS.md` and CLAUDE.md (each its own rows).

`src/app/admin/page.tsx` and `/admin/pairings` are Lane C's; `src/app/dashboard/page.tsx` is Lane D's (rule 7).

**Applying on live, in this order:**
1. `047` and `048`: functions only, no reset needed around them.
2. `049`: adds a column and redefines `038`'s and `039`'s functions; no reset needed.
3. `050`: right after a `reset_demo()` (demo data, in public and the snapshot).

Both pages work before their scripts (a missing function shows "not set up on this site yet" or leaves its part out),
so the code can merge first.

**Rule 9 in Wave 7:** not needed. `047`-`049` add no visitor write that outlives the reset. `050` changes the demo's
data in both places, and the reset is unchanged.

**Done** (2026-12-14). Live order was `047`, `048`, `049`, then `reset_demo()` and `050`. Decided while running it
(by the developer): a card with your own draft gets "Open your draft"; a cycle with no approved pairing reads "no
visits yet"; `requestPairing` refuses a request into an ended cycle (task 46); the pace chart shades every stretch
level for three weeks, so the demo shows two (task 47). Found: the demo's weekly counts also have an empty week of
Sep 29 (pinned in `050`); the demo banner is 28px too wide at phone width on every page (O13); `concern_domain_counts()`
has no reader (D11).

## Wave 8

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [48](48-pd-credit-requests.md) | A teacher sends an ended cycle's hours to the school lead, who approves or returns them (H7, P19; D4 loosened) | B | 1 | `051` | 46, 47 |

**Decided 2026-12-14** (by the developer): the teacher asks (not automatic on submit). The request is a frozen copy,
with no text, domain or tags. The lead sees only sent requests. The teacher can withdraw a request until it is
decided. A return needs a note. The words promise no credit.

**Applying on live:** `051` right after a `reset_demo()`, with `050` already applied (its preflight checks).

**Rule 9 in Wave 8:** `051` redefines `reset_demo()` (adds `demo_baseline.pd_credit_requests`, deletes the demo
school's requests before cycles, returns `pd_requests_deleted`) and pins the new source's hash, as `043` pinned
`038`'s. After `051`, do not re-run `043`.

**Done** (2026-12-15). `051` applied right after `reset_demo()`. Decided while running it (by the developer): minutes
are rounded per record; the demo school shows a request date later than `DEMO_TODAY` as `DEMO_TODAY`, and demo dates
that follow the real clock are a later task (M9). Fixed from the spec: the reset deletes requests before cycles and
puts them back after the records; `service_role` may insert them; `021_verify` and `041_verify` clear a cycle's
requests before deleting it.

## Wave 9

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [49](49-cycle-teacher-count.md) | Each ended cycle keeps its teacher count; a daily job freezes it (D13) | C | 1 | `052` | none |
| [50](50-leadership-tabs.md) | The leadership page as four tabs: Plan, This cycle, Culture Scan, Approvals; shares; one type scale; next-cycle pairing suggestions (D12, D14, D15, C14) | C | 1 | `053` | 49 (same session) |

**Decided 2026-12-15** (by the developer, from the mockups at https://claude.ai/artifact/NsTD5HcHUBz43YMpymsaM3,
pages "Side by side", "Pick 2" and "Plan and Approvals tabs"):
- **Four tabs named by purpose** replace the five tiles (D9 replaced). This cycle is also the wrap-up once the cycle
  ends.
- **The end-of-cycle numbers are four shares** the lead's choices move. Totals become one line for the district.
- **"Approvals" holds pairing suggestions and PD hours.** "Credit requests" as a name was dropped; teachers see "PD
  hours" where they saw "PD credit".
- **Plan** shows the next cycle, who isn't paired, the department grid, and pairs from different departments by cycle.
- **This cycle** has no "Plan the next cycle" button, and no "quiet weeks" brackets (final review).
- **Teachers can suggest a partner for the next cycle before it starts** (C14, in task 50). Its final design (one
  quiet line on the dashboard, no status, one suggestion per role) added script `053`'s `suggest_pairing()`.

**Applying on live:** `052` right after a `reset_demo()`, then call `freeze_cycle_teacher_counts()` once (expect 0).
`053` adds a function only (no reset needed around it; `reset_demo()` is unchanged). Task 50's page works before
`052` and `053` (`requestPairing` falls back to the plain insert without `053`); its browser check runs after both.

**Rule 9 in Wave 9:** `052` redefines `reset_demo()` to restore the demo's frozen counts and pins the new source's
hash, as `051` pinned `043`'s. After `052`, do not re-run `051`.

**Shared files:** `vercel.json` (49); `globals.css` (50 replaces the tiles' block); `scripts/local-db.sh` (49, 50);
`src/app/admin/pairings/page.tsx` (50, Lane C's own).

**Done** (2026-12-15). `052` applied right after `reset_demo()` (the job then returned 0); `053` applied on its own.
Decided while running it (by the developer, from the canvas page "Next-cycle requests (Dec 15)"): a next-cycle ask
is a suggestion, shown to the teacher as one quiet line with no status and one per role (`053`); the lead's words
became "Pairing suggestions", "Pair them" and "Dismiss"; the current cycle's empty cards keep their status lines;
the grid's labels are the spec's rule with "/" as a word break; Plan's link reads "Cycles"; the freeze runs at 09:00
UTC. Fixed while checking: the department grid's columns are at least 40px, so on a phone it scrolls in its box.

## How a wave runs

One coordinator session runs a wave; the user does not manage a terminal per lane.

1. **Before the wave:** settle the open decisions its tasks need, then write one spec per task in this folder (numbered
   on from the last task) and add the wave's table here. Commit before starting: worktrees branch from `main`.
2. **Plans together.** The coordinator starts one background agent per session-lane, each in its own worktree. Each
   agent reads its spec(s) and the code and returns a plan without changing anything. The coordinator checks the plans
   against the specs and each other (shared files, script numbers) and shows the user all of them at once for one
   approval.
3. **Build.** The agents build, test, run lint and build, and test any SQL with `scripts/local-db.sh`.
4. **Merge, one branch at a time.** The coordinator reads each diff itself, never only the agent's summary, against its
   spec. If the branch has a script, the user applies it to live (with the database password), then the branch is
   browser-checked against live. Then it merges to `main`, which deploys.
5. **After the wave:** each applied script is added to `APPLIED` in `scripts/local-db.sh` and to CLAUDE.md's setup
   record; worktrees and merged branches are removed; the wave is marked done in its table here.

## Later waves (planned Dec 2026)

The order inside each lane matters; lanes run side by side. Revisit before writing each wave's specs, since a wave can
change what the next one needs.

| Wave | Tasks | Waits on |
|---|---|---|
| 2 | Specs written: see the Wave 2 table above | Decided Dec 2026: invites send no email |
| 3 | Done 2026-12-14: see the Wave 3 table above | Decided Dec 2026: codes reach teachers by an emailed personal link (P4); the lead sees completion totals only (C5) |
| 4 | Done 2026-12-14: see the Wave 4 table above | Decided 2026-12-14: D4 and P13 deferred (cautious defaults), P14 tightened, T2's themes deferred |
| 5 | Done 2026-12-14: see the Wave 5 table above. The snapshot retake planned here was not needed: waves 3-4 added no column to the snapshot tables, and `038` retook it | Decided 2026-12-14: faculty = teachers; the demo gets two earlier cycles; D6 on a test page |
| 6 | Done 2026-12-14: see the Wave 6 table above | Decided 2026-12-14: themes from fixed labels only; PD credit as a pipeline with no sponsor; P17 and C12 fixed |
| When a real school signs on | O8: the second Supabase project and deployment, a setting that turns demo features off, a structure-only seed, and a check that both databases are on the same migrations | a real school |

**Script numbers after Wave 5:** Wave 3 uses `027` (B), `028`-`029` (C) and `036` (C); Wave 4 uses `037` (C), `038`
(B) and `039` (D); Wave 5 uses `040` (C) and `041` (B); Wave 6 uses `042` (D), `043` (B), `044` and `045` (C).
Still reserved and unused: `024` A. `046` is the demo's extra teachers (outside a wave); Wave 7 uses `047` (D) and
`048`-`050` (C); Wave 8 uses `051` (B); Wave 9 uses `052` and `053` (C). New ones start at `054`.

## Rules for every lane

1. **Work in your own worktree and branch.** For example:
   `git worktree add ../mentorful-s1 -b wave1-s1 && cp .env.local ../mentorful-s1/ && cd ../mentorful-s1 && npm ci`.
   Commit on the branch. Do not push to `main`: every push to `main` deploys the live site.
2. **Ports.** Each session uses its own dev server port and its own throwaway Postgres port:

   | Session | Dev server | Throwaway Postgres |
   |---|---|---|
   | 1 | 3001 | 55431 (none in Wave 1) |
   | 2 | 3002 | 55432 |
   | 3 | 3003 | 55433 |
   | 4 | 3004 | 55434 |
   | 5 | 3005 | 55435 (from Wave 2) |

   Start the dev server with `npx next dev -p <port>`. Stop it before `npm run build` (the build fails while it runs).
3. **Script numbers are reserved.** Wave 1: A=`022`-`024`, B=`025`-`027`, C=`028`-`029`, D=`030`, E=`031`-`032`. Wave 2
   uses `023` (A), `026` (B), `030` (D), `033` (E), `034` (D), `035` (F). Wave 3 uses `027` (B), `028`-`029` and
   `036` (C). Wave 4 uses `037` (C), `038` (B), `039` (D). Wave 5 uses `040` (C), `041` (B). Wave 6 uses `042` (D),
   `043` (B), `044`-`045` (C). Use only your task's number.
4. **Never touch the live database.** Test a script on a throwaway local Postgres:
   `scripts/local-db.sh up <your port>` builds one that matches live (Supabase stand-ins, the seed, every applied script,
   the demo rows) and runs the existing verify scripts. Then apply your script and its `_verify.sql` with
   `psql "$(scripts/local-db.sh url <port>)" -X -f ...`, and re-run the earlier verify scripts. `scripts/local-db.sh down
   <port>` removes it. The coordinator applies scripts to the live project, one at a time, with the database password,
   and adds each to `APPLIED` in `scripts/local-db.sh`.
5. **Browser checks** use Playwright (a dev dependency; its Chromium is installed on this machine).
6. **The database goes in before the code.** If your code needs your script, say so in the commit message. The
   coordinator applies the script to live before merging the branch. The app talks to Supabase's API, which a local
   Postgres can't stand in for, so the browser check of such a task happens after the script is on live: test the
   database side locally, and leave the browser check for that step.
7. **Shared files.** `src/app/admin/page.tsx` belongs to Lane C, `src/app/dashboard/page.tsx` to Lane D. Other tasks
   may make the small edits their spec names there (a query, a notice), nothing structural. Add CSS as its own block
   in `globals.css` with the Edit tool, never `cat >>`.
8. **Docs in the same commit.** Flip your rows' Status in `docs/REQUIREMENTS.md`, editing only those rows. A new script
   gets an entry in CLAUDE.md's script list marked **WRITTEN, NOT YET APPLIED**. The coordinator updates it, and the
   setup record, after applying it.
9. **Demo snapshot.** If a task adds a column to `cycles`, `pairings`, `conversation_logs` or `profiles`, `reset_demo()`
   (script `021`) must be redefined and its snapshot retaken. The same goes for a task that lets a visitor write
   something the reset doesn't undo. In Wave 2, tasks 14 and 18 do both, and task 19 handles the reset for them; no
   other Wave 2 task should need it. Stop and say so if one does. Since Wave 4 (`038`), the snapshot is retaken by
   re-running `035` (never `021`), then `027`, then `038`, right after a `reset_demo()`; since Wave 5 (`041`), that
   no longer works (`035`'s preflight expects one cycle), and a retake needs a new script.
   **From Wave 5 (decided 2026-12-14): a new feature that changes data is off for the demo accounts** (it says "Not
   available in the demo"), as closing a survey already is (task 35), unless the spec decides the demo needs it and
   extends the reset. What visitors can already do stays: log a conversation, request a pairing, take the survey,
   and the lead's screens built before Wave 5.
10. **Finish.** Lint, `npm test`, `npm run build` and `npm run test:db -- <your Postgres port>` pass. UI changes are
   checked in a browser. Commit with `Task NN: ...` in the message.
