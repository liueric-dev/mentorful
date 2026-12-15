# Task 50: the leadership page as four tabs: Plan, This cycle, Culture Scan, Approvals

Requirements: D12, D14, D15 (new); D13 (task 49's, shown here); D9, D10, C3, H7, D1, D3 (changed). Lane C, session 1,
after task 49. No script.

## Why

Task 47's five tiles were reviewed in the running app on 2026-12-15. What came up:

- Picking a tile or a department reloads the whole page from the server, so it feels slow.
- The tile strip is busy: five numbers, tags, charts and pills before anything is open.
- Tiles 2 and 3 are one subject, the current cycle, which the lead wants to see during it and after it. Tiles 4 and 5
  are one subject too, the Culture Scan.
- Approving PD credit sat inside "what do I tell staff", where it felt out of place.
- The end-of-cycle numbers were totals (visits, teachers, hours), which mostly follow the school's size.
- Sizes, grays and spacing drift across the page.

Mockups: https://claude.ai/artifact/NsTD5HcHUBz43YMpymsaM3. **The page to build is the board "Dec 22 · four tabs,
opens on Plan"** on the canvas page "Plan and Approvals tabs (Dec 15)". Press Play to click the tabs. The
mid-January board next to it shows Plan and Approvals once a next cycle is set up and requests are coming in. Its
dates, priority and requests are examples.

Other boards the spec points at:
- "Polish pass" page: the type scale and spacing (board "PolishType").
- "Round 2" page, "PaceText": every sentence the pace column can say.
- "Round 2" page, "MergeRunning": This cycle while a cycle runs.

## Decided (2026-12-15, by the developer, from the mockups)

- **Four tabs, named by purpose: Plan, This cycle, Culture Scan, Approvals (D12).** This replaces D9's five tiles. A
  separate end-of-cycle wrap-up was dropped: This cycle becomes the wrap-up once the cycle ends.
  - Each tab shows its name and one status line, with no big numbers.
  - Approvals carries a count badge when anything is waiting.
  - Switching tabs happens in the browser with no server round trip. The URL keeps `?tab=` (with
    `history.replaceState`) so a link can open a tab.
- **The end-of-cycle numbers are four shares the lead's choices move (D13)**, in bar cards over up to three cycles:
  1. teachers who took part (who gets asked and paired);
  2. pairs that had their visit (protected time, reminders);
  3. pairs across departments (the lead approves every pair);
  4. records on the cycle's priority (choosing and explaining it).

  Visits, teachers and hours become one "For the district" line. Per-teacher and per-visit figures were looked at
  and dropped: they barely move (about 1.3 hours per teacher, about 2 per visit), because the program fixes them.
- **Approvals is one place for everything waiting on the lead (D14).** Pending pairing requests move there from
  `/admin/pairings`, and PD credit requests move there from tile 3. Both are open on the page, with no click to
  expand. "Credit requests" as a name was rejected; the section is "PD hours".
- **Plan holds no requests.** It is for deciding who works with whom and setting up the next cycle.
- **This cycle has no "Plan the next cycle" button** and no "Waiting for you" line in its pace panel. The Plan and
  Approvals tabs do those jobs.
- **Picks carried over from the earlier rounds:**
  - Tile 1: the department grid ("Tile1B"), not the circle graph and chips.
  - Tile 2: the month rows and week strip ("Tile2B"), with the right column as "PaceText" picks it.
  - Tile 3: the requests open by default ("Tile3A"), and a return note that works.
- **One type scale and spacing step for the page (D15)**, from the polish board.

## What to build

### Structure

- **`src/app/admin/page.tsx`** (server):
  - Loads everything the four tabs need in parallel, on the session client, as today. One page load, no fetch per
    tab.
  - Passes plain data to a client component that renders the header, the tab list and the four panels.
  - A function not on the site yet (`PGRST202`) keeps today's "not set up on this site yet" line in the part that
    needs it.
- **`src/app/admin/LeadershipTabs.tsx`** (client):
  - Accessible tabs: `role="tablist"`, `role="tab"` with `aria-selected` and `aria-controls`, arrow keys move between
    tabs, `role="tabpanel"`.
  - Every panel is server-rendered, and only the selected one is shown, so switching is instant.
  - Clicking a tab updates `?tab=` with `replaceState`.
- **Which tab opens** (no or unknown `?tab=`), from `cyclePhase()` and `leadToday()` as today:
  - This cycle, when a cycle is running or ended in the last 42 days;
  - otherwise Plan.

  Approvals and Culture Scan never open by themselves; Approvals' badge does the asking. The demo (2025-12-22) opens
  on This cycle.
- **Old links:** `?tile=1` maps to Plan, 2 and 3 to This cycle, 4 and 5 to Culture Scan. `?dept=` is ignored.
- **Tab status lines** (pure, in `src/lib/lead-tabs.ts`, tested):
  - Plan:
    - "*Next cycle* starts *date* · *k* of *n* paired" when a next cycle exists;
    - else "Next cycle not set up yet".
  - This cycle:
    - running: "*Name* · week *w* of *W*";
    - ended (the latest within the phase rules): "*Name* · ended *date*";
    - else "No cycle yet".
  - Culture Scan:
    - open: "Wave *w* open · *m* links to send", or "· *n* of *floor* answers" once every link is sent;
    - recently released: "Wave *w* · *headline*" (tile 5's headline);
    - else the last wave or "No Culture Scan yet".
  - Approvals:
    - "*p* pairing requests", "*t* teachers' PD hours", both joined with " · ", or "Nothing waiting";
    - the badge is *p* + *t*, hidden at 0.
- **Header:** eyebrow "Leadership", the school's name at 32px, the demo date line in the demo school. No buttons.
- **Manage links** below the panels:
  - Cycles, Pairings, People (*n*), Culture Scan, Full faculty map;
  - Pairings loses its "(*k* waiting)".
- **Removed:** the tile strip, `?tile`/`?dept` rendering and the circle graph. Delete `TileStrip`, `Tile1View`'s
  graph and chips, and `lead-tiles.ts`' tile models if nothing else imports them. Keep and reuse the pure pieces
  (pace, mixing, scan windows, wave comparison) and their tests.

### Plan

The Dec 22 board. Top to bottom:

1. **Heading:** "Before *next cycle*", or "Before the next cycle". Under it: "Set up the next cycle, then decide who
   should work with whom. Requests to pair go to Approvals."
2. **Next cycle card:**
   - With no cycle starting after today: "The next cycle isn't set up yet", "Set its dates and a priority. Then
     teachers can ask to pair, and each request comes to Approvals.", and the button "Set up the next cycle" (to
     `/admin/cycles`).
   - With one (the earliest with `starts_at` after today): its name, its dates and its priority, "Edit" (to
     `/admin/cycles`), "Teachers paired *k* of *n*" with a bar (distinct teachers in its approved pairings, of the
     school's teachers), and "*r* more asked to pair · Review in Approvals" when its pending requests name *r*
     teachers not yet paired.
3. **Not in any pairing yet:**
   - With no next cycle: the teachers in no approved pairing of any cycle (as `/admin/pairings` computes it), by
     name and department in three columns. Under the heading: "None of them has taken part in a cycle. Pairing them
     is the most direct way to raise the share who took part (*x*% in *latest ended cycle*)." Leave out the second
     sentence when that share is hidden or there is no ended cycle.
   - With a next cycle: the teachers not in an approved pairing of it. Show names when there are 12 or fewer;
     otherwise counts by department ("*n* of *t*") and "See their names" (to `/admin/pairings`). Say how many of
     them have never taken part.
   - With nobody left: "Every teacher is paired."
4. **Who should work with whom next?**
   - Tile1B's lower-triangle grid: departments as rows (with their teacher count in grey) and columns (short
     names). Each cell is the count of cross-department pairs over every cycle, shaded by count; never-paired
     cells are dashed amber. A legend sits under it.
   - On the right, "Never paired *n*": each never-paired pair once, under the department with the most gaps.
   - The data is tile 1's (`departmentMixing`). No clicks, so no reloads. Each cell has a `title`.
   - Tile 1's fallback stays: when fewer than 2 departments have teachers, or more than half the teachers have none,
     say that mixing shows once departments are set.
5. **Across departments, pairs by cycle:** "*x* of *y*" with a bar, for up to the last three cycles.
6. **A link:** "See every pair on the Pairings screen".

### This cycle

The cycle is `cyclePhase()`'s running cycle, else the latest ended one. With neither: "No cycle yet", with a link to
the Plan tab.

**While the cycle runs** ("MergeRunning", minus its Waiting for you):

1. Heading "How *Name* is going", and "*dates* · week *w* of *W*".
2. **Pace**, as Tile2B, from `visit_pace()` and `evenPace`:
   - Left side: a row per month ended so far, then a "Today *date*" row, then the end row.
     - A month's row shows its visits, rounded down to a multiple of 5 ("15+"), and the even pace at its last day,
       with a bar for each.
     - Today's row shows the exact count against today's even pace.
     - The end row reads "— · *pairs*" until the cycle ends.
   - Under it, "Week by week": one cell per week, filled when the count passed another 5. Each stretch of three or
     more empty weeks is bracketed ("3 quiet weeks"), and the weeks to come are marked "still to come".
   - Right column (PaceText's picks):
     - the headline "*v* of *p*", with "pairs have had a visit · *k* behind an even pace today" or "· on an even pace"
       (never "ahead", P10);
     - "What's left": "*p − v* pairs still to visit, about *n* weeks left";
     - the note: "Month counts are rounded down to a multiple of 5 (5+ means 5 to 9), so no month points to one
       pair. Today's count is exact."
3. **So far:** the four shares for this cycle as plain figures, with no bars and no comparison. Below them: "Compared
   with the cycles before once *Name* ends: a half-finished cycle against whole ones would always look behind."

**Once it has ended** (the Dec 22 board):

1. Heading "*Name* is over", and "*dates* · ended *n* days ago. What it added up to, with the two cycles before it."
2. **The four share cards**, with this cycle and up to two ended before it:

   | Card | Figure | Caption |
   |---|---|---|
   | Teachers who took part | `taking_part` ÷ `teachers` (task 49) | "*a* of *n* teachers · up from / down from / same as *x*%" |
   | Pairs that had their visit | `visit_pace().visits` ÷ `.pairs` | "*v* of *p* pairs · …" |
   | Pairs across departments | per cycle, from the mixing data | "*x* of *y* pairs · …" |
   | Records on the cycle's priority | `strategic_alignment()` | "*Priority*", and ", a new priority" when it differs from the cycle before |

   - Whole percents.
   - Each card has a column chart of its cycles: the current cycle solid teal, earlier ones light. Bars run from
     zero to 100% and are labelled with the percent.
   - Under the bars, short labels from each cycle's start month ("SEP '24", "JAN '25", "SEP '25"; the name if it has
     no start date), so long names don't break the layout. One line under the cards maps the labels to names.
   - The priority card has no bars, since the priorities differ. It lists each cycle's priority and percent, then
     "Each cycle had its own priority, so these aren't one trend."
   - Hidden values read as the functions say ("fewer than 5", "all but fewer than 5"), with no bar for that cycle.
     Never show a percent worked out from a hidden count.
   - With no earlier cycle, the caption reads "first cycle: nothing to compare yet".
3. **For the district:** "*v* visits, *t* teachers, *h* hours of peer learning (about *h ÷ t* hours for each teacher
   who took part)." `t` is `taking_part` and `h` is `professional_learning_totals().hours`. Leave out any part that
   is hidden or unavailable.
4. **Pace:** the same panel, with the month rows complete and the end row "*v* · *p*, *k* short" (or "every pair").
   The right column is the headline, "*Name* ended *date*, one pair short / *k* pairs short" (or "every pair had a
   visit"), and "Quiet stretches" in place of What's left ("Two quiet stretches, three weeks each, from
   mid-September and late October"; nothing when there were none). Then the rounding note, ending "The total is
   exact."
5. **What teachers noticed in each other**, as tile 3 shows it today (`school_themes()`).

### Culture Scan

Tiles 4 and 5 in one view (the "Culture Scan" panel on the Dec 22 board):

1. **The open wave, when there is one:**
   - "Wave *w* · open now", "*n* of *floor* answers needed for a report", and a bar;
   - "Answers stay hidden until the wave closes. *m* links not sent yet.";
   - a "Send *m* links" button (to `/admin/survey`).

   Tile 4's other states and its Needs-you sentences become this block's text: closes soon below the floor, close
   it to release, closed below the floor.
2. **Latest results:**
   - "Latest results · wave *w* · closed *date* · *n* answers", with tile 5's headline as the heading.
   - A table: dimension (with its short gloss), the wave before, this wave, and the change ("Up 0.51" in teal,
     "within noise" in grey).
   - With one released wave: its means and "nothing to compare yet". With none: "No result yet."
3. A link: "Open the full report".

### Approvals

The Approvals panel on both boards:

1. Heading "Approvals", and "Everything waiting on you. Pairing requests come in before a cycle; PD hours after one
   ends."
2. **Pairing requests · *n* waiting**, moved from `/admin/pairings`:
   - Each request reads "*Name* · *Dept* wants to visit / host *Name* · *Dept*", with "Asked *date* · *Cycle*",
     then Approve and Reject (the existing `approvePairing` / `rejectPairing` actions and their messages).
   - Each request gets up to two tags, worked out from data the page already has:
     - "*A* and *B* have never paired" (teal), when the departments' grid cell is empty;
     - "Same department" (grey);
     - "*First name*'s first cycle" (teal), for someone in no approved pairing of any cycle.
   - With none: "None waiting", plus "Teachers can ask to pair once *next cycle* is set up." and a button to the
     Plan tab when no cycle can take requests.
3. **PD hours · *n* waiting**, moved from tile 3 (task 48's data and actions):
   - Each request shows the name, department, cycle, record count, sent date and minutes (with hours).
   - The records table (role, partner, visit, debrief, minutes) is **always open**, with "What *First name* sent:
     dates, times and minutes only. Never what was written."
   - The actions are "Approve *m* minutes" and "Return with a note".
   - **Return**:
     - pressing "Return with a note" shows a labelled full-width field (one line on wide screens, growing to 3 on
       narrow) with "Send back" and "Cancel";
     - Send back stays disabled until the note has text;
     - the typed note is kept on a refusal.

     This replaces `CreditDecision.tsx`'s always-visible textarea and Return button.
   - "Decided" stays as a short list under it.
   - Without `051` the section is left out, as today.
4. **`/admin/pairings`:**
   - Its "Waiting for you" section is replaced by one line: "*n* pairing requests are waiting in Approvals", linking
     to `/admin?tab=approvals` (or "No pairing requests waiting").
   - The pairs list and "Not in any pairing yet" stay.

### Look (D15)

Apply the polish board's scale to `/admin` and its four panels. Other pages are left for later.

- **Type:**

  | Use | Font | Size |
  |---|---|---|
  | Page title, big figures | Lora 600 | 32 |
  | Panel headings | Lora 600 | 24 |
  | Small headings, tab names | Lora 600 | 17 |
  | Body, tables, buttons | Public Sans | 15 |
  | Notes, captions, table headers, legends, tab status lines | Public Sans | 13 |
  | Eyebrows (uppercase, letter-spaced) | JetBrains Mono | 11 |

  No other sizes on the page.
- **Color:**
  - one text gray, `#6b6459` (5.9:1 on a card), in place of `#8b8377`, `#5e574c` and `#4a443a` here;
  - amber text `#a8430a` (not `#c8500a`) on light amber;
  - teal `#00897b` for fills and `#00695c` for text.
- **Spacing:**
  - steps of 4, 8, 12, 16, 24 and 32 only;
  - cards padded 24, radius 6;
  - 24 between sections and 32 between blocks;
  - buttons, tabs and fields at least 44px tall.
- **Width:** charts use the card's full width. Tile 2's 780px cap goes.
- **CSS:** its own block in `globals.css`, with the Edit tool. Replace the tiles' block rather than adding beside it.
  Use the existing variables where they match the scale. Add variables for the scale if none exist.

### Pure code and tests

- `src/lib/lead-tabs.ts`:
  - which tab opens;
  - each tab's status line;
  - the share figures from the function results (percent, caption, hidden text, chart values);
  - the request tags;
  - the month rows and week cells (on top of the existing `paceWeeks` / `flatStretches`).

  Tested, including the demo's numbers below and the hidden cases.
- Keep the existing tests of the reused pieces passing.

### Docs

- REQUIREMENTS:
  - D12, D14 and D15 to Built;
  - D13's display part noted;
  - D9 to "replaced by D12 (task 50)";
  - D10 notes the month rows;
  - C3: pending requests are approved in Approvals;
  - H7: the lead side lives in Approvals;
  - D1 and D3: where their figures now live.
- CLAUDE.md: "The leadership page" section rewritten for the tabs.

## Know about

- **The demo on Dec 22 (`DEMO_TODAY`), once task 49's `052` is on live:**
  - Opens on This cycle: "Fall 2025 is over".
  - Shares:
    - took part 89% (51 of 57 · up from 70%), bars 49 / 70 / 89;
    - had their visit 97% (33 of 34 · down from 100%), bars 100 / 100 / 97;
    - across departments 26% (9 of 34 · down from 100%), bars 94 / 100 / 26;
    - priority: Belonging 39%, Assessment Literacy 50%, AI Adoption 30%, "AI Adoption, a new priority".
  - District line: "33 visits, 51 teachers, 64.8 hours of peer learning (about 1.3 hours for each teacher who took
    part)".
  - Pace rows: Sep "5+ · 9", Oct "15+ · 19", Nov "25+ · 28", end "33 · 34, 1 short"; two quiet stretches.
  - Tabs:
    - Plan: "Next cycle not set up yet". It lists the six teachers `046` added (Maya Okafor, Ben Sullivan, Diego
      Ramos, Hana Sato, Kofi Mensah, Laura Bennett), the grid with "Never paired 12", and "17 of 18, 26 of 26,
      9 of 34".
    - Culture Scan: "Wave 3 open · 59 links to send"; wave 3 0 of 36; wave 2 against wave 1, Structural up 0.51,
      the rest within noise.
    - Approvals: badge 2, "2 teachers' PD hours"; no pairing requests; Grace Clark (150 min) and Liam Rivera
      (140 min) open; Priya Shah's Fall 2024 under Decided.
- **Before `052` is on live:** "Teachers who took part" uses today's count, which is the same in the demo. Build so
  the page reads `teachers_frozen` if present and works without it.
- **Teachers can request only into the active cycle** (task 16, C13). A next cycle the lead creates as `upcoming`
  may show "0 of *n* paired" until it is made active. This task doesn't change that. If it reads badly in the
  browser check, add a REQUIREMENTS row; don't change the rule here.
- **Approving from Approvals** revalidates `/admin` and `/admin/pairings`.
- **Privacy is unchanged.**
  - Pair names and counts were already visible to the lead (map, `/admin/pairings`).
  - The "first cycle" tag names nobody new: the same people are listed under "Not in any pairing yet".
  - Shares use only counts the functions already show, under the same hiding.
- **Rule 9:** no new visitor write. Approve, Reject, Approve minutes and Return already exist and are undone by the
  reset.

## Done when

- Lint, `npm test`, `npm run build` and `npm run test:db -- 55431` pass.
- In the browser, against live with `052` applied, as the demo lead:
  - the page matches the Dec 22 board and the demo above, and opens on This cycle;
  - switching tabs doesn't reload the page, and the URL's `?tab=` follows;
  - `?tab=approvals` opens Approvals, and `?tile=4` opens Culture Scan;
  - in Approvals, Approve and Return work, and a return with an empty note can't be sent;
  - then `reset_demo()`;
  - `/admin/pairings` shows the Approvals line;
  - at phone width, the tabs wrap to two rows, nothing overflows except the known 28px banner (O13), and every
    control is at least 44px tall;
  - the page uses only the scale's sizes: check the computed font sizes in the browser.
- As the demo teacher, `/admin` still sends them away.
- `docs/REQUIREMENTS.md` and CLAUDE.md updated as above.
