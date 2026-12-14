# Task 43: the professional learning record, the lead's totals, and "Ready for PD credit"

Requirements: H2-H4 (professional learning record). Lane B, session 2, **after task 42** (same session). No script;
needs `043` on live before the browser check.

## Why

With times recorded (task 42), a teacher can see and download a clean record of their professional learning, the lead
sees the school's totals, and the demo can say plainly that Mentorful is ready for PD credit without claiming any.

## Decided (2026-12-14)

- **A record, not a certificate.** It claims no credit and names no sponsor.
- **The lead sees totals only** (D4 unchanged): no per-teacher list.
- **The note says what is ready and what a sponsor would add**, without promising credit.

## What to build

- **`/dashboard/learning`, "My professional learning"** (any signed-in teacher; session client): each submitted
  record the teacher is part of, with cycle, date, role (hosted or visited), partner, and minutes credited by
  task 42's rule; totals per cycle and per school year (`cycles.academic_year`, else from the cycle's start date,
  August to July). The school year always comes from the record's cycle, never from the record's date (Fall 2025's
  seed records are dated 2026-03-01, the Neon import). The row's date is the visit date, else the debrief date, else
  the submitted date. Records without times are listed without minutes. **"Download my record"**: a CSV (same
  conventions as `src/lib/report/csv.ts`: RFC 4180, CRLF, UTF-8 BOM, a `'` before a field starting with `=`, `+`, `-`
  or `@`) and a print-friendly view of the same table with the teacher's name and the school. Never any record text.
- **`/dashboard`:** a small card, "Professional learning: *h* hours in *2025-26*", linking to the page. The year is
  the school year of the school's current cycle (`pickCurrentCycle`, task 31), not today's: today is in 2026-27 and
  the demo's records are in 2024-25 and 2025-26, so "this year" would read 0. With no current cycle, the card just
  links to the page.
- **`/admin`:** a "Professional learning" card for the selected cycle (task 30's picker): records, teacher-hours and
  teachers taking part from `professional_learning_totals()`; values under 5 read "fewer than 5".
- **"Ready for PD credit" note**, on the teacher's page and the lead's card, with a small four-step strip (the last two
  steps marked "with your district"):

  > **Ready for PD credit.** Mentorful records the dates and times that districts and state-approved sponsors need to
  > award professional development hours. When your district approves Mentorful cycles for credit, these records can
  > go straight to them, with no extra work for teachers.
  >
  > Teacher records the visit → Mentorful keeps the times → Sponsor approves → Certificate

- Pure, tested helpers for the totals and the school year; CSS as its own block.
- **Docs:** H2-H4 Built.

## Know about

- The demo teacher (Priya Shah) has records in all three cycles, each with sample times after `043`: Fall 2024,
  visitor (Hannah King hosts; visit and debrief); Spring 2025, host (Ethan Johnson visits; debrief only); Fall 2025,
  visitor (Grace Clark hosts, record `…0201`; her other Fall 2025 pairing, hosting Jack Martin, has no record). So
  2024-25 holds two records and 2025-26 one.
- Rule 9: nothing new is written.

## Not in this task

- A sponsor, approval, partner confirmation, an evaluation, certificates (H6, not planned).

## Done when

- Lint, `npm test`, `npm run build` pass.
- Browser, against live after `043`: as the demo teacher, the page lists her records with minutes and year totals, and
  the CSV opens in a spreadsheet; as the demo lead, `/admin`'s card shows totals that change with the cycle picker.
