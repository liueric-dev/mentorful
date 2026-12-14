# Task 43: PD hours, the teacher's page

Requirements: H2-H4, H6 (PD hours). Lane B, session 2, **after task 42** (same session). No script; needs `043` on
live before the browser check.

## Why

A teacher claims PD hours for a visit they've done, confirms a partner's times, and downloads their certificates.

## What to build

- **`/pd`, "My PD hours"** (signed in; any teacher), reading `pd_my_overview()` on the session client:
  - At the top: total approved hours, and the sponsor's name, kind and number ("Hours are approved by Sandbox Unified
    School District (demo sponsor), DEMO-0000").
  - **Your visits:** each eligible visit (cycle, partner, your role) with its status: not claimed ("Claim hours"),
    submitted ("Waiting for your partner to confirm" / "With the sponsor"), approved (hours, "Certificate"), returned
    (the sponsor's reason, "Fix and resubmit").
  - **The claim form:** the observation and debrief sessions (date, start, end), with a live hours preview from
    `src/lib/pd-hours.ts` (saying when the host's observation isn't counted); "What I'll try next" (required, up to
    1000 characters), labelled **"Your sponsor reads this. Your debrief stays private."**; the 4-question evaluation,
    labelled **"Anonymous: the sponsor sees totals, never your answers."** Submits with `pd_submit_claim`; a refusal
    keeps what was typed (onSubmit, as the log forms do). A resubmission shows no evaluation.
  - **Confirm your partner's times:** claims where you are the partner, with their dates and times and a "Confirm"
    button (`pd_confirm_claim`).
  - **Certificates:** links to task 44's certificate page.
  - A short "Who does what" note: "Mentorful records your times and drafts the certificate. A person at your sponsor
    approves it."
- **`/dashboard`:** a link to `/pd` (one line, with the approved total), only when the school has a sponsor.
- CSS as its own block.

## Know about

- The demo teacher (Priya Shah): one approved claim in Spring 2025 (with a certificate), Grace Clark's claim to
  confirm, and her own Fall 2025 visit of Grace (`…0102`) to claim. A visitor claiming it, confirming Grace's, and the
  lead approving (task 44) is the demo's whole loop; the nightly reset undoes it.
- The page never shows debrief text, and nothing about other teachers beyond the partner's times on a claim.

## Done when

- Lint, `npm test`, `npm run build` pass.
- Browser, as the demo teacher against live after `043`: the page shows the approved claim and Grace's claim; confirm
  it; claim the Fall 2025 visit (hours preview matches what's stored); a second claim of the same visit is refused with
  a message. The coordinator calls `reset_demo()` after.
- `docs/REQUIREMENTS.md`: the teacher-side H rows Built.
