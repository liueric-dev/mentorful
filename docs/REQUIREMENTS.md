# Mentorful requirements

One list for the whole project. It brings together the Phase 1 spec (`PRODUCT_SPEC.md`), its acceptance tests
(`ACCEPTANCE_TESTS.md`), the client's privacy requirements, the pre-pilot list in `CLAUDE.md`, and gaps found by
reviewing the code.

**Status** is for this repo, from reading the code at the starting commit (`a535ff4`, Sept 17 2026). It has not yet been checked
in a running app.

- **Built**: in the code now.
- **Partly**: some of it is there; the note says what is missing.
- **Not built**
- **Later**: wanted, but not for the first deployable version.

**Source:**

- **Spec**: `PRODUCT_SPEC.md` and `ACCEPTANCE_TESTS.md`.
- **Client**: the client's privacy and product requirements (Oct 2026).
- **Pilot**: the "before real school data" list in `CLAUDE.md`.
- **Review**: gaps found reading the code.

> **Build first, in this order.** The live site is for a few visitors, mostly recruiters, so it has to work the first time:
>
> 1. ~~**A7**: a signed-in teacher can make themselves an admin.~~ Done (script 015). The same review found V7 and C8 (forged
>    logs and pre-approved pairings), which a demo session would also expose. Done (script 016).
> 2. ~~**A3**: the faculty map checks the admin role.~~ Done.
> 3. ~~**V8 and V9**: a log's people must match its pairing, and editing a draft can't change who is in it.~~ Done (script
>    017), with A6, P7 (script 018) and an audit of every table's write rules (script 019: C9, S9).
> 4. ~~**M1 and M3**: one-click demo login as a school lead or a teacher, with a demo banner.~~ Done (2026-12-13).
> 5. ~~**M2 and M4**: demo data stays clean (a nightly reset).~~ Done (script 021, 2026-12-13).
> 6. ~~**O6**: keep the free Supabase project from pausing.~~ Done: the nightly reset is a daily write.

## 1. Accounts, schools and roles

| ID | Requirement | Source | Status |
|---|---|---|---|
| A1 | Sign in with an emailed link (no passwords). | Spec | Built |
| A2 | Each school is a separate tenant. A user belongs to one school, and nobody can read another school's data. | Spec | Partly: row-level security scopes most tables to `my_school_id()`; the report and the survey are not school-scoped (P6 and P8 for the report, S6 for the survey) |
| A3 | Two roles: school lead (admin) and teacher. Teachers cannot open any admin page; `/admin/map` sends a teacher back to `/dashboard` with a message. | Spec | Built: `/admin` checks the role; `/admin/map` sends anyone who is not an admin to `/dashboard?notice=admin-only`, which says why |
| A4 | The admin can invite teachers and assign roles. | Spec | Not built: the `invites` table exists, with no screen. Decided Dec 2026 (task 14): no email is sent; the admin adds the teacher as a roster row in `profiles` (no login yet, counted in P2's headcount) through an admin-only function, and the screen shows the sign-in address to pass on; A5 links the login on first sign-in. The `invites` table stays unused. Assigning a role is an admin-only function, never on your own row |
| A5 | A teacher's first sign-in attaches their account to their roster row, matched on email: once, never guessing if the email is on two schools' rosters. | Review | Built: script `032` (`claim_my_profile()`), called by `/auth/callback` after sign-in; an email on two rosters links nothing and shows a notice |
| A6 | After sign-in, `?next=` may only send someone to a page on this site. | Review | Built (`src/lib/safe-next.ts`, tested in `safe-next.test.ts`). Before, `auth/callback/route.ts` built `${origin}${next}`, so a value like `@evil.example` left the site; no page passed a `next`, so it was not reachable yet |
| A7 | **A teacher cannot change their own role or school.** Today the policy "users can update own profile" allows any column, so a teacher can set `role = 'admin'` on their own row and pass every admin check (confirmed on a restored copy). Fix first: limit what a user may update on their own profile. | Review | Built (script 015: a user may update only name, department, years teaching, teaching style, inspiration, tags and onboarding on their own row; `scripts/015_verify.sql` tests it as a teacher) |
| A8 | **No permission rests on the old `is_admin()` check.** It matched `profiles.id` to the login id, which stopped being true in script 007, so its two policies ("admins can manage pairings", "admins can manage surveys") were dead, and would have come alive for any profile whose id equals its login id. Admin checks use `is_school_admin()`, which keys on `auth_user_id`. | Review | Built (script 016 drops both policies and the function) |
| A9 | A roster claim (A5) only matches a confirmed email. `claim_my_profile()` trusts `my_email()` without checking `email_confirmed_at`: safe while sign-in is magic-link only, not once password or OAuth sign-up is on. Found in Wave 1 (Dec 2026). | Review | Not built (the local stand-in `auth.users` would need the column to test it) |
| A10 | Who may be an admin is decided deliberately. Claiming a roster row (A5) gives the login that row's role, admin included, so whoever writes the roster decides who is admin. Belongs with the invite screen (A4). Found in Wave 1 (Dec 2026). | Review | Not built. Decided Dec 2026 (task 14): a roster row's role is chosen by an admin on the roster screen (or in SQL), and claiming the row gives that role |

## 2. Cycles and pairing

| ID | Requirement | Source | Status |
|---|---|---|---|
| C1 | The admin creates a cycle: name, start and end dates, strategic priority, status (upcoming, active, complete: the schema's word; the spec says closed). Quarterly by default, or semester. | Spec | Built: `/admin/cycles` lists the school's cycles and creates one (session client, so the admin insert policy is the check); a quarter or semester fills in the end date (start + 7 × weeks − 1 days), which stays editable |
| C2 | The admin dashboard has a cycle filter, and its numbers change with it. | Spec | Partly: the dashboard reads one cycle; there is no picker |
| C3 | A teacher proposes a pairing (host, visitor, domain, strategic tag). It stays pending until the admin approves it, then both teachers see it. | Spec | Built (task 16): a teacher asks on `/dashboard` ("Ask for a pairing": colleague from `faculty_directory`, who visits whom, domain, strategic tag prefilled with the cycle's priority); it goes into the school's active cycle (newest `starts_at` if several), `pending`, with school, cycle and `requested_by` set on the server. With no active cycle the form says so. Both people see it as "Waiting for your school lead" or "Not approved". `/admin/pairings` (admin only) lists the school's pending requests, any cycle, to approve (`approved_by`, `approved_at`) or reject; only a still-pending request changes. `/admin` links to it with the count. A duplicate (C4's key) gets a message from the existing pairing's status; a rejected request holds the key, so it can't be asked again that cycle. The reverse direction is a separate pairing and is allowed |
| C4 | No duplicate pairing of the same two people in one cycle. | Spec | Built: unique on (cycle, host, visitor). Script 020 dropped the second, identical copy (`pairings_cycle_id_teacher_a_teacher_b_key`), applied 2026-12-13 |
| C5 | Each teacher, each cycle: hosts once, visits once, completes one debrief. Track hosted, visited and debrief complete. | Spec | Not built. Decided Dec 2026: worked out from submitted records, nothing new stored. Hosted: the pairing you host has a submitted record. Visited: the pairing you visit has a submitted record. Debrief: you wrote a submitted record. Drafts don't count, since one can be started before the visit. In the seed the visitor always writes the record (32 of 32), so visited and debrief usually tick together. Hosting and visiting once each are tracked, not enforced |
| C6 | Pairing suggestions: random, across departments, avoiding earlier partners, with a private "don't pair me with" list only the admin sees; exclusions enforced in the database. The admin keeps the final say. | Client | Later (the spec lists algorithmic pairing as out of scope for Phase 1) |
| C7 | Groups of three instead of pairs. | Client | Later (changes the data model) |
| C8 | **A teacher's pairing request is only a request.** A teacher may insert a pairing only for themselves (host or visitor, and `requested_by`), with a colleague in their own school, as `pending` with no approval set. Before script 016, the old policy "teachers can request pairings" checked only the school, so a teacher could insert an already-approved pairing between any two colleagues. | Review | Built (script 016; `scripts/016_verify.sql` tests it) |
| C9 | **A pairing stays inside one school.** Its cycle and both people belong to the school of whoever writes it, for a teacher's request and for the admin's insert and update. Before script 019, the teacher's request did not check the cycle, and the admin's rules checked neither the cycle nor the people. Found in the write-rule audit (Dec 2026). | Review | Built (script 019; `scripts/019_verify.sql` tests it) |
| C10 | The database refuses a cycle whose end is not after its start. `cycles` has no CHECK on `ends_at > starts_at` and both columns may be null; the cycle screen (C1) is the only guard. Needs a script. Found in Wave 1 (Dec 2026). | Review | Not built |
| C11 | The pairing request's colleague list matches who the dashboards count. It reads `faculty_directory`, which has no role column, so it offers school leads and profiles with `is_demo = false` (in the demo, the lead Imani Ellis). `/admin` and the map show only `is_demo = true` people, so a pairing with one of them counts on `/admin` but draws no line on the map. Found in task 16. | Review | Not built |

## 3. The visit and debrief record (conversation log)

| ID | Requirement | Source | Status |
|---|---|---|---|
| V1 | Three steps: Vision ("What student learning outcome or instructional focus is driving this lesson?"), strengths that supported it, then data and resources (more often, less often, support needed). | Spec | Built (`LogConversationForm.tsx`) |
| V2 | Domain and strategic tag are required before submitting. The strategic tag defaults to the cycle's priority and can be edited. | Spec | Built: the log form has a required strategic tag, prefilled with the pairing's tag or else the cycle's priority; `createLog` refuses an empty one and `submitLog` refuses a draft with no domain or tag. Decided Dec 2026: the default is the cycle's `strategic_priority`, not the school's (the seed cycle's "AI Adoption" matches 9 of 32 logs' tags; the school's matches none). The admin dashboard shows `schools.strategic_priority` today and should switch to the cycle's |
| V3 | Optional strength tags: a short preset list plus your own. | Spec | Not built. Decided Dec 2026 (task 18): the preset is the 4 profile strength tags of the log's domain (`TAG_TO_DOMAIN`), plus free text (Celebrations: free text only), stored in a new `conversation_logs.strength_tags` jsonb column |
| V4 | A record is a draft (editable) until submitted, then read-only. Only its author edits the draft (decided Dec 2026); both people read it. | Spec | Built: the author's drafts have Edit on the journal, which opens the log form's fields prefilled (`updateDraft`, task 17); author-only since script 017, and script `030` lets the author change a draft's strategic tag |
| V5 | A teacher sees only the records they are part of. The admin sees counts, never the text (see P3). | Spec, Client | Built (script 011; count from script 014) |
| V6 | Five domains: Classroom, Planning, Communication, Assessment, Celebrations. | Review | Built: `src/lib/domains.ts` lists all five, so the log form and the admin's domain chart and "domains logged" count include Celebrations. No strength tag maps to it, so strength charts show the other four (`STRENGTH_DOMAINS`) |
| V7 | **A record can only be written by someone in it, and starts as a draft.** Before script 016, the old policy "teachers can insert logs" checked only the school, so any teacher could insert a log for any pair, in anyone's name, already submitted (which also inflated the admin's count). | Review | Built (script 016; `scripts/016_verify.sql` tests it, including the app's draft-then-submit path) |
| V8 | **A record's people match its pairing.** The insert policy "pair writes own logs" checks that you are the host or visitor and the writer, but not that `pairing_id` is a real pairing of those two people, in your school and cycle. So a teacher can save a draft with any colleague as the other person, then submit it: a made-up conversation that colleague can read and the admin's count includes. Found reviewing script 016, then confirmed on a local copy. | Review | Built (script 017: a foreign key ties a log's pairing, people, school and cycle to its pairing, and the insert policy requires the pairing to be approved; `scripts/017_verify.sql` tests it) |
| V9 | **Editing a draft cannot change who is in it.** The update policy "pair updates own drafts" only requires you to still be host or visitor afterwards, so either person can change the other person, the pairing, the school, the cycle or `logged_by` on a draft, or rewrite text the other person wrote. Decided Dec 2026: only the author edits a draft. Found reviewing script 016, then confirmed on a local copy. | Review | Built (script 017: the update policy is the author's while it is a draft, and a column grant allows only domain, the four text fields, status and submitted_at; `scripts/017_verify.sql` tests it) |
| V10 | A refused log keeps what the teacher typed. When `createLog` refuses a draft, the form clears and the tag snaps back to its default. Older than V2; the cycle form (C1) solved the same thing by submitting with onSubmit. Found in Wave 1 (Dec 2026). | Review | Built (task 17): the log form and the edit form submit with onSubmit, so a refusal keeps every field |
| V11 | A log's domain is required by the server, not only the form. `createLog` stores an empty domain when the form sends none and the pairing has none. Found in Wave 1 (Dec 2026). | Review | Built (task 17): `createLog` and `updateDraft` fall back to the pairing's domain and refuse anything not in `CONCERN_DOMAINS` (`domainFromForm`, `src/lib/log-content.ts`); with no domain to start from, the form shows a required "Choose a domain…" placeholder |
| V12 | The log form's domain default follows the partner chosen. It comes from the first pairing only. Found in Wave 1 (Dec 2026). | Review | Built (task 17): it starts at the chosen pairing's domain and resets when the partner changes |
| V13 | Only a draft's author is offered "Submit this entry". The partner sees the button too; `017` lets only the author update, so their click changes nothing and says nothing. Found in Wave 1 (Dec 2026). | Review | Built (task 17): Edit and Submit show only on drafts you wrote; the partner sees "Draft by *name*, not submitted yet". `submitLog` and `updateDraft` refuse anyone else with a readable message |
| V14 | A draft saved without a tag or domain can be fixed. Until drafts are editable (V4) it can never be submitted; `017`'s column grant excludes `strategic_tag`, so V4 needs a script. Found in Wave 1 (Dec 2026). | Review | Built (task 17, script `030`: `strategic_tag` added to the column grant; `scripts/030_verify.sql` tests it). The submit refusal now says to edit the draft |
| V15 | The journal shows a log's strategic tag. Today it is shown nowhere once saved: only the edit form on your own draft shows it, and the partner never sees it. Found in Wave 2 (Dec 2026). | Review | Not built |

## 4. Teacher dashboard

| ID | Requirement | Source | Status |
|---|---|---|---|
| T1 | Cycle status: hosted, visited, debrief complete. | Spec | Not built |
| T2 | The school-wide Culture Scan score with its four dimensions, and themes (strengths, growth) from submitted records. | Spec | Not built: the dashboard shows the scan's status card only |
| T3 | Never shows the faculty map or another teacher's progress. | Spec | Built |
| T4 | Co-mentors and the conversation journal. | Spec | Built |
| T5 | Colleagues see only another teacher's name, department, strengths, teaching style and archetype (each shown only when filled in), never email or personal answers. | Client, Review | Built (script `031`, applied 2026-12-13: colleagues read the `faculty_directory` view; `profiles` shows only your own row). Decided Dec 2026: teaching style and archetype are included, since the co-mentor cards and the faculty map show them; letting teachers choose which fields colleagues see is T6 (later) |
| T6 | Later teacher features: a Partnership Pulse Check; file and resource sharing between co-mentors; teachers choosing which profile fields colleagues see; a private record of learning hours (record only, never promising any credit); games and video calls. | Client | Later |

## 5. Admin dashboard

| ID | Requirement | Source | Status |
|---|---|---|---|
| D1 | Participation: percent fully complete, hosted, visited, debrief; by department. | Spec | Partly: by-department counts exist; completion percentages need C5 |
| D2 | The Culture Scan score and its four dimensions. | Spec | Partly: on `/report`, not on the dashboard |
| D3 | Strategic priority alignment: the percent of records tagged to the priority. | Spec | Partly: the priority is shown; the percent needs V2. It counts submitted records whose tag equals the cycle's priority |
| D4 | Roster with each teacher's completion (admin only). | Spec | Not built |
| D5 | How many conversations happened, never what was said. | Client | Built (`conversation_log_count`, script 014) |
| D6 | Faculty map at `/admin/map`, admin only (see A3): teachers as dots, approved and submitted pairings as lines, colored by density, domain or strategic tag. A school of 100 loads in under 3 seconds. | Spec | Partly: the map and its modes exist; the 3-second target is unchecked |
| D7 | Tag alignment (D3) tolerates case and spacing. Tags are free text since V2, so "ai adoption" does not count as aligned with "AI Adoption". Found in Wave 1 (Dec 2026). | Review | Not built |

## 6. Culture Scan (the survey) and its report

| ID | Requirement | Source | Status |
|---|---|---|---|
| S1 | The instrument is fixed: 26 items, four dimensions (structural, relational, cognitive, efficacy), reverse-scored at positions 5, 11, 21, 25. Changing it means a new version, never an edit. | Pilot | Built (frozen, with a hash; script 005) |
| S2 | Anonymous by default; nothing links an answer to a login. | Spec, Client | Built |
| S3 | The headline is the efficacy score; the report shows all four dimensions and how they relate (the network). | Pilot, Review | Partly: a six-slide report with PNG and PDF export; check that efficacy, not an average of the four, leads |
| S4 | The admin launches a survey from a template and can compare baseline and follow-up when there are two. | Spec | Not built: one survey, set by environment variables |
| S5 | Export results as CSV. | Spec | Not built |
| S6 | The survey is resolved from a per-school link, not from an environment variable. | Review | Not built |
| S7 | Reverse scoring happens in the database. Today the browser computes `scored_value` and the server trusts it. | Review | Built: script `025`, applied 2026-12-13 (a trigger sets `scored_value` from the question; the survey page no longer sends it) |
| S8 | The thank-you page shows no made-up progress. It used to say "32 of 50 finished, closes Friday" for everyone. | Pilot | Built: removed (with anonymous answers there is no honest count to show) |
| S9 | A signed-in user's survey answer needs an open survey and an active question, as the anonymous one does. Before script 019, the signed-in rule checked only the values, so answers could be added to a closed survey or to retired questions. Found in the write-rule audit (Dec 2026). | Review | Built (script 019; `scripts/019_verify.sql` tests it) |
| S10 | The survey page stops reading `survey_items.reverse`, unused since S7 (the database scores). Tidy-up. Found in Wave 1 (Dec 2026). | Review | Not built |
| S11 | The report survives one or two respondents. With fewer than 3 complete respondents the stats code throws and the page crashes; `MIN_RESPONDENTS = 1` doesn't catch it. P2 should show the below-floor state instead. Found in Wave 1 (Dec 2026). | Review | Not built |
| S12 | The report picks the lead's own school's survey, not `NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID`. A lead of another school sees "misconfigured" today; with two demo surveys (P5) it has to pick the closed wave. Found in Wave 1 (Dec 2026). | Review | Not built |

## 7. Privacy (the client's non-negotiables)

| ID | Requirement | Source | Status |
|---|---|---|---|
| P1 | Any breakdown leadership sees with fewer than 5 people is hidden (zero counts as under 5). | Client | Not built. Decided Dec 2026: covers breakdowns of private data (survey answers, conversation logs); roster and pairing counts on `/admin` are not hidden, since the faculty map shows those names. `concern_domain_counts()` already hides cells under 5; the survey aggregate gets it in task 11 |
| P2 | The full report opens at 30 respondents or 60% of the faculty, whichever is higher. The network between dimensions needs at least 25. | Client, Pilot | Not built: `MIN_RESPONDENTS = 1`. Decided Dec 2026 (task 11): headcount = every profile in the school, teachers and leads, signed in or not; floor = max(30, ceil(0.6 × headcount)), enforced in `culture_scan_aggregate()` (P11) |
| P3 | Leadership can never read a teacher's private records (conversation text, notes, survey answers). This is enforced in the database, not only on screen. | Client | Built for conversation logs and survey answers (checked on a restored copy: an admin reads 0 rows of each) |
| P4 | One-time survey codes: each teacher answers once, and nothing records who used which code. | Client | Not built: the survey is open to anyone with the link (scripts 003 and 004). Decided Dec 2026: codes replace 003/004 in both copies (O8); the demo link carries a sample code |
| P5 | Results are released only after the survey closes. | Client | Not built. Decided Dec 2026: the demo gets two surveys, so P5 does not hide its report. Wave 1 is closed and holds the 50 synthetic respondents (26 answers each, 1300 rows) behind the report; wave 2 is open for visitors, and the nightly reset (M4) clears their answers. S4's comparison needs two closed surveys: decide when S4 is built |
| P6 | Reports read their numbers through an admin-only database function that returns only totals, not with the master (service-role) key. Then the key is removed from the app and rotated. | Client | Built (task 04, script `022`, applied before merge): `/report` reads `culture_scan_aggregate(survey)`, admin-only and own school only, through the session; it returns counts, means, SDs and a covariance matrix, never rows. Removing and rotating the key is the real copy's setup (O3, O8) |
| P7 | No database function can be called by a visitor who is not signed in, except what the survey needs. | Client | Built (script 018), widened to tables: a visitor who is not signed in can read survey questions, insert survey answers and call `survey_is_open()`, nothing else, and new objects start closed to them. The same script made the three policies that applied to every role apply to signed-in users only, and took TRUNCATE, REFERENCES and TRIGGER away from signed-in users. `scripts/018_verify.sql` tests it |
| P8 | `/report` needs a signed-in school lead and shows only their school. | Client, Pilot | Built (task 04): signed out goes to `/login?next=/report` (with the "Try as" buttons on the demo); signed in but not an admin goes to `/dashboard` with a notice; the database function refuses another school's survey |
| P9 | Demo and real answers are never mixed in one number; synthetic data is off by default. | Client, Pilot | Code half built (task 04): `INCLUDE_SYNTHETIC` is removed; the report counts every answer to the survey and shows the amber banner whenever any counted respondent is synthetic (`synthetic_n > 0`). Decided Dec 2026, by the sandbox split (O8): synthetic answers live only in the demo sandbox's database, so the real app has none |
| P10 | Language is developmental, never evaluative: no scores of people, rubrics or ratings. Prefer: vision, strengths, alignment, more often, less often, support needed. | Spec | Built (wording); keep checking new screens |
| P11 | The participation floor is enforced in the database. `culture_scan_aggregate` (P6) returns means and SDs at any n to a lead who calls it over the API; the floor (P2) and small-group hiding (P1) belong inside it. Found in Wave 1 (Dec 2026). | Review | Not built |
| P12 | A catalogue check that a visitor who is not signed in holds no privilege beyond what the survey needs: SELECT on `survey_items`, INSERT on `survey_responses`, EXECUTE on `survey_is_open()`, across every table, sequence and function in `public`, so a new object left open fails `npm run test:db` without anyone listing it. `018` asserts this once when applied; `privacy_verify.sql` checks named objects only. Found in Wave 2 (task 10, Dec 2026). | Review | Not built |

## 8. Demo mode

| ID | Requirement | Source | Status |
|---|---|---|---|
| M1 | Demo login: "Try as school lead" and "Try as teacher" on the landing page sign straight into demo accounts on the demo school (simulated data, labelled as such). No email, nothing to type. The spec asks for 3 cycles of data; the seed has 1. | Spec, Review (this repo) | Built (2026-12-13), except the 3 cycles: the seed still has 1. Two demo accounts, `lead@demo.etotheric.com` (Imani Ellis, school lead) and `teacher@demo.etotheric.com` (Priya Shah, Science teacher, with 2 approved pairings and 1 log), are made by `npm run demo:setup` (`scripts/setup-demo-accounts.ts`; `demo:remove` undoes it) and defined in `src/lib/demo.ts`. **Changed from the first plan: no password.** Every visitor holds a real session on the shared account and can call `updateUser({password})` from the console, and no Supabase setting stops that for a fresh session, so a server password would be one visitor away from locking everyone out. Instead the server mints a sign-in link with the service key (`generateLink`, which sends no email) and redeems it itself (`verifyOtp`), in `src/app/demo/actions.ts`; a password a visitor sets is never used. Email change is blocked by Supabase's "Secure email change" (the old address, on a subdomain with no mailbox, has to confirm). The banner's role check reads `app_metadata.demo_role`, which a user cannot edit. Every demo sign-in comes from the server's IP, so Supabase's per-IP limit on token checks (30 per 5 minutes by default) caps demo starts; fine for a handful of visitors. The landing page's "Faculty map" and "Dashboard" cards, which led to a sign-in wall, were replaced by the two buttons |
| M2 | A non-admin demo user cannot change demo data. | Spec | Built by reset (M4): what a demo user changes lasts until the next night |
| M3 | While signed in to the demo, a banner says so ("Demo school, signed in as Imani Ellis, school lead") with a button to switch roles and one to leave. | Review (this repo) | Built (2026-12-13): `src/components/DemoBanner.tsx`, on every page from the root layout. "Leave demo" signs out this browser only (`scope: 'local'`); the default would end every visitor's session on the shared account. Checked: leaving in the browser left a second session on the same account working |
| M4 | The demo school goes back to its seed state every night: anything a visitor wrote (logs, profile edits, survey answers) is removed. Survey answers from the public `/survey` count as real responses today, so they are part of the reset. | Review (this repo) | Built (script 021, applied 2026-12-13; `scripts/021_verify.sql` tests it). `public.reset_demo()` rebuilds the demo school's cycles, pairings and conversation logs from a snapshot (schema `demo_baseline`, service role only), undoes the two demo accounts' profile edits, and deletes the school's invites and real (`synthetic = false`) survey answers, in one transaction. A rebuild rather than a cleanup because the demo school lead is an admin and may delete the cycle, which cascades to every pairing and log. Vercel cron calls `/api/cron/reset-demo` daily at 08:00 UTC (`vercel.json`); the route needs `CRON_SECRET`. If the seed or `scripts/setup-demo-accounts.ts` changes on purpose, re-run `021` after a reset to retake the snapshot |
| M5 | One visitor cannot end the demo for others. Any visitor can call `signOut({ scope: 'global' })` from the browser console, which ends every session on that demo account, so everyone else in it lands on `/login` mid-visit (they can click "Try as" again). Found building M1. | Review (this repo) | Built (2026-12-13, task 01): `/login` offers the two "Try as" buttons, which return the visitor to `?next=`, and `/dashboard`, `/admin` and `/admin/map` send signed-out visitors to `/login?next=<path>`. Decided Dec 2026: accepted, since no setting blocks a console sign-out on a shared account. A visitor whose session is ended lands on `/login`, which on the demo offers the "Try as" buttons (O8), so they are one click from back in. Needs only those buttons. "Leave demo" stays as it is: it signs out only that browser. Per-visitor accounts were the alternative, and are not planned |
| M6 | A failed demo sign-in keeps where the visitor was going. `startDemo` errors redirect to `/?demo=unavailable` and drop `next`. Found in Wave 1 (Dec 2026). | Review | Not built |

## 9. Running it

| ID | Requirement | Source | Status |
|---|---|---|---|
| O1 | Runs on a database this project owns, set up from `db/mentorful_seed.sql`. | — | See `docs/SETUP.md` |
| O2 | A real email sender for sign-in links. Supabase's built-in sender allows about two an hour. | Review | Built: Resend, from `no-reply@mail.etotheric.com`, 100 emails an hour (2026-12-13; `CLAUDE.md` setup record) |
| O3 | The service-role key is server-only, read in one place, and retired once P6 is done. | Client | Partly: server-only and in one place, and since task 04 (P6) the report no longer uses it; its only users are demo sign-in and the nightly reset. Decided Dec 2026, with the sandbox split (O8): the real app drops the key once P6 is done. Only the demo sandbox keeps it, for demo sign-in and the nightly reset, over fake data. The key has never been in browser code |
| O4 | The contact links point at this project, not the client (`hello@mentorful.co` on `/login`, `mentorful.co` on `/`). | Review | Built: `/login` no longer offers an email address (a joke line about busy email operators instead), and the landing page's button is "View on GitHub", linking to `github.com/liueric-dev/mentorful` (the repo must be public for it to work) |
| O5 | Lint, tests and build pass; there are automated tests for the privacy rules above (P1 to P9). | Review | Built (task 10, 2026-12-13): lint passes, 0 errors and 0 warnings (task 03); `npm test` runs Node's built-in test runner; `npm run test:db -- <port>` builds a throwaway local database (`scripts/local-db.sh test`), runs every verify script in `VERIFY` and `scripts/privacy_verify.sql`, removes it, and exits non-zero naming what failed (logs kept). `privacy_verify.sql` opens with a map of where each of P1 to P9 is tested and adds checks for P1 (conversation logs), P3, P7 and P9. Rules not built yet get their tests when they are built (P2, P5 and P1's survey half in task 11; P4 in Wave 3); P8's page gate stays a manual browser check. Local only, no CI (decided Dec 2026) |
| O6 | The free Supabase project pauses after about a week with no activity, and a recruiter may be the first visitor in weeks. A scheduled job (Vercel cron or GitHub Action) touches the database every few days. The same job can run the M4 reset. | Review (this repo) | Built: the M4 reset runs daily and writes to the database |
| O7 | Sessions refresh. There is no middleware (`proxy.ts`), and server components cannot write cookies, so an expired access token is refreshed per request but the new tokens are never saved; once the hour-long token expires, a session may drop. Affects magic-link users and demo visitors alike. Found building M1. | Review (this repo) | Built (2026-12-13, task 02): `src/proxy.ts` calls `getClaims()` on every request except static assets and `/api/cron/*`, and saves refreshed tokens on the request and the response. No redirects. Checked: a session cookie with `expires_at` in the past gets fresh session cookies back and the page still shows the visitor signed in |
| O8 | **The demo is its own sandbox.** The live site (`mentorful.etotheric.com` and its Supabase project) holds only fake data and keeps demo login and the nightly reset. Otherwise it runs like the real copy: every signed-in page is gated as there (P8), and on the demo `/login` also offers the two "Try as" buttons, which return the visitor to the page they asked for (`?next=`, A6). Most visitors start from the landing page and are already signed in, so only a direct link costs one click. The survey needs no sign-in in either copy: one-time codes (P4) replace the open anonymous insert (scripts 003/004), and the demo link carries a sample code. So both databases carry the same rules, and the only demo-only script is `021`. A real school gets a second Supabase project and Vercel deployment of the same code from `main`, with the demo features off. The code cannot drift, since both deploy the same commit; the databases can, since every migration script has to be applied to both. Decided Dec 2026. | Review (this repo) | Partly: the `/login` "Try as" buttons are built (2026-12-13, task 01; shared with the landing page in `src/components/DemoTryButtons.tsx`); they return the visitor to `?next=` through `safeNext` (A6), as does the emailed link. Not built, since nothing is needed until a real school signs on: a setting that turns the demo features off, and a check that both databases are on the same migration |
| O9 | `@types/d3-force` is a direct dev dependency. `FacultyMapClient` types against it (task 03) but it arrives only through reactflow's `@types/d3`. Found in Wave 1 (Dec 2026). | Review | Not built |
| O10 | Local magic links keep `?next=`. Supabase's redirect allow-list accepts `http://localhost:3000/auth/callback` only without a query, and no lane port (3001-3004); add `http://localhost:3000/**` (dashboard setting). The live site is unaffected. Found in Wave 1 (Dec 2026). | Review | Not built |
| O11 | Builds never depend on Google Fonts' answer. `next/font/google` under Turbopack fails ("queries have exactly one entry") whenever Google returns `/l/font?kit=…&skey=…` URLs instead of `/s/…woff2`; it did about 1 time in 3 on 2026-12-13 and failed a Vercel deploy. Self-host Lora, Public Sans and JetBrains Mono with `next/font/local`. Found in Wave 1 (Dec 2026). | Review | Not built |

## Out of scope for Phase 1 (from the spec)

AI summarization, microcredentials and badges, comparing schools, influence analytics beyond simple network lines, and
generating certificates in the app.

## Sources

Where each requirement came from. "Team repository" is the Pursuit capstone repo this project grew out of,
`github.com/Tatopapi3/mentorful-app`.

| Tag | Source | Requirements |
|---|---|---|
| Spec | `docs/PRODUCT_SPEC.md` and `docs/ACCEPTANCE_TESTS.md` in this repo (by Nicholas Kurian) | A1–A4, C1–C5, V1–V5, T1–T4, D1–D4, D6, S2, S4, S5, P10, M1–M2, out of scope |
| Pilot | `CLAUDE.md` in this repo (by Nicholas Kurian): "Demo/pilot open access" and "Pre-pilot gate" | S1, S8, P2, P8, P9 |
| Client | The client's emails of Oct 12 and Oct 29, 2026, **second-hand**: as quoted in the team repository's `docs/PRIVACY_FALLBACK.md` (commit `988314e`, branch `team-integration`), checked against `docs/HANDOFF.md` and `docs/MUST_HAVE_NOV4_DRAFT.md` there. Check against the original emails where possible. | P1–P7, D5, O3, C6, C7, T6 |
| Review (team) | Code gaps listed in the team repository's `docs/TRACK_0_PLAN.md` (branch `track-1-pptx-export`) and `docs/TRACK_1_PLAN.md` (branch `track-1-plan`), plus `docs/HANDOFF.md`. Each one was checked against this repo's code at `a535ff4` before being listed. | A5, V6, S3, S6, S7, T5, O2 |
| Review (this repo) | Found reading this repo's code and testing the seed database on a local Postgres (Dec 2026). Not written down anywhere before. | A3 (the `/admin/map` role check), A6, A7, A8, C8, C9, V7, V8, V9, S9, C4, O4, O5, O7, O8; the demo plan in M1, M3, M4, M5 and O6 (decided Dec 2026: the live site is a resume demo, so it needs a one-click way in) |

Statuses come from reading the code at `a535ff4` and testing the seed database locally, not from a running app.
