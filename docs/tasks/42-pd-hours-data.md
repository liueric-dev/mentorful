# Task 42: PD hours, the data and the teacher's side in the database

Requirements: H1-H5, H7 (PD hours). Lane B, session 2. Script `043`. **Needs Wave 5's `041` on live first.**
Tasks 43 and 44 build on it.

Read first: `docs/research/PD hours app responsibilities.md` (what the app does and what the sponsor does) and the
"separate, sponsor-agnostic hours ledger" section of `docs/research/Teacher PD hours approval.md`.

## Why

Teachers already do the visits and debriefs. With this, a teacher can claim PD hours for one: they record the times, the
partner confirms them, they answer a short evaluation, and a sponsor (a district, a regional agency or Mentorful)
approves or returns the claim. An approved claim gets a certificate. The app collects and drafts; a person at the sponsor
approves.

## Decided (2026-12-14)

- **A separate workflow.** Nothing here reads or copies debrief text. A claim points at a pairing and needs that
  pairing's record to be submitted; that is all it knows about the visit.
- **The sponsor is data**, not built in: a row with a kind (district, regional agency, company), state, sponsor number,
  authorized official and an hour rule. The same screens work whoever it is.
- **Teachers choose to claim.** Only teachers who claim are seen by the sponsor's coordinator, by name, with dates,
  times, hours, the "what I'll try" note and whether the partner confirmed. Never debrief text.
- **Partner confirmation is shown, not required.** No state accepts a peer's word as the record; it supports the
  coordinator's decision. (In the demo the sample partners can't sign in, so requiring it would block the loop.)
- **The evaluation is anonymous**: its answers are stored with the activity only, never with the claim or the teacher;
  the claim records only that it was answered. Required to submit a claim.
- **Hours** = the sum of the claim's sessions in minutes (the host's observation session counts only when the activity
  says so; the lesson is their normal teaching), rounded **down** to the sponsor's increment (0 = none, 15 = quarter
  hour), capped at the activity's maximum.
- **The demo can do the whole loop** (M7's exception): claims, confirmations and decisions are undone by the nightly
  reset, which this task extends.

## What to build

**`scripts/043_pd_hours.sql`**, one transaction, asserting its end state, then `notify pgrst, 'reload schema'`:

- Tables in `public`, RLS on with **no policies**, nothing granted to `anon` or `authenticated` (all access through the
  functions below and task 44's):
  - `pd_sponsors` (id, name, kind `district`/`regional_agency`/`company`, state text null, sponsor_number, official_name,
    official_title, rounding_minutes `0`/`15`, is_demo).
  - `pd_sponsor_schools` (sponsor, school; which schools' teachers it credits). `pd_coordinators` (sponsor, profile).
  - `pd_activities` (id, sponsor, cycle, title, purpose, max_hours, host_observation_counts; unique per sponsor and
    cycle).
  - `pd_claims` (id, activity, profile, pairing, role `host`/`visitor`, plan text 1-1000, status
    `submitted`/`approved`/`returned`, hours, evaluated_at, submitted_at, partner_confirmed_at, decided_at, decided_by,
    return_reason; unique per activity, profile and pairing).
  - `pd_sessions` (claim, kind `observation`/`debrief`, starts_at, ends_at; ends after starts, same day, at most 4
    hours; at most one of each kind per claim).
  - `pd_evaluation_responses` (id, activity, item 1-4, value 1-6; **no** claim or profile column).
  - `pd_certificates` (id, claim unique, issued_at, and a frozen copy of what it prints: teacher name, sponsor name,
    kind, number, official, activity title, cycle name, session dates, hours, is_sample). Written by task 44's approve.
- Functions, `SECURITY DEFINER`, `authenticated` only:
  - `pd_my_overview()`: for the caller, every approved pairing they are in with a submitted record, in a cycle that
    has an activity of a sponsor covering their school, with that claim's status, hours, sessions, return reason and
    certificate id; the claims where they are the **partner** (times only, and whether they confirmed); the sponsor's
    name, kind and number per activity.
  - `pd_submit_claim(p_pairing, p_sessions jsonb, p_plan, p_evaluation jsonb)`: the role comes from the pairing; checks eligibility as above, the
    sessions, the plan, and 4 evaluation answers 1-6 (only on the first submission); computes hours; inserts the claim
    and sessions and the anonymous evaluation rows. A `returned` claim may be resubmitted (sessions and plan replaced,
    no new evaluation). `22023` for bad input, `42501` for not eligible, `23505` for already submitted or approved.
  - `pd_confirm_claim(p_claim)`: the caller is the other person in the claim's pairing; sets `partner_confirmed_at`
    once.
- **Demo:** a sponsor "Sandbox Unified School District (demo sponsor)", kind `district`, no state, number `DEMO-0000`,
  official "Dana Whitfield, Director of Professional Learning", rounding 15, `is_demo`; it covers the demo school; the
  demo lead (Imani Ellis) is its coordinator. One activity per demo cycle (Fall 2024, Spring 2025, Fall 2025),
  `max_hours` 4, host observation not counted. Sample claims, all on pairings with a submitted record:
  - Priya Shah: one **approved** claim with a certificate in Spring 2025;
  - in Fall 2025, Grace Clark's claim as host of the pairing Priya visits (`…0102`), **submitted, waiting for Priya to
    confirm**;
  - 5 or 6 other teachers' **submitted** claims in Fall 2025, so task 44's queue and evaluation summary have data;
  - evaluation rows to match (at least 5 per activity with claims).
  Priya's own Fall 2025 claim on `…0102` is left for the visitor to make.
- **Reset (rule 9):** snapshot the demo sponsor's claims, sessions, evaluation rows and certificates into
  `demo_baseline`, and redefine `reset_demo()` as `038`'s exactly (assert it) plus: delete the demo sponsor's PD rows
  not in the snapshot and put the snapshot's back. It returns the counts deleted. Preflight: the demo school in its
  seed state (after `041`); apply right after `reset_demo()`.

**`scripts/043_verify.sql`** (rolled back): eligibility (no submitted record, not in the pairing, another school, no
activity: refused), hours (rounding, host observation, cap), the anonymous evaluation (no link), resubmitting a returned
claim, partner confirmation by the partner only, no direct table access for `anon` or `authenticated`, and a bad night
undone by `reset_demo()`. Update `privacy_verify.sql`'s catalogue check (P12) if new objects need listing.
`scripts/local-db.sh`: add `043` to `APPLIED` and `VERIFY`.

**App code:** pure, tested helpers in `src/lib/pd-hours.ts`: the hours rule (the same as the function's, for the
form's preview), the evaluation's 4 items (wording below), session validation.

Evaluation items (1-6, strongly disagree to strongly agree):
1. The visit and debrief gave me something I can use in my teaching.
2. My partner and I focused on student learning.
3. I had enough time to reflect on what I saw.
4. I will try something new because of this cycle.

**Docs:** H rows as built; CLAUDE.md's script list gets `043` (**WRITTEN, NOT YET APPLIED**, and that it redefines
`reset_demo()`).

## Not in this task

- Screens (tasks 43 and 44). Setting up sponsors or activities from a screen (seeded only). State uploads, a
  verification URL, uploads of outside certificates.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55432` pass.
- Over the API on live after `043`: the demo teacher's `pd_my_overview` lists the eligible visits and Grace's claim to
  confirm; `anon` gets `42501`. Then `reset_demo()`.
