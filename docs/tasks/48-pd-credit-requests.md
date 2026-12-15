# Task 48: a teacher sends a finished cycle's hours to the school lead, who approves or returns them

Requirements: H7 (new), P19 (new); D4, H2, H3, H4 and T6 (changed). Wave 8, after tasks 46 and 47 have merged. Script
`051`.

## Why

H2 gives each teacher a record of their peer learning, and H4 says the record is ready for PD credit. Nothing lets
the school confirm the hours, the step a district or sponsor asks for first. On 2026-12-14 the developer decided:
- a school lead should confirm the hours;
- the teacher asks, so a request is named and deliberate, not anonymous;
- the privacy rules are loosened for it, because the feature is worth more than keeping the lead from seeing a
  teacher's hours.

Sending is not automatic when a record is submitted. If it were, the lead would see every teacher's activity, which
is the per-teacher list D4 forbids.

Mockups: https://claude.ai/artifact/NsTD5HcHUBz43YMpymsaM3, page "The picks, corrected":
- **"My professional learning · review and send"** (interactive: Review and send, Sent with Withdraw, and preview
  buttons for Approved and Returned);
- the PD credit list on the learning card of **"Teacher dashboard · A2, corrected to the data"**;
- the credit requests on tile 3 of **"Leadership page · Alt 2, corrected to the data"**.

The board "Teacher dashboard: visit cards and PD credit in every state" (page "Data pass: every state") has the
states the demo doesn't show.

## Decided (2026-12-14, by the developer)

- **One request per send, for one cycle, made by the teacher.** It covers every one of their submitted records in that
  cycle that earns minutes (H5) and is not already in a sent or approved request. That one rule covers the first send,
  sending again after a return, and adding a record that arrived after approval.
- **Only an ended cycle can be sent:** its `ends_at` is before today (C13), or, with no end date, its status is
  `complete`.
- **The request keeps a copy of what was sent**: for each record, the role, the partner, the visit's and debrief's
  date and times, and the minutes. It never holds what either person wrote, the domain or any tag. Records with 0
  minutes are left out, so a record without times is not disclosed.
  - The copy, not a live read, is what the lead sees, because the lead can't read `activity_times` (pair-only). The
    copy is the consent boundary.
  - An approval stands for a fixed list. A later rule change, a renamed person or a deleted pairing doesn't move it.
- **The lead sees only requests that were sent (D4 loosened).** The lead learns nothing about who didn't ask: no list
  of teachers with or without hours, and no "not sent" count.
- **The partner is named without asking them (P19).** A request tells the lead that Grace hosted Priya in Fall 2025.
  The pairing is already visible to the lead on the map and on `/admin/pairings`; the times are new. Accepted. The
  review step says so to the sender.
- **The teacher can withdraw a request while it is sent.** Withdrawing deletes it; the lead may already have seen it.
- **The lead approves, or returns with a note** (required, up to 500 characters). Approving takes no note. Only a sent
  request can be decided, and a lead never decides their own (leads aren't paired, so this only guards).
- **A returned request can be sent again unchanged, or with records added.** A submitted record and its times can't
  be edited by anyone (`017`, `043`), so the copy says so.
- **The words promise no credit (H4, T6):** "Your school lead confirms the hours. Your district or sponsor decides the
  credit." A lead's approval is not a sponsor's (H6 stays not planned).
- **Demo baseline:**
  - **Priya Shah:**
    - Fall 2024 approved by Morgan Reyes (not the demo lead, as in `041`);
    - Spring 2025 not sent;
    - Fall 2025 not sent and sendable, because it ended Dec 20, 2025.
  - **Grace Clark and Liam Rivera** each sent Fall 2025 on Dec 21, 2025, so the demo lead has two requests waiting.
  - The nightly reset puts all of it back (rule 9).

## What to build

### `scripts/051_pd_credit_requests.sql`

One transaction. Apply on live right after a `reset_demo()`.

**Preflight:**
- `046`'s seed state: 3 cycles / 78 pairings / 77 records, 59 profiles, public equal to the snapshot;
- `050`'s submission dates in place;
- `reset_demo()`'s current source hashing to what `043` left it. Record the md5 from the throwaway database built from
  the scripts, and check that live's matches before applying.

**Table `public.pd_credit_requests`:**
- Identity and scope:
  - `id uuid` primary key, default `gen_random_uuid()`;
  - `school_id` references `schools`;
  - `cycle_id` references `cycles` **on delete restrict** (deleting a cycle can't quietly remove an approved
    request);
  - `teacher_id` references `profiles` on delete cascade.
- Status:
  - `status text` CHECK in (`sent`, `approved`, `returned`);
  - `sent_at timestamptz not null default now()`.
- Frozen at sending:
  - `cycle_name text`, `academic_year text` (null allowed);
  - `teacher_name text`, `department text` (null allowed);
  - `minutes integer` CHECK `> 0`;
  - `records jsonb`, a non-empty array, CHECKed.
- Decision:
  - `decided_by uuid` references `profiles` on delete set null;
  - `decided_by_name text`, `decided_at timestamptz`;
  - `note text` (CHECK 1-500 characters).
- CHECKs on the decision:
  - sent ⇔ `decided_at` and `decided_by_name` null;
  - `note` is set exactly when returned.
- At most one `sent` request per teacher and cycle (a partial unique index).

**`records` entries:**
- `log_id`;
- `role` (`visited` / `hosted`);
- `partner_id`, `partner_name`;
- `visit_date`, `visit_start`, `visit_end`, `debrief_date`, `debrief_start`, `debrief_end` (strings or null);
- `minutes`.

Ordered by visit date, then debrief date, then `log_id`.

**RLS, on and FORCE:**
- "teacher reads own requests": `teacher_id = my_profile_id()`;
- "lead reads school's requests": `is_school_admin() and school_id = my_school_id()`;
- both for `authenticated`, with no write policies.

**Grants:**
- `authenticated`: SELECT only;
- `service_role`: SELECT and DELETE;
- `anon`: nothing (P12's catalogue check holds).

**Functions**, all `SECURITY DEFINER`, `set search_path = ''`, `authenticated` only, with no overloads:
- **`send_pd_credit_request(p_cycle uuid)` → uuid.**
  - `42501` unless the caller has a profile in the cycle's school (a missing cycle: the same).
  - `22023` "*Cycle* hasn't ended yet." unless it has ended by the rule above (`current_date`).
  - Takes `pg_advisory_xact_lock` per teacher.
  - Gathers the caller's submitted records of the cycle (host or visitor of an approved pairing). Minutes come by H5
    from `activity_times`, as `043`'s `professional_learning_totals()` does. It keeps those with minutes > 0 whose
    `log_id` is in none of the caller's `sent` or `approved` requests.
  - `22023` "There are no new hours to send for *Cycle*." when none are left.
  - `23505` when the caller already has a sent request for the cycle (they withdraw it first).
  - Inserts the row with the frozen names and returns its id.
- **`withdraw_pd_credit_request(p_request uuid)` → void.**
  - `42501` unless it is the caller's own;
  - `22023` unless it is `sent`;
  - deletes it.
- **`decide_pd_credit_request(p_request uuid, p_decision text, p_note text default null)` → void.**
  - `42501` unless `is_school_admin()` and the request is of `my_school_id()`;
  - `42501` "You can't decide your own request." for the caller's own;
  - `22023` unless it is `sent`;
  - `22023` for a decision other than `approve` / `return`;
  - `22023` for a return without a note (trimmed, 1-500), or an approval with one.
  - Sets the status, `decided_by` (`my_profile_id()`), `decided_by_name`, `decided_at = now()` and `note`.

**Demo, rule 9:**
- Table `demo_baseline.pd_credit_requests`, the same columns, `service_role` SELECT only.
- Baseline rows, in public and the snapshot. Fixed ids `d3300000-0051-4000-8000-00000000000N`; `records` built by
  the same code path as the function (a private helper both call):
  1. Priya Shah, Fall 2024: approved by Morgan Reyes. Sent 2025-01-06 16:00 UTC, decided 2025-01-08 15:00 UTC.
     65 minutes, 1 record: visited Hannah King.
  2. Grace Clark, Fall 2025: sent 2025-12-21 16:00 UTC. 150 minutes, 3 records:
     - visited Owen Perez, 70;
     - hosted Priya Shah, 35;
     - hosted Wyatt Lewis, 45.
  3. Liam Rivera, Fall 2025: sent 2025-12-21 17:00 UTC. 140 minutes, 2 records:
     - hosted Mia Kim, 40;
     - visited Ava Patel, 100.
- **Redefine `reset_demo()`** as its current body plus a step **before** cycles, pairings and records are deleted:
  delete the demo school's requests, then insert `demo_baseline.pd_credit_requests` back. It returns
  `pd_requests_deleted` (the deleted rows not in the baseline, or changed from it). Assert the new source, with this
  block taken out, hashes to the md5 the preflight read.
- Preflight for the rows: none in public (they are added), or exactly the baseline in both places (nothing written).

**Asserts its end state:**
- the CHECKs, by behaviour;
- the policies, grants, `prosecdef`, volatility, no overloads;
- the three demo rows' minutes;
- the reset's hash.

Safe to re-run. Ends with `notify pgrst, 'reload schema'`.

### `scripts/051_verify.sql`

Rolled back; calls `reset_demo()` first.
- **As Priya:**
  - sends Fall 2025: one record, 75 minutes;
  - is refused Spring 2025 when its end date is moved past today;
  - is refused Fall 2025 again while sent (`23505`);
  - withdraws it and sends again;
  - is refused Fall 2024: no new hours.
- **As Imani (the demo lead):**
  - reads Grace's and Liam's requests;
  - returns Grace's with a note, and is refused a return without one;
  - approves Liam's, and is refused deciding it twice.
- **Back as Grace:** she resends Fall 2025. It covers all three records again, since none is in a sent or approved
  request.
- **Refusals:**
  - Priya reads no other teacher's request;
  - a teacher can't decide;
  - `anon` gets `42501` on all three functions and reads nothing;
  - no role can insert, update or delete directly.
- **Rules:**
  - a record with 0 minutes is never in `records`;
  - deleting a cycle with a request is refused (`23503`).
- **The reset:** after it, the three baseline rows are back exactly and `pd_requests_deleted` counts the rest.

Also:
- Add `051` to `scripts/local-db.sh` (`APPLIED`, `VERIFY`).
- `privacy_verify.sql` passes with the new table in its P12 catalogue (`anon` holds nothing on it).
- `021_verify`, `035_verify` and `043_verify` pass, or are updated for the reset's new return key; say so in the
  commit.

### The teacher's side

- **`src/lib/pd-credit.ts`** (pure, tested): per cycle with minutes, the status a teacher sees. Inputs are the
  record's rows per cycle (from `load.ts`) and the teacher's requests. Statuses:
  - "Cycle still running";
  - "Not sent" with *m* minutes ready;
  - "Sent *date*";
  - "Approved by *name* on *date*", plus "*k* more record(s), *m* minutes, not sent yet" when records were added
    after;
  - "Returned by *name* on *date*", with the note;
  - "No hours to send": records, but 0 minutes.

  It also gives the review list: what `send_pd_credit_request` would send, worked out the same way and shown before
  sending. The function computes its own and is the authority. A test checks the two agree on the demo.
- **`/dashboard/learning`** (H2, changed):
  - The table is grouped by cycle, each with its status chip and line, as on the board.
  - "Review and send for PD credit" (`?review=<cycle id>#cycle-<id>`, server-rendered) opens a panel with:
    - "Send for PD credit · *Cycle* · *m* minutes";
    - "Your school lead(s), *names* (from `faculty_directory`, `role = 'admin'`), will see exactly this:";
    - the rows and the total ("75 minutes (1.3 hours)");
    - "Never what either of you wrote, the domain or the tags.";
    - "Your lead will also see that *Grace Clark* hosted you this cycle." (each partner, by role);
    - "Your school lead confirms the hours. Your district or sponsor decides the credit.";
    - **Send to my school lead** (a form posting a server action) and Cancel (back to the page).
  - Sent: "Sent to your school lead on *date*. Waiting for a decision." with **Withdraw**.
  - Approved: "Approved by *name* on *date*. Your district or sponsor decides the credit itself."
  - Returned: "Returned by *name* on *date*:" with the note in quotes, and **Review and send again**.
  - Each function's refusal maps to its message; a refusal keeps the panel open.
  - `PdCreditNote`'s strip becomes the four steps:
    1. log each visit with its times;
    2. when a cycle ends, send its hours to your school lead;
    3. your lead confirms them;
    4. your district or sponsor decides the credit.

  The CSV and the print view are unchanged.
- **The learning card on `/dashboard`** (task 46's `LearningCard`):
  - Under the hours, a "PD credit" list, one line per cycle with minutes, newest first, open for the newest:
    "*Cycle* · *m* min · *n* record(s)", the chip, and the status line.
  - "Review and send →" goes to the review panel. "Your full record →" goes to `/dashboard/learning`.
  - The note under it: "Your school lead confirms the hours. Your district or sponsor decides the credit."
- **Server actions** in `src/app/dashboard/learning/actions.ts`: `sendCreditRequest(cycleId)` and
  `withdrawCreditRequest(id)`, on the session client, revalidating `/dashboard` and `/dashboard/learning`. The
  functions refuse what isn't allowed, so the actions add no checks of their own.

### The lead's side (tile 3, from task 47)

- Tile 3's Needs you, when the school has sent requests (any cycle): "*n* credit request(s)". With task 47's opening
  rule, the demo then opens on tile 3.
- In tile 3's view, above the cycle figures: "*n* credit requests waiting" and "Only teachers who chose to send their
  hours appear here."
- One `<details>` per sent request, oldest first. The summary row: "*Name* · *department*", "*Cycle* · *n* records ·
  *m* min (*h* h)", "sent *date*". Opened, it shows:
  - "What *First name* sent: dates, times and minutes only. Never what was written.";
  - the rows (role, partner, visit, debrief, minutes);
  - **Approve**;
  - **Return**, with a required note field (500 characters).
- Both are forms posting server actions in `src/app/admin/actions.ts` (or the file task 47 leaves for tile actions):
  `decideCreditRequest(id, decision, note)`.
- Below the waiting ones, a closed `<details>`, "Decided (*n*)": approved and returned requests, newest first, each
  with its decision, date and who decided. This is the list the lead gives the district.
- Nothing about teachers who haven't sent.
- **Not set up yet:** before `051` is on live, tile 3 shows no request section and no tag.

### Docs

- **REQUIREMENTS:** H7 and P19 to Built; D4, H2, H3, H4 and T6 updated.
- **CLAUDE.md:**
  - `051` in the script list (**WRITTEN, NOT YET APPLIED**), with "redefines `reset_demo()`; do not re-run `043`
    after it";
  - the learning page and tile 3 descriptions.

## Know about

- **The demo after the reset:**
  - **Priya**, as the demo teacher:
    - the card lists Fall 2025 (75 min, 1 record, Not sent, "Fall 2025 has ended. Send your hours to your school lead
      when you're ready."), Spring 2025 (25 min, Not sent) and Fall 2024 (65 min, Approved by Morgan Reyes);
    - `/dashboard/learning` matches the board.
  - **The demo lead:** tile 3 has Needs you "2 credit requests", and the page opens on it. Grace's is 150 minutes over
    3 records; Liam's is 140 over 2. Decided (1): Priya's Fall 2024.
  - A visitor can send as Priya, switch to the demo lead and approve or return it. The reset undoes both.
- **Subtraction.** A lead can set the sent requests against tile 3's "teachers taking part" or the pairs list. Most
  teachers won't send, so this names no one who didn't. Accepted with the feature; tile 3 shows `taking_part` with
  `037`'s hiding (task 47).
- **Returned with nothing fixable.** If the times are wrong, a returned request can't be corrected, because submitted
  records are locked. The return note is how the lead says what the district needs (for example, a second visit). A
  way to correct a submitted record's times is not in this task.
- **A lead never sends.** Leads aren't paired (C11), so they have no records. If someone with records is later made a
  lead, they can still send; another lead decides it.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55431` pass.
- Browser, against live after `051`:
  - **As the demo teacher:** the card and the page match the demo above. Send Fall 2025, see Sent, withdraw it, send
    it again.
  - **As the demo lead:** tile 3 opens with 3 requests (Priya's, Grace's, Liam's). Return Priya's with a note,
    approve Grace's, and see Decided update.
  - **As the demo teacher again:** Returned with the note, and Review and send again works.
  - At phone width nothing overflows.
  - End with `reset_demo()`, and check the three baseline rows are back.
- `docs/REQUIREMENTS.md` and CLAUDE.md updated as above.
