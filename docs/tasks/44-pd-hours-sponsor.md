# Task 44: PD hours, the sponsor's review, certificate and export

Requirements: H5-H8 (PD hours). Lane C, session 3. Script `044`. **Starts once task 42 is merged** (it needs `043`'s
tables locally); `043` on live before `044`.

## Why

A person at the sponsor approves or returns each claim; an approval issues the certificate; the sponsor keeps a roster.
This is the step software can't do for them: the screen supports it.

## Decided (2026-12-14)

- **The coordinator is a role at the sponsor** (`pd_coordinators`), not the school lead. In a real deployment it is a
  district PD coordinator, not the principal (who evaluates the teachers). **In the demo the demo lead acts as the
  coordinator**, labelled "Acting as Sandbox Unified School District's PD coordinator". Leads who are not coordinators
  see nothing here; D4 (no per-teacher completion roster for leads) is unchanged.
- **Approval is a person's decision**: no certificate is issued without it.
- **A certificate is frozen at approval** (names, numbers, hours as printed) and is a printable page; the demo
  sponsor's says **"Sample: not valid for license renewal"** across it.
- **Export:** one generic CSV of approved claims. No per-state formats yet.

## What to build

- **`scripts/044_pd_review.sql`**, functions `SECURITY DEFINER`, `authenticated` only, `42501` unless the caller is a
  coordinator of the activity's sponsor (the certificate one also lets the claimant read their own):
  - `pd_review_queue()`: the caller's sponsors' claims: teacher name, school, activity, cycle, role, sessions, hours,
    plan, partner confirmed or not, status, submitted and decided dates, return reason. Never debrief text.
  - `pd_decide_claim(p_claim, p_approve boolean, p_reason text)`: only a `submitted` claim; approve sets
    `approved`, `decided_by`, `decided_at` and inserts the frozen certificate (`is_sample` from the sponsor's
    `is_demo`); return needs a reason (1-500 characters) and sets `returned`.
  - `pd_certificate(p_id)`: the frozen certificate.
  - `pd_export(p_sponsor)`: approved claims as rows (sponsor number, activity, cycle, teacher name, school, role,
    session dates and minutes, hours, certifier, decided date, certificate id).
  - `pd_evaluation_summary(p_activity)`: per item, n and mean; null under 5 responses (P1).
  - Assert the end state; `notify pgrst, 'reload schema'`.
- **`scripts/044_verify.sql`** (rolled back): coordinator only (a lead who isn't one, a teacher, another sponsor's
  coordinator: `42501`); deciding twice refused; approval freezes the certificate (renaming the teacher afterwards
  doesn't change it); a claimant reads their own certificate and no one else's; the summary hides under 5; a bad night
  undone by `reset_demo()`. `scripts/local-db.sh`: add `044`.
- **`/pd/review`** (coordinators only; others go to `/dashboard` with a notice): the queue (approve, or return with a
  reason), the approved list with **"Download CSV"** (RFC 4180, CRLF, UTF-8 BOM, a `'` before a field starting with
  `=`, `+`, `-` or `@`, as `src/lib/report/csv.ts` does), and the evaluation summary per activity. A **"Who does
  what"** panel: what Mentorful does (records times, partner confirmation, evaluation, drafts the certificate, keeps the
  records) and what the sponsor does (approves the activity, approves each claim, signs the certificate, reports to the
  state where required, answers audits). In the demo, a display-only switch (nothing stored) shows the panel and
  certificate wording for a district, a regional agency or Mentorful as the sponsor.
- **`/pd/certificate/[id]`**: the printable certificate (teacher, sponsor name, kind and number, activity and cycle,
  session dates, hours, issue date, authorized official, certificate id), print CSS, the sample watermark when
  `is_sample`.
- **`/admin`:** a link to `/pd/review` with the number waiting, only for a coordinator.
- **Docs:** H rows Built; CLAUDE.md's script list gets `044` (**WRITTEN, NOT YET APPLIED**).

## Not in this task

- Setting up sponsors, activities or coordinators from a screen; per-state exports, PERMS or PD+ uploads; a
  verification URL; email.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55433` pass.
- Browser, as the demo lead against live after `044`: the queue lists the sample claims; approve one (its certificate
  shows the sample watermark and the hours), return one with a reason (the demo teacher sees it on `/pd`); the CSV
  downloads and opens in a spreadsheet; the evaluation summary shows. As the demo teacher, `/pd/review` sends you back.
  The coordinator calls `reset_demo()` after.
