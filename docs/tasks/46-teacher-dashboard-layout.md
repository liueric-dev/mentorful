# Task 46: the teacher dashboard, organised around the cycle's two visits

Requirements: T7 (new), T1, T4 and T5 (changed), C3 (where a request is made), C13 (a cycle's end by its dates). Lane D,
session 1. Script `047`.

## Why

`/dashboard` grew one card per task (31, 16, 33, 41, 43) on top of the four Nick built, so it is a stack of nine
cards of equal weight in build order. Read as the demo teacher (Priya Shah), 2026-12-14:

- The cycle status card's three boxes in a row (Hosted, Visited, Debrief written) read as a timeline, and no tick says
  which colleague it is about. "Visited: Done" comes from Grace's record and "Debrief written: Not yet" sits beside a
  debrief that exists, so the card is confusing in the demo.
- The colleagues Priya works with are split over two cards ("Your co-mentors" and "Pairing requests").
- Every journal entry is fully open (eight labelled rows), so three entries push the school cards to the bottom.
- Her name shows twice; the things a teacher can do (log a visit, ask for a pairing, open the survey) are scattered.

Mockups: https://claude.ai/artifact/NsTD5HcHUBz43YMpymsaM3. **The page to build is the board "Teacher dashboard · A2,
corrected to the data"** on the canvas page "The picks, corrected". The page "Data pass: every state" has the board
"Teacher dashboard: visit cards and PD credit in every state" for the states the demo doesn't show. The board's
learning card PD list belongs to task 48, not this task.

## Decided (2026-12-14, by the developer, from the mockups and a data pass)

- **Layout A**: a main column (your visits, the Culture Scan banner, the journal) and a sidebar (about you,
  professional learning, your school). The sidebar stacks under the main column on a narrow screen. Your name shows
  once, in the page header. Same palette and fonts as today.
- **The top section is A2's: one card per visit**, "You visit" cards first, then "You host". Each visit has two
  steps inside its card, the visit and then its debrief.
- **A visit is done when its pairing has a submitted record** (whoever wrote it). That is C5's hosted / visited rule
  (`cycleStatus`, script `029`), so the count needs no new data. The heading says "*N* of *M* visits done", M being
  the teacher's approved pairings in the cycle. **The teacher's page no longer shows "Debrief written"** (the
  author-based flag); C5's three flags and `/admin` are unchanged. The Visit *step* ticks when any record of the
  pairing has a visit date, so a draft with times can tick it while the count still waits for the submit. That is
  intended: the step says what happened, the count says what is recorded.
- **A cycle has ended when its end date is before today** (C13), whatever its `status` says. Leads can't change a
  cycle's status after creating it, so status goes stale: the demo's Fall 2025 still says `active` though it ended
  2025-12-20.
- **Either partner can log the visit.** The database lets the host or the visitor write the record; Grace (the host)
  wrote Priya's Fall 2025 one. So every card with no record offers "Log this visit", and no copy says only one of them
  writes it.
- **The debrief step shows the debrief's own date** (`activity_times.debrief_date`), with "Submitted *date* by
  *First name*" (or "by you") in small type under it.
- **Times matter for PD hours** (H5; task 48 sends them for credit), and only the record's author can write them,
  only while it is a draft. So a draft says so, and a submitted record without times says it adds no hours. A
  warning, never a block (H1 keeps times optional).
- **Pairing requests move into the visit section.** With no approved "you visit" pairing in the cycle, an empty "You
  visit" card offers "Ask to visit a colleague"; likewise "You host" with "Ask a colleague to visit you". A pending
  request shows on that card ("Waiting for your school lead", and who asked); a rejected one shows "Not approved"
  **and still offers the form**. With several, the pending one shows, else the newest. The separate Pairing requests
  section goes. Requests still go into the active cycle (C3 unchanged). The form shows only while the card's cycle
  is the active cycle (`pickActiveCycle`) and has not ended.
- **Each card has "Email *First name*"**, a `mailto:` link to that partner's school email. Decided by the developer:
  coworkers have each other's work email anyway, so a teacher may see **the email address of the people they are
  paired with, and nothing more** (T5 changed for this one field). No date proposals and no chat.
- **The journal's entries are collapsed** to one line and open on click.
- Not in this task: the PD credit list on the learning card (task 48), the darker grey text (O12), anything on
  `/admin`, scheduling or messaging.

## What to build

- **`scripts/047_partner_emails.sql`**, one transaction: `public.my_partner_emails()` returning
  `table (profile_id uuid, email text)`, `SECURITY DEFINER`, `stable`, `set search_path = ''`, `authenticated` only
  (revoked from `public` and `anon`). Rows: for each **approved** pairing in `my_school_id()` where
  `my_profile_id()` is host or visitor, the other person's id and `lower(email)` (skip a null email); distinct. Any
  cycle. A pending or rejected pairing gives nothing; a caller with no profile gets no rows. Changes no table,
  policy or grant. Assert the end state (privileges, `prosecdef`, `stable`, no overloads, `anon` nothing); safe to
  re-run; `notify pgrst, 'reload schema'`.
- **`scripts/047_verify.sql`** (rolled back; calls `reset_demo()` first): as the demo teacher, exactly the partners
  of her approved pairings in all three cycles (Jack Martin, Grace Clark, Ethan Johnson, Hannah King) with their
  emails; after she requests a pairing with someone else, that person is not in the list; as the demo lead (no
  pairings), no rows; as `anon`, `42501`; a teacher of another school sees none of the demo school.
- **`scripts/local-db.sh`:** add `047` to `APPLIED` and `VERIFY`. `privacy_verify.sql` must still pass (P12: `anon`
  gains nothing).
- **`src/lib/cycles.ts`:** `cycleHasEnded(cycle, today)`: true when `ends_at` is set and before `today` (a UTC
  `YYYY-MM-DD`, as the rest of the app). Tested. Task 47 builds the lead's phase rules on the same comparison.
- **`src/lib/visit-cards.ts`** (pure, tested): from the reader's id, the current cycle, today, the reader's pairings
  (any status, with who requested each), the records they can read and those records' times, the cards in order:
  - role (`visit` / `host`), pairing id, partner id, domain;
  - the visit step: done when a record of the pairing has a visit date, or a submitted record exists; date = the
    earliest visit date, if any;
  - the debrief step: `none`; `draft` with its author; or `submitted` with the earliest submitted record's debrief
    date (if it has times), its `submitted_at` and its author;
  - the times note: `add-times` (the reader wrote a draft with no complete times), `partner-adds-times` (the
    partner's draft has none), `no-times` (submitted without times), or none;
  - the actions: `log` when the pairing has no record at all; `read` (the journal entry id) when submitted;
  - the request state for an empty role: `none`, `pending` (asked by the reader or the partner), `rejected`; and
    whether the form is offered (the card's cycle is the active cycle and has not ended);
  - the count (done, total) and whether the cycle has ended.

  Only the current cycle's pairings make cards; approved ones are cards, pending and rejected ones only fill an empty
  role. `src/lib/cycle-status.ts` and `CycleStatusCard.tsx` are removed if nothing else imports them (today only the
  dashboard does), with their test.
- **`src/app/dashboard/VisitCards.tsx`** (server component): the section heading, then the cards.
  - Heading: "Fall 2025 · 1 of 2 visits done" while the cycle runs; "Fall 2025 ended Dec 20 · 1 of 2 visits done"
    once it has ended; the cycle's dates on the right.
  - A card: label "You visit" / "You host" (mono), the partner's name, department and the pairing's domain, and
    today's insight line (shared strengths, archetype contrast) in smaller type.
  - Its two steps, each with a filled or empty mark and a date on the right: "Visit" (the visit date) and "Debrief"
    (the debrief date; with a draft: "Debrief: draft by *name*" or "by you"; submitted without times: "Debrief
    submitted" with the submit date). Under a submitted debrief, small: "Submitted *Oct 21* by *Grace*" (or "by you").
  - With no record: "Either of you can log it after the visit."
  - Times notes: `add-times`: "Add the visit and debrief times before you submit. Without them this visit adds no PD
    hours, for you or for *First name*."; `partner-adds-times`: "Only *First name* can add the times, and only until
    they submit."; `no-times`: "No times were logged, so this visit adds no PD hours."
  - Actions: "Log this visit" (`log`), "Read the debrief" (`read`, a link to `#log-<id>`, which opens the entry),
    "Email *First name*".
  - An empty role: the request state ("Waiting for your school lead · you asked" / "· *First name* asked", or "Not
    approved"), and when the form is offered, "Ask to visit a colleague" / "Ask a colleague to visit you", which
    opens `PairingRequestForm` with the direction set to match. When it isn't offered: no active cycle,
    `NO_ACTIVE_CYCLE`'s message; the cycle has ended, "*Fall 2025* has ended. Requests open when your school lead
    starts the next cycle."
  - With no current cycle at all the section says "Your school has no cycle yet." (as today). A school lead sees
    "School leads aren't paired." and no cards (task 37's line; their past pairings stay in the journal).
- **Email:** the page calls `my_partner_emails()` on the session client. A partner with no address, or an error
  (say, before `047` is on live), shows no Email button. **In the demo school (`DEMO_SCHOOL_ID`) the button opens no
  mail**: clicking it shows "In the demo, colleagues' addresses are samples, so no email opens." The seed's addresses
  are at `demo.mentorful.co`, the original deployment's domain, not ours.
- **"Log this visit"** links to `/dashboard?log=<pairing id>#log`. The page passes that id to `LogConversationForm`
  only if it is one of its `pairOptions`; the form then opens with that pairing chosen (its domain and tag follow, as
  for any pairing change). Anything else is ignored. The log form's submit shows the `add-times` warning when the
  times are left empty (it still submits).
- **The journal** (`ConversationJournal.tsx`): each entry is a `<details>` with `id="log-<id>"`; the `<summary>` is
  one line (date; "You observed *name*" / "*name* observed you"; the cycle's name; the domain chip; "Draft" when it
  is one). A draft the reader wrote is open by default, so Edit and Submit stay one click away. Opening an entry shows
  today's fields unchanged. A link to `#log-<id>` opens that entry (a few lines of client code, or `:target`).
  "Log a conversation" and the privacy line stay at the top of the journal.
- **The Culture Scan card** becomes a banner in the main column, shown only while the school has an open survey (it
  keeps `CultureScanCard`'s logic: the sample link in the demo, the "completed" state from `localStorage`), with
  "Your school lead emails you a link". No open survey: nothing.
- **The sidebar:**
  - "About you" (strength chips, teaching style with its tagline, archetype, the quote with no header, as today).
  - The professional learning card (`LearningCard`, restyled): "*h* hours in *year*", or "No hours yet in *year*"
    at zero; the link to the record. Task 48 adds its PD credit list.
  - "Your school": the released Culture Scan means and this cycle's themes in one card, compact. Hidden only when
    neither exists; themes under 5 records still show their "fewer than 5" line. When a survey newer than the
    released one has closed without reaching the floor (the page can read the school's surveys), one line: "Wave
    *n* closed without enough answers for a result."
- **`page.tsx`:** the header (eyebrow, the name, "Department · *Cycle* runs *dates*", or "ran" once ended), then the
  two columns. The separate co-mentors card, cycle status card and `<PairingRequests />` section go.
- **CSS:** its own block in `globals.css` (Edit tool, never `cat >>`), using the existing variables. Buttons and
  links that act are at least 44px tall.
- **Docs:** REQUIREMENTS: T7 to Built; T1 (the teacher sees each visit, not three flags), T4 (co-mentors are the visit
  cards), T5 (partners' email) and C13 (the teacher's side) updated; C3 notes the request is made from the visit
  section. CLAUDE.md: `047` in the script list (**WRITTEN, NOT YET APPLIED**) and the dashboard bullet in
  "Survey-taking flow" (component names).

## Know about

- **The demo teacher**, from the data (today's real date is after Fall 2025's end, so the cycle reads as ended):
  - Header "Science · Fall 2025 ran Sep 1 – Dec 20, 2025"; heading "Fall 2025 ended Dec 20 · 1 of 2 visits done".
  - "You visit Grace Clark" (Science, Communication): Visit Oct 16, Debrief Oct 17, "Submitted Oct 21 by Grace",
    "Read the debrief", Email.
  - "You host Jack Martin" (Science, Classroom Culture): both steps empty, "Either of you can log it after the
    visit.", "Log this visit", Email.
  - No empty cards, so no request form shows for her. Her earlier cycles' pairings make no cards (they stay in the
    journal). In the demo, then, a visitor can't make a pairing request from this page; that's accepted.
- Records can be more than one per pairing (nothing limits it); the earliest dates win.
- `pickCurrentCycle` (the cards) and `pickActiveCycle` (requests) can name different cycles when two are active;
  the form shows only when they are the same cycle.
- A `draft` survey counts as open (`023`), so the banner would show for one; only a hand-made survey is a draft.
- `faculty_directory` still has no email; only `047`'s function gives one, and only for partners.
- Rule 9: `047` adds no table and no visitor write, so `reset_demo()` is unaffected.
- The page must work before `047` is on live (no Email buttons) so the code can merge first.
- `PairingRequests.tsx` reads cycles, colleagues and requests itself; move what the empty cards need into the page
  or the new component rather than reading twice.
- Task 47 (Lane C) runs beside this one and adds `src/lib/cycle-phase.ts`; this task only adds `cycleHasEnded` to
  `src/lib/cycles.ts`. Task 48 later adds to `LearningCard` and `/dashboard/learning`.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55431` pass.
- Browser, against live after `047`, as the demo teacher: the page matches the demo above and the corrected board;
  the sidebar has About you, 1.3 hours in 2025-26 and Your school; journal entries are one line each and open on
  click; "Read the debrief" opens Grace's entry; "Log this visit" on Jack's card opens the log form with that pairing
  chosen; the Email button shows the demo note. At phone width the sidebar sits below and nothing overflows. As the
  demo lead, `/dashboard` says leads aren't paired.
- The empty-card, request, draft and times states are covered by `visit-cards` tests; in the browser, if the
  coordinator rejects or removes one of the demo teacher's pairings on a throwaway database or live (then
  `reset_demo()`), the empty card shows its message.
- `docs/REQUIREMENTS.md` and CLAUDE.md updated as above.
