# Task 21: the school lead emails survey links

Requirement: P4 (part 2: the links reach teachers). Lane B, session 3. No script. **Starts after task 20** (same lane;
it uses `027`'s functions).

## Why

Task 20 makes one-time codes and a personal link per teacher, but nothing sends the links. The decision is that the app
emails them, and the school lead starts the send.

## Decided (Dec 2026)

- **The app sends the email**, through Resend's HTTP API, from `no-reply@mail.etotheric.com` (the domain already
  verified for sign-in mail). No new npm package: `fetch` to `https://api.resend.com/emails`.
- **The demo school never emails.** A visitor signed in as the demo lead can add any address to the roster, so the demo
  shows the names and links on screen instead ("In the demo these links are shown here; a real school emails them").
  Decided by school id (`DEMO_SCHOOL_ID` in `src/lib/demo.ts`), not by the address.
- **Two new server-only env vars:** `RESEND_API_KEY` (a Resend key with sending access) and `SURVEY_SEND_KEY` (a random
  secret; see task 20 for why the database requires it). Neither ever gets a `NEXT_PUBLIC_` prefix. This is a narrow
  credential, not the master key (O3).
- One link per person per survey; no resend (P13).

## What to build

### `/admin/survey` (admin only, same gate as `/admin/people`)

- Lists the school's surveys (wave, title, status, closes). For an open survey: "*N* people on the roster, *M* sent",
  and a button: "Email links to the *K* not yet sent". "Sent" is `survey_invitations_sent(survey)` (task 20) against
  `school_roster()`; the roster list on the page marks each person sent or not.
- `src/app/admin/survey/actions.ts`, server action `sendSurveyLinks(surveyId)`: checks the caller is an admin on the
  session client; reads the roster with `school_roster()`; for each person not yet sent:
  `issue_survey_invitation(survey, profile, SURVEY_SEND_KEY)` → the email. If the send fails, call
  `withdraw_survey_invitation`, so the person stays "not sent". Returns sent / failed / skipped counts. Never logs a
  token.
- The email: subject "Your school's Culture Scan", a short body saying the survey is anonymous, the link works once and
  doesn't sign them in, and the link `https://<site>/survey/start#t=<token>` (site from the request's origin, as
  `/auth/callback` does). Plain text and simple HTML. Developmental language (P10).
- Demo school: the same action, but instead of sending, return the list of name + link to show on the page.
- `/admin` (Lane C's file, a small edit): a "Culture Scan" link beside Cycles / Pairings / People.
- Pure helpers (building the email, the Resend request, deciding demo vs send) in `src/lib/` with tests; the send path
  tested with `fetch` mocked, including a failure that triggers the withdraw.

### Setup (the coordinator, with the developer)

- The developer creates a Resend API key (sending access, domain `mail.etotheric.com`) and a random send key
  (`openssl rand -hex 32`), and sets both in Vercel (Production and Preview) and `.env.local`.
- The coordinator stores the send key's hash on live with `psql` (`insert into survey_private.send_key ...
  encode(extensions.digest(<key>, 'sha256'), 'hex')`), and adds the step to `docs/SETUP.md` and the CLAUDE.md setup
  record. The key itself is never committed.

## Know about

- Resend's free tier allows 100 emails a day; a 100-teacher school fits, barely.
- Every email to a roster address goes out under this project's sending domain. The DMARC policy is monitor-only
  (setup record), so nothing is blocked.

## Not in this task

- Resending a lost link (P13). Reminders. Closing a survey or launching a new one (S4).

## Done when

- `npm test` covers the email builder, the demo branch and the failure path.
- Against live (coordinator): as the demo lead, `/admin/survey` shows wave 2 and, on "Email links", the names and links
  on screen; one link opens the survey signed out, takes it once, and the second use says used; the nightly reset (or
  `reset_demo()`) clears the invitations. **With the developer's OK at that step:** one real email to the developer's
  address through a temporary non-demo school, roster row and open survey made with the service key, then removed
  (reversible; recorded in the setup record).
- `docs/REQUIREMENTS.md`: P4 Built; O3's note mentions the send key. CLAUDE.md's Env section lists the two new vars.
