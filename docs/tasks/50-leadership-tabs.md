# Task 50: the leadership page as four tabs: Plan, This cycle, Culture Scan, Approvals

Requirements: D12, D14, D15, C14 (new); D13 (task 49's, shown here); D9, D10, C3, H7, D1, D3 (changed). Lane C, session 1,
after task 49. Script `053` (C14's `suggest_pairing()`, added by the coordinator on 2026-12-15).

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
opens on This cycle"** on the canvas page "Plan and Approvals tabs (Dec 15)". Press Play to click the tabs. The
mid-January board next to it shows Plan and Approvals once a next cycle is set up and requests are coming in. Its
dates, priority and requests are examples. Where a board and this spec differ, this spec wins.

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
    `history.replaceState`) so a link can open a tab. The values are `plan`, `cycle`, `scan` and `approvals`.
- **The end-of-cycle numbers are four shares the lead's choices move (D13)**, in bar cards over up to three cycles:
  1. teachers who took part (who gets asked and paired);
  2. pairs that logged their visit (protected time, reminders); only a submitted record counts, so the words say
     "logged";
  3. pairs from different departments (the lead approves every pair);
  4. visits on the cycle's priority (choosing and explaining it).

  Visits, teachers and hours become one "For your district report" line. Per-teacher and per-visit figures were looked at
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
- **Final review (2026-12-15).** Four fresh reviews (data, wording, polish, feasibility) were run on the boards and
  this spec; the boards and this spec carry their fixes. The developer decided two more:
  - the week strip has no "quiet weeks" brackets and the ended cycle has no "Quiet stretches" block: visits were
    logged inside both stretches, the rounding (D10) hid them, and the filled weeks already show the rhythm;
  - **teachers can ask to pair for the next cycle before it starts (C14)**, so a lead who sets one up gets
    requests without changing its status by hand.
- **While building (2026-12-15, by the coordinator for the developer):**
  - Next-cycle asks are **suggestions**, not requests: the lead's side reads "Pairing suggestions", "suggests
    visiting / hosting", "Pair them" and "Dismiss", "*r* more teachers suggested a partner", "*j* of those have now
    suggested a partner", "*n* pairing suggestions". One list covers pending pairings of any cycle.
  - **A.** "*r* more …" and "*j* of those …" count distinct requesters (`requested_by`) not yet paired in the next
    cycle.
  - **B.** The grid's column labels: one word gives its first four letters, several their initials, upper case;
    "/" ends the name (ARTS, ENGL, HIST, SCIE, TECH, MATH, LS, WL, PE).
  - **C.** Plan's link to the next cycle reads "Cycles", not "Edit".
  - "PD hours" replaces "PD credit" everywhere a teacher sees it (code identifiers stay; the district or sponsor
    still decides the credit, H4).
  - A share's caption drops "up / down" when the earlier figure is hidden; the month rows are the months that ended
    before the cycle did; the empty visit cards follow `requestCycle`, and their "Requests open when …" line stays.
  - C14's final design (below) replaces the block first specified here, and adds script `053`.

## What to build

### Structure

- **`src/app/admin/page.tsx`** (server):
  - Loads everything the four tabs need in parallel, on the session client, as today. One page load, no fetch per
    tab.
  - Renders the header and the four panels as server components, and passes them to the client component as
    `ReactNode` props (one per panel) with the opening tab. Only the tab list, the selected-panel state, the PD
    hours return form (as today's `CreditDecision.tsx`) and the cross-tab links are client code.
  - Reads, on top of today's: the pending pairings' rows (`id, host_id, visitor_id, requested_by, cycle_id,
    created_at`; the requester is `requested_by`); `visit_pace()` for each cycle the share cards show (today it is
    called for one); `strategic_alignment()` for a running cycle's "So far".
  - A function not on the site yet (`PGRST202`) keeps today's "not set up on this site yet" line in the part that
    needs it.
- **`src/app/admin/LeadershipTabs.tsx`** (client):
  - Accessible tabs: `role="tablist"`, `role="tab"` with `aria-selected` and `aria-controls`, arrow keys move between
    tabs, `role="tabpanel"`.
  - Every panel is server-rendered, and only the selected one is shown, so switching is instant.
  - Clicking a tab updates `?tab=` with `replaceState`.
  - A small client `TabLink` switches tabs from inside a panel ("Review in Approvals", "Set it up in Plan", This
    cycle's link to Plan); it is a real link to `?tab=…` so it works before JavaScript loads.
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
  - This cycle, describing the cycle the panel shows (below):
    - running: "*Name* · week *w* of *W*";
    - ended: "*Name* · ended *date*";
    - no cycle at all: "No cycle yet".
  - Culture Scan:
    - open: "Wave *w* open · *m* links to send", or "Wave *w* open · *n* of *floor* answered" once every link is
      sent;
    - released in the last 42 days: "Wave *w* · *headline*" (tile 5's headline);
    - else "Wave *w* · closed *date*" for the latest closed wave, or "No Culture Scan yet".
  - Approvals:
    - "*p* pairing suggestions" and "PD hours from *t* teachers" (*t* counts distinct teachers with a request
      waiting), both joined with " · ", or "Nothing waiting";
    - singulars: "1 pairing suggestion", "PD hours from 1 teacher";
    - the badge is the pending pairing suggestions plus the PD hours requests waiting, hidden at 0.
  - Dates on the page have no year unless they are more than a year from today ("Dec 20", "Jan 8, 2025"), with a
    non-breaking space between month and day. The demo's surveys carry real 2026 dates while its cycles are in
    2025 (M8); leaving the year out keeps "closed Nov 20" from reading as the future.
- **Header:** eyebrow "Leadership", the school's name at 32px, the demo date line in the demo school. No buttons.
- **Manage links** below the panels:
  - Cycles, Pairings, People (*n*), Culture Scan, Full faculty map;
  - Pairings loses its "(*k* waiting)".
- **Removed:** the tile strip, `?tile`/`?dept` rendering and the circle graph. Delete `TileStrip`, `Tile1View`'s
  graph and chips, and `lead-tiles.ts`' tile models if nothing else imports them (`tile1`-`tile4`, `pickOpenTile`,
  `parseTile`, `parseDept`, `departmentFocus`), with their tests. Keep and reuse the pure pieces (pace, mixing, scan
  windows, wave comparison, and `tile5`'s headline, which the Culture Scan status line uses) and their tests.

### Plan

The Dec 22 board. Top to bottom:

1. **Heading:** "Before *next cycle*", or "Before the next cycle". Under it: "Set up the next cycle, then decide who
   should work with whom. Pairing suggestions go to Approvals."
2. **Next cycle card:**
   - Eyebrow "Next cycle".
   - With no cycle starting after today: "The next cycle isn't set up yet", "Set its dates and a priority. Then
     teachers can suggest a partner, and each suggestion comes to Approvals.", and the button "Set up the next cycle"
     (to `/admin/cycles`).
   - With one (the earliest with `starts_at` after today): its name, its dates and its priority, "Cycles" (to
     `/admin/cycles`), "Teachers paired *k* of *n*" with a bar (distinct teachers in its approved pairings, of the
     school's teachers), and "*r* more teachers suggested a partner · Review in Approvals" ("1 more teacher
     suggested a partner") when *r* distinct requesters of its pending pairings aren't paired in it yet.
3. **Not in any pairing yet** (heading with the count in amber):
   - With no next cycle: the teachers in no approved pairing of any cycle (as `/admin/pairings` computes it), by
     name and department in three columns, sorted by department, then last name. Under the heading: "None of them
     has ever been paired. Pairing them is the most direct way to raise the share who took part (*x*% in *latest
     ended cycle*)." Leave out the second sentence when that share is hidden or there is no ended cycle.
   - With a next cycle, the heading is "Not paired for *next cycle* yet": the teachers not in an approved pairing
     of it. Show names when there are 12 or fewer; otherwise counts by department ("*n* of *t*") and "See their
     names" (to `/admin/pairings`). Under the heading: "By department. *k* of them have never been paired; *j* of
     those have now suggested a partner." (each clause left out at 0).
   - With nobody left: "Every teacher is paired."
4. **Who should work with whom next?**
   - Under the heading: "How many pairs each two departments have had, over every cycle so far. A dashed square:
     those two departments have never been paired."
   - Tile1B's lower-triangle grid: departments as rows (with their teacher count in grey) and columns (short
     names: the department's initials, or its first four letters when it is one word, upper case; the full name is
     the column's `title`). Each cell is the count of cross-department pairs over every cycle, shaded by count; never-paired
     cells are dashed amber. A legend sits under it.
   - On the right, "Never paired *n*", "Each listed once, under the department missing the most.": each
     never-paired pair of departments once, under whichever of the two has more never-paired partners (a tie goes
     to the first by name). Groups sort by how many they list, then by name.
   - The data is tile 1's (`departmentMixing`). No clicks, so no reloads. Each cell has a `title`.
   - Tile 1's fallback stays: when fewer than 2 departments have teachers, or more than half the teachers have none,
     say that mixing shows once departments are set.
5. **From different departments, pairs by cycle:** "*x* of *y*" with a bar, for up to the last three cycles.
6. **A link:** "See every pair on the Pairings screen".

### This cycle

The cycle is `cyclePhase()`'s running cycle, else the latest ended one. With neither: "No cycle yet", with a link to
the Plan tab.

**While the cycle runs** ("MergeRunning", minus its Waiting for you):

1. Heading "How *Name* is going", and "*dates* · week *w* of *W*".
2. **Pace**, as Tile2B, from `visit_pace()` and `evenPace`:
   - Left side: a row per month ended so far, then a "Today *date*" row, then the end row. A month's count is the
     level of the last `visit_pace()` step whose week (its Monday) falls in that month; the steps are weekly, so a
     visit in a week that starts in one month and ends in the next counts in the first.
     - A month's row shows its visits, rounded down to a multiple of 5 ("15+"), and the even pace at its last day,
       with a bar for each.
     - Today's row shows the exact count against today's even pace.
     - The end row reads "— · *pairs*" until the cycle ends.
   - Under it, "Week by week": one cell per week, filled when the count reached the next multiple of 5, month
     labels under it, and the weeks to come marked "still to come". No brackets or stretch labels.
   - Right column (PaceText's picks):
     - the headline "*v* of *p*" (the "of *p*" as a unit, below), with "pairs have logged their visit · *k* behind
       an even pace today" or "· on an even pace" (never "ahead", P10);
     - "What's left": "*p − v* pairs still to visit, about *n* weeks left" ("1 pair", "1 week");
     - the note: "Monthly counts are rounded down to a multiple of 5 (5+ means 5 to 9), so no month points to one
       pair. Today's count is exact."
3. **So far:** the four shares for this cycle as plain figures, with no bars and no comparison. Below them: "Compared
   with the cycles before once *Name* ends: a half-finished cycle against whole ones would always look behind."

**Once it has ended** (the Dec 22 board):

1. Heading "*Name* is over", and "*dates* · ended *n* days ago. What it added up to, with the two cycles before it."
   ("ended yesterday" at 1; with fewer earlier cycles, "with the cycle before it" or no second sentence.)
2. **The four share cards**, with this cycle and up to two ended before it:

   | Card | Figure | Caption |
   |---|---|---|
   | Teachers who took part | `taking_part` ÷ `teachers` (task 49) | "*a* of *n* teachers · up from / down from / same as *x*%" |
   | Pairs that logged their visit | `visit_pace().visits` ÷ `.pairs` | "*v* of *p* pairs · …" |
   | Pairs from different departments | per cycle, from the mixing data | "*x* of *y* pairs · …" |
   | Visits on the cycle's priority | `strategic_alignment()` | "*a* of *s* visits", and " · a new priority" when it differs from the cycle before |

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
   - A cycle with no approved pairs (or `teachers` 0) shows "—" for that share and no bar; never divide by zero.
   - A cycle with no priority shows "No priority set" in the priority card's list.
3. **For your district report:** "*v* visits, *t* teachers took part, *h* hours of peer learning (about *h ÷ t*
   hours each)." `t` is `taking_part` and `h` is `professional_learning_totals().hours`. Leave out any part that
   is hidden or unavailable.
4. **Pace:** the same panel, with the month rows complete and the end row "*v* · *p*, *k* short" (or "every pair").
   The right column is the headline, "pairs logged their visit. *Name* ended *date*, 1 pair short / *k* pairs
   short" (or "every pair logged their visit"), then the rounding note, ending "The total is exact." No "What's
   left" and no stretches.
5. **What teachers noticed in each other**, as tile 3 shows it today (`school_themes()`).

### Culture Scan

Tiles 4 and 5 in one view (the "Culture Scan" panel on the Dec 22 board):

1. **The open wave, when there is one:**
   - eyebrow "Wave *w* · open now", heading "*n* people have answered · *floor* needed for a report" ("1 person
     has answered"), and a full-width bar;
   - "Answers stay hidden until the wave closes. *m* links not sent yet.";
   - a "Send *m* links" button (to `/admin/survey`; "Send 1 link"); once every link is sent, "Answers stay hidden
     until the wave closes." alone and no button.
   - With no open wave: "No wave open." and a link "Start the next one on the Culture Scan screen".

   Tile 4's other states and its Needs-you sentences become this block's text: closes soon below the floor, close
   it to release, closed below the floor.
2. **Latest results:**
   - Eyebrow "Latest results"; heading tile 5's headline plus " since wave *p*" ("Structural up since wave 1"; with
     one released wave, "Wave *w*"); caption "Wave *w* · closed *date* · *n* people answered".
   - A table: dimension (with its short gloss: structural "who works with whom", relational "trust", cognitive
     "shared language", efficacy "we can do this"; kept in `lead-tabs.ts`), the wave before, this wave, and the
     change ("Up 0.51" in teal, "within noise" in grey; the words `/report` uses).
   - With one released wave: its means and "nothing to compare yet". With none: "No result yet."
3. A link: "Open the full report".

### Approvals

The Approvals panel on both boards:

1. Heading "Approvals", and "Everything waiting on you. Pairing suggestions come in before a cycle; PD hours after
   one ends."
2. **Pairing suggestions · *n* waiting**, moved from `/admin/pairings` (pending pairings of any cycle, one list):
   - Each reads "*Name* · *Dept* suggests visiting / hosting *Name* · *Dept*", with "Suggested *date* · *Cycle*",
     then "Pair them" and "Dismiss" (the existing `approvePairing` / `rejectPairing` actions and their messages).
   - The first name is the requester (`requested_by`); "suggests visiting" when they are the visitor, "suggests
     hosting" when they are the host.
   - "Suggested *date*" follows M9's rule for the demo school (a date after `DEMO_TODAY` shows as `DEMO_TODAY`), as PD
     hours' dates do.
   - Each request gets at most two tags, worked out from data the page already has, in this order:
     - one department tag: "*A* and *B* have never paired" (teal), when the departments' grid cell is empty, or
       "Same department" (grey);
     - one "*First name*'s first cycle" tag (teal), for someone in no approved pairing of any cycle: the requester
       if both qualify.
   - With none: "None waiting." When no cycle can take requests, it goes on "Teachers can suggest a partner once the
     next cycle is set up." with a "Set it up in Plan" tab link.
3. **PD hours · *t* teachers waiting** ("1 teacher waiting", "none waiting"), moved from tile 3 (task 48's data
   and actions), with "Only teachers who chose to send their hours appear here." on the right:
   - Each request shows the name, department, cycle, record count, sent date and minutes (the number in Lora 24
     with "min" as a unit, and the hours under it).
   - The records table (role, partner, visit, debrief, minutes) is **always open**, with "What *First name* sent:
     dates, times and minutes only. Never what was written."
   - The actions are "Approve *m* minutes" and "Return with a note".
   - A decision is final (`decide_pd_credit_request()` only takes a request that is still `sent`), so there is no
     Undo. After Approve: "Approved. *First name* sees it on My professional learning." After a return: "Returned
     with your note: “*note*” *First name* can change it and send again."
   - **Return**:
     - pressing "Return with a note" shows the label "What's needed? *First name* sees this note and can send
       again.", a full-width field (one line on wide screens, growing to 3 on narrow), "Return to *First name*" and
       "Cancel";
     - "Return to *First name*" stays disabled until the note has text;
     - the typed note is kept on a refusal.

     This replaces `CreditDecision.tsx`'s always-visible textarea and Return button.
   - "Decided (*n*)" stays as a short list under it. With nothing waiting and nothing decided, the section is the
     heading alone. With nothing waiting in either section, the tab still shows both headings with "none waiting".
   - Without `051` the section is left out, as today.
4. **`/admin/pairings`:**
   - Its "Waiting for you" section is replaced by one line: "*n* pairing suggestions are waiting in Approvals",
     linking to `/admin?tab=approvals` (or "No pairing suggestions waiting").
   - The pairs list and "Not in any pairing yet" stay.

### Requests into the next cycle (C14)

Today a request goes only into the school's `active` cycle (`pickActiveCycle`), refused once it has ended (C13), and
new cycles default to `upcoming`. The database doesn't look at status (`040`'s "teacher requests own pairing" checks
pending, self, school and two teachers), so this is app code only.

- **`requestCycle(cycles, today)`** in `src/lib/pairings.ts` (pure, tested): the `active` cycle chosen by
  `pickActiveCycle` if it hasn't ended; otherwise the earliest cycle with `starts_at` after today whose status is
  `upcoming` or `active`; otherwise none. `requestPairing` uses it in place of `pickActiveCycle` +
  `requestCycleRefusal`; with none, it keeps today's messages (the ended cycle's, else "no active cycle").
- **The teacher's dashboard (final design, 2026-12-15; board "C14Line"):**
  - Shown only when `requestCycle` is a cycle that hasn't started (so not the one the visit cards show).
  - One quiet section between the visit cards and the Culture Scan banner: a thin rule above and below, no card,
    body text 14px.
  - "**<Name> starts <date>.** You'd like to visit <Full name> and host <Full name>. Your school lead makes the
    pairs." With one role, "You'd like to visit Owen Perez." / "You'd like to host Hana Sato."; with none, "Anyone
    you'd like to work with?". The last sentence always stays.
  - "+ Suggest a colleague" (a text button, at least 44px tall, teal `#00695c`, weight 600) opens a form under the
    line (about 420px wide): Colleague; Who visits ("I visit their classroom" / "They visit mine"); Domain; "Send to
    your school lead". The tag isn't asked (it is the cycle's priority) unless the cycle has no priority. The form
    closes after a successful send and keeps the typed choices on a refusal.
  - No status anywhere. Only the teacher's own suggestions (`requested_by` = me) for that cycle, one per role (the
    newest), so at most two names. A dismissed one drops out.
  - The current cycle's empty visit cards keep their task-46 lines. Nothing else on the dashboard changes.
- **Script `053_suggest_pairing.sql`:** `public.suggest_pairing(p_cycle, p_colleague, p_direction, p_domain, p_tag
  default null) returns uuid`, `SECURITY DEFINER`, `authenticated` only. Only for a cycle of the caller's school with
  `starts_at` after today and status `upcoming` or `active` (the running cycle keeps today's insert); a teacher
  caller and a teacher colleague. Under an advisory lock per caller and cycle it deletes the caller's own pending
  suggestion for that role in that cycle, then inserts the new one (the tag is `p_tag`, else the cycle's priority);
  a duplicate (C4's key) is `23505` and leaves the earlier suggestion in place. Asserts its end state; safe to re-run.
  Rule 9: `reset_demo()` already rebuilds the demo's pairings from its snapshot and deletes a visitor's cycles, so it
  is not redefined. `053_verify.sql` (rolled back).
- **The request action:** for a cycle that hasn't started, `requestPairing` calls `suggest_pairing()`; before `053` is
  on the site (`PGRST202`) it falls back to the plain insert. Its refusals (`22023`, `42501`, `23505`) show as the
  function words them.
- **The lead:** nothing extra. Plan's "*r* more teachers suggested a partner" and Approvals already read pending
  pairings of any cycle; pairing them in a cycle that hasn't started works as today (`approvePairing` doesn't check
  status).
- Tests: `requestCycle` for a running active cycle, an ended active cycle with and without a next one, an upcoming
  next cycle, two upcoming (the earliest), and none; the line's sentence (both roles, one, none); one suggestion per
  role (the newest when older rows exist from before `053`).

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

  No other sizes on the page. Line heights: 1.15 at 32, 1.25 at 24, 1.3 at 17, 1.55 at 15, 1.45 at 13. Public Sans
  weights 400 and 600 only.
- **Recurring pieces:**
  - a status next to a heading ("· 3 waiting") is Public Sans 13 gray, never the heading's font;
  - a unit next to a big figure ("of 34", "min") is Public Sans 15 gray;
  - eyebrows and chart axis labels (SEP ’24, ART, OCT) are JetBrains Mono 11, weight 500, letter-spacing .12em,
    upper case; data (dates, counts) never goes in an eyebrow;
  - the tab badge is Public Sans 13 on amber, 20px tall, padding 0 8px;
  - tag chips are Public Sans 13, padding 4px 8px, fully rounded, 8 apart; teal `#e6f2f0` on `#00695c` for a reason
    to approve, `#f1ece3` on `#6b6459` otherwise;
  - panels inside a card (grey `#faf7f2` boxes, share cards, PD hours requests) are padded 16, radius 6;
  - list and table rows are padded 12 top and bottom;
  - a small heading's caption sits 4 under it, and the content 12 under the caption.
- **Color:**
  - one text gray, `#6b6459` (5.9:1 on a card), in place of `#8b8377`, `#5e574c` and `#4a443a` here;
  - one amber, `#a8430a` (not `#c8500a`), for text, dashed never-paired cells and the badge;
  - teal `#00897b` for fills and `#00695c` for text.
- **Spacing:**
  - steps of 4, 8, 12, 16, 24 and 32 only;
  - cards padded 24, radius 6;
  - inside a panel, sections are divided by a rule with 32 above it and 24 below; blocks inside a section are 24
    apart;
  - the card sits directly under the tab strip (no gap, no top border);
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
  - D12, D14, D15 and C14 to Built;
  - D13's display part noted;
  - D9 to "replaced by D12 (task 50)";
  - D10 notes the month rows;
  - C3: pending requests are approved in Approvals;
  - H7: the lead side lives in Approvals;
  - D1 and D3: where their figures now live.
- CLAUDE.md: "The leadership page" section rewritten for the tabs; the dashboard note says where a request goes (C14).

## Know about

- **The demo on Dec 22 (`DEMO_TODAY`), once task 49's `052` is on live:**
  - Opens on This cycle: "Fall 2025 is over".
  - Shares:
    - took part 89% (51 of 57 · up from 70%), bars 49 / 70 / 89;
    - logged their visit 97% (33 of 34 · down from 100%), bars 100 / 100 / 97;
    - from different departments 26% (9 of 34 · down from 100%), bars 94 / 100 / 26;
    - priority: Belonging 39%, Assessment Literacy 50%, AI Adoption 30%, "10 of 33 visits · a new priority".
  - District line: "33 visits, 51 teachers took part, 64.8 hours of peer learning (about 1.3 hours each)".
  - Pace rows: Sep "5+ · 9", Oct "15+ · 19", Nov "25+ · 28", end "33 · 34, 1 short"; filled weeks Sep 15, Oct 6,
    Oct 20, Nov 10, Nov 24, Dec 8.
  - Tabs:
    - Plan: "Next cycle not set up yet". It lists the six teachers `046` added (Maya Okafor, Ben Sullivan, Diego
      Ramos, Hana Sato, Laura Bennett, Kofi Mensah), the grid with "Never paired 12" (Technology: Arts, English,
      PE/Health, Science; World Languages: Arts, English, Learning Support, PE/Health; Arts: History; English:
      Learning Support; Learning Support: Science; PE/Health: Math), and "17 of 18, 26 of 26, 9 of 34".
    - Culture Scan: "Wave 3 open · 59 links to send"; "0 people have answered · 36 needed for a report"; "Structural
      up since wave 1", "Wave 2 · closed Nov 20 · 46 people answered", Up 0.51, the rest within noise.
    - Approvals: badge 2, "PD hours from 2 teachers"; no pairing suggestions; Grace Clark (150 min) and Liam Rivera
      (140 min) open; Priya Shah's Fall 2024 under Decided.
- **Before `052` is on live:** "Teachers who took part" uses today's count, which is the same in the demo. The page
  uses `teachers` as `completion_totals()` returns it and doesn't read `teachers_frozen`, so it works before and
  after `052`.
- **Clocks.** The lead's page uses `leadToday()` (`DEMO_TODAY` in the demo); the teacher's request uses the real
  date, as task 46 does. In the demo a next cycle for the test below must start after both (any date in 2027).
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
  - pairing suggestions (C14, once `052` and `053` are on live): as the demo lead, add an `upcoming` cycle starting
    in 2027 on `/admin/cycles`; Plan shows it as the next cycle at 0 of 57; as the demo teacher, the dashboard shows
    "*Name* starts *date*. Anyone you'd like to work with?", and a suggestion goes in (the line then names the
    colleague; a second for the same role replaces it); as the lead, it shows in Approvals with its tags and Plan
    says "1 more teacher suggested a partner"; "Pair them" (Plan's count and `/admin/pairings` follow);
  - then `reset_demo()`;
  - `/admin/pairings` shows the Approvals line;
  - at phone width, the tabs wrap to two rows, nothing overflows except the known 28px banner (O13), and every
    control is at least 44px tall;
  - the page uses only the scale's sizes: check the computed font sizes of everything inside the page's own
    container (the site header and the demo banner are shared and out of scope).
- As the demo teacher, `/admin` still sends them away.
- `docs/REQUIREMENTS.md` and CLAUDE.md updated as above, with `053` in CLAUDE.md's script list.
