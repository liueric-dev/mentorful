# Mentorful web app

> **This copy has its own database.** The notes below were written for the original deployment (its Supabase project, and
> `app.mentorful.co`) and describe that project's history. Never point `.env.local` or a deployment at the original project.
> Set up a new one from `db/mentorful_seed.sql` (`docs/SETUP.md`). What to build next is in `docs/REQUIREMENTS.md`.

## This copy's database: setup record

What has been done to this copy's Supabase project, which git cannot show on its own (dashboard settings, data loaded,
scripts applied). Add to it when something happens outside the code. Project ref `nctjjzqsqyacgiaexfim`, Postgres 17.12.

**2026-12-13, following `docs/SETUP.md`:**

- **Seed loaded** with `psql` into an empty database (checked first: 0 tables in `public`, 0 auth users). Counts matched:
  1 school, 51 profiles, 1 cycle, 32 pairings, 32 conversation logs, 0 invites, 1 survey, 26 items, 1300 synthetic responses,
  0 real ones. RLS on for all 9 tables.
- **Scripts applied:** `014` (conversation log count), `015` (A7), `016` (V7, C8, A8). `015_verify.sql` and
  `016_verify.sql` both pass against this database. Schema cache reloaded after `014` and `016`.
- **Sign-in:** Site URL `https://mentorful.etotheric.com` (was `http://localhost:3000` until deploy); redirects allow
  `http://localhost:3000/auth/callback` and `https://mentorful.etotheric.com/auth/callback`. Magic link verified end to
  end. Emails go through **Resend** (O2, done 2026-12-13): sender `no-reply@mail.etotheric.com`, SMTP host
  `smtp.resend.com:465`, user `resend`, password = a Resend API key with sending access (stored only in Supabase's SMTP
  settings; the app never needs it). Domain `mail.etotheric.com` verified in Resend; its DNS is in **Cloudflare** (the
  domain is registered at Porkbun, nameservers point to Cloudflare). Email rate limit raised to 100/hour. A sign-in email
  arrived through Resend.
- **`.env.local`:** URL, publishable key (in `NEXT_PUBLIC_SUPABASE_ANON_KEY`; the new `sb_publishable_` keys work there) and
  secret key filled in. Supabase's quickstart files (`utils/supabase/*`, a `todos` page, middleware) were not added: the
  app already has `src/lib/supabase/`, and the quickstart's `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` name is read by nothing (removed from `.env.local`
  2026-12-14, with `docs/SETUP.md`'s stale `NEXT_PUBLIC_CULTURE_SCAN_*` lines).
  No `.env` is needed.
- **Logins:** two, both the developer's: one linked to the sample admin Morgan Reyes, one (a `+teacher` address) to the
  sample teacher Amelia Chen (English; visits Lucas Brown; sees 1 pairing and 1 log, not an admin). A login links to
  exactly one profile, so the demo login (M1) uses two profiles of its own (below).
- **Privacy checks (`docs/SETUP.md` step 6) passed:** as the admin, 0 conversation logs, `conversation_log_count` 32, 0 survey
  responses; signed out, 26 survey items, 0 profiles, and the count function refused.
- **Deployed** at **https://mentorful.etotheric.com** (2026-12-13): new Vercel project `mentorful` (Hobby), connected to
  `liueric-dev/mentorful`, production = `main` (every push to `main` deploys; the first deploy only started on a push).
  The five app variables are set for Production and Preview; `SUPABASE_DB_PASSWORD` is not. Cloudflare record
  `mentorful` CNAME `cname.vercel-dns.com`, **DNS only** (proxying it would put Cloudflare in front of Vercel's
  certificate). Supabase Site URL is the deployed address; redirects allow it and localhost. Checked: HTTPS, the public
  pages load, signed-in pages redirect to `/login`, `/report` reads data with the secret key, the key's value is in no
  client bundle, and a magic-link sign-in on the live site landed on `/dashboard`.
- **One real survey response** (26 rows, `synthetic = false`, 2026-12-13 17:53 UTC, from the public `/survey` during
  setup) was **deleted** the same day at the developer's request, through the API with the service key. `survey_responses`
  is back to the 1300 synthetic rows; `/report` counts 50 respondents.

- **DMARC** added 2026-12-13 through Cloudflare's DMARC Management: TXT `_dmarc.etotheric.com` = `v=DMARC1; p=none;` with
  reports to Cloudflare (monitor only; blocks nothing). Move to `quarantine`/`reject` only after the reports show every
  legitimate sender passing (Porkbun forwarding and Cloudflare Email Routing also use this domain).

- **Scripts `017`, `018`, `019` applied** 2026-12-13 (V8, V9, P7 widened to tables, and the write-rule audit: C9, S9). First
  a read-only comparison showed this project's `public` schema identical to a local copy built from the seed plus `014`-`016`
  (policies, constraints, table/column/function privileges, function definitions, default privileges, row counts); no trigger
  on `auth.users` runs `handle_new_user()`. After applying: `015`-`019` verify scripts all pass against this database (rolled
  back), row counts unchanged, schema cache reloaded. Over the API, `anon` gets 401/42501 on the helper functions, `schools`
  and `profiles`, and still reads `survey_items`. In the browser: a teacher opening `/admin/map` lands on `/dashboard` with
  the notice; the admin sees the map (50 nodes, 32 edges) and `/admin` (32 conversations via `conversation_log_count`).
  The database password was supplied for this in a temporary file outside the repo and deleted afterwards.

- **Demo accounts added** 2026-12-13 (M1, M3) with `npm run demo:setup` (`scripts/setup-demo-accounts.ts`, dry run
  first, run twice to confirm it converges). Two auth users with **no password**, email confirmed, `app_metadata.demo_role`
  set: `lead@demo.etotheric.com` and `teacher@demo.etotheric.com` (the `demo.etotheric.com` subdomain has no mailbox, on
  purpose). Two profiles on fixed ids `d3300000-…-000000000001` (Imani Ellis, admin, `is_demo = false`) and `…0002` (Priya
  Shah, Science teacher, `is_demo = true`); two approved pairings (`…0101`, `…0102`: Priya hosts Jack Martin, visits Grace
  Clark, Fall 2025) and one submitted log (`…0201`, by Grace). Counts went profiles 51 → 53, pairings 32 → 34,
  conversation logs 32 → 33; the admin dashboard and map now show 51 people and 34 pairs. `npm run demo:remove` deletes all
  of it plus anything written by or about the two demo profiles since. No new env var: sign-in uses the service key already
  set. **"Secure email change" checked on** 2026-12-13 (Authentication → Sign In / Providers → Auth Providers → click
  **Email**, a side panel); it must stay on, since it is what stops a visitor moving a demo account to their own address.

- **Nightly reset (M4, O6)** 2026-12-13: script `021` applied with `psql` (the database password supplied in a
  temporary file outside the repo and deleted afterwards). First a read-only check: state 1 / 34 / 33, no visitor edits,
  columns as `021` lists them. After: `021_verify` and `015`-`019_verify` pass (rolled back), counts unchanged. Over the
  API the service key calls `reset_demo` (200) and the anon key gets 42501. Local end to end: a draft logged as the demo
  teacher was gone after calling `/api/cron/reset-demo` with the secret. **`CRON_SECRET`** (a random 64-hex value) set in
  Vercel for Production by the developer, 2026-12-13; the route refuses every call without it.

- **Wave 1 scripts `025` and `031` applied** 2026-12-13 with `psql` (direct connection, password from `.env.local`).
  First a read-only check: no trigger on `survey_responses`; the only policies reading `profiles` were `019`'s three
  pairing policies; `profiles` owned by `postgres`, no FORCE RLS; state 1 / 34 / 33 / 53 profiles / 1300 answers, 0
  real. After each: `015`-`019`, `021`, `025` and `031` verify all pass (rolled back), counts unchanged. Over the API
  `anon` gets 42501 on `faculty_directory`. Browser checks of tasks 05, 06, 08 and 09 on a local dev server against
  live wrote one survey submission (26 rows), one cycle and one submitted log as the demo accounts; `reset_demo()` was
  then called with the service key and the state was back to 1 / 34 / 33, 0 real answers. The first Vercel deploy of
  those tasks failed on a `next/font/google` build error (Google Fonts sometimes answers with `/l/font?kit=…&skey=…`
  URLs, which Turbopack cannot resolve; requirement O11); a redeploy from the Vercel dashboard passed.
- **Wave 1 scripts `022` and `032` applied** 2026-12-13 the same way. Before: neither function existed. After: `015`-`019`,
  `021`, `022`, `025`, `031` and `032` verify all pass against live (rolled back), counts unchanged (1 / 34 / 33 / 53 /
  1300, 0 real answers, 4 linked profiles). `022_verify`'s covariance-symmetry check failed by one ulp on Postgres 17 and
  now compares within 1e-12. Over the API `anon` gets 42501 on `culture_scan_aggregate` and `claim_my_profile`. In the
  browser against live: the demo lead's `/report` shows the six slides with the reference numbers (n 50; means 3.1 /
  4.6 / 4.5 / 4.5; structural-efficacy .26 raw, -.04 partial) behind the synthetic banner; the demo teacher is sent to
  `/dashboard` with the report notice; signed out lands on `/login?next=/report`.
- **Roster claim tested on live (A5, task 07)** 2026-12-13, after the deploy: a temporary roster row (`d3300000-…-f001`,
  "Roster Test", Sandbox school, teacher, `is_demo = false`, no login) with a never-used address of the developer's. A
  magic-link sign-in on the live site landed on that profile's dashboard, and the row's `auth_user_id` was the new
  login, with no manual SQL. Then the row was deleted and the login removed through the admin API: back to 53 profiles,
  4 linked, and no auth user with that address.

- **Wave 2 scripts applied** 2026-12-13 with `psql` (direct connection, password from `.env.local`), in this order:
  `030`; `023`, then `npm run demo:setup` straight away (wave 1 closed, `closes_at` 2026-07-20 16:40 UTC; wave 2 added on
  `d3300000-…-0301`, open); `033`; `034`; `reset_demo()`; `035` (the demo cycle Fall 2025 is now `active`, and the
  snapshot was retaken with a 53-row roster); `026` (its preflight found all 1300 stored answers already under their
  survey's school). After each one, the verify scripts for everything applied so far (finally `015`-`035` and `privacy_verify`) passed against live, rolled
  back, and the state was 1 / 34 / 33 / 53, 0 real answers. `033_verify`'s unconfirmed-login case ran on live (postgres
  can update `auth.users`). Browser checks of tasks 11-18 ran from a local dev server against live, as the
  demo accounts: a cycle, pairing requests, drafts, a roster row and role changes, strength tags, one draft by Grace
  inserted with the service key for the partner-side view, and 26 signed-out wave 2 answers. A "bad night" (an added
  roster row, the demo teacher promoted, a pending request, a tagged log) was undone by `reset_demo()`
  (`profiles_deleted` 1). Every check ended with `reset_demo()` and the state back to 1 / 34 / 33 / 53, 0 real answers.
  `/api/cron/reset-demo` itself was not called (`CRON_SECRET` is only in Vercel); `reset_demo()` was called with the
  service key. `NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID` and `NEXT_PUBLIC_CULTURE_SCAN_SCHOOL_ID` were removed from
  `.env.local`; nothing reads them. The developer removed both from Vercel the same day.

- **Wave 3 scripts applied** 2026-12-14 with `psql` (direct connection, password from `.env.local`), in this order:
  `028`, `029`, `036`, `027`. Before each, a read-only check of the state (1 / 34 / 33 / 53, 0 real answers); `036`'s
  preflight found no cycle ending on or before its start. After each, the verify scripts for everything applied so
  far (finally `015`-`036` and `privacy_verify`, P12 included) passed against live, rolled back, with the state
  unchanged. `027` went on right before task 20's push, so the old survey page's direct insert was refused only for
  the deploy's length. Live settings checked for `027`: `pgcrypto` in `extensions`, `log_statement = ddl`,
  `log_parameter_max_length_on_error = 0` and `pgaudit.log = none` (a token or code sent to a function is not
  logged, even when the call fails). Over the API, `anon` gets `42501` on `strategic_alignment`, `completion_totals`
  and a direct insert into `survey_responses`; the service key inserting a cycle that ends before it starts gets
  `23514`. Browser checks against live: the demo lead's `/admin` shows the cycle's priority, 30% aligned (10 of 33),
  Visits 33 and Participation 63 / 65 / 63 / 27%; the demo teacher still can't open `/admin`; signed out, the landing
  card opened wave 2 with a code, 26 answers were stored (one respondent, the demo school, scored), the same link
  again said "already been used" and the bare link said to use the email. `reset_demo()` then cleared the 26 answers
  and the used code (`survey_codes_used_deleted` 1). `anon` also holds EXECUTE on `graphql_public.graphql()`
  (Supabase's default; `pg_graphql` is not installed); `privacy_verify`'s P12 expects it.
- **Survey links set up (task 21)** 2026-12-14: the developer created a Resend API key (sending access,
  `mail.etotheric.com`) and a random `SURVEY_SEND_KEY`, set as `RESEND_API_KEY` and `SURVEY_SEND_KEY` in Vercel
  (Production and Preview) and `.env.local`. The send key's SHA-256, computed locally, is stored in
  `survey_private.send_key` on live (one row); the key itself is not in the database or the repo. `reset_demo()` leaves
  it in place. Browser checks on the live site as the demo lead: `/admin/survey` made 53 links shown on the page (no
  email; this also proved Vercel's key matches the stored hash), one link opened wave 2 signed out and stored 26
  answers, the same link again said "already been used", an unknown link said "This link isn't working"; the demo
  teacher is sent back from `/admin/survey`. `reset_demo()` then cleared 53 invitations, 1 used code and 26 answers.
- **Real-email test (task 21)** 2026-12-14, with the developer's OK: a temporary non-demo school (`e7000000-…-0001`) with
  one open survey, a temporary lead login on a `demo.etotheric.com` address (signed in with an admin-API link, no
  email) and one roster row with an address of the developer's. On the live site the lead's "Email links to the 1 not
  yet sent" said "Sent 1"; the email arrived. Then the survey, both invitations, both roster rows, the school and the
  login were deleted (no answers had been given): back to 1 school, 53 profiles (4 linked), 0 invitations, 0 used
  codes, 0 real answers. The emailed link was opened only after that deletion, so it said "This link isn't working"
  (expected for a deleted invitation); the developer accepted the test without a re-run. Opening a link from a real
  inbox is therefore not checked end to end; the same link format was (the demo links above, on the live site).

- **Wave 4 applied** 2026-12-14 with `psql` (direct connection, password from `.env.local`), in this order: `037`;
  task 34's demo data (`npm run demo:setup`, then `npm run synthetic:follow-up`: wave 2 closed with 46 synthetic
  respondents, 1196 answers, read-back means 3.612 / 4.708 / 4.471 / 4.583; the open survey `…0301` moved to wave 3);
  `039`; then `reset_demo()` and `038` straight away. Before `039`, live's `culture_scan_aggregate()` body was checked
  equal to `023`'s. After each, the verify scripts for everything applied so far (finally `015`-`039` and
  `privacy_verify`) passed against live, rolled back. `039_verify` first failed on live because it expected 50
  respondents where the latest released survey was now wave 2 (46); the test was fixed to read n from the survey,
  then passed. Over the API `anon` gets `42501` on `completion_totals`, `school_culture_scan`, `launch_survey` and
  `close_survey`. Browser checks on the live site: the demo lead's participation table shows English, Math and
  Science's hosted, visited and debrief as "all but fewer than 5" and the rest "fewer than 5" (school-wide 63% hosted);
  the cycle picker falls back to Fall 2025 for a made-up `?cycle=`; `/admin`'s and the demo teacher's Culture Scan
  cards and `/report` show wave 2 (4.6 / 3.6 / 4.7 / 4.5, n 46), with a 7-slide deck whose "Since wave 1" slide reads
  structural up and the rest within noise; the landing card opens wave 3 with a code; as the demo lead,
  `/admin/survey` started a wave 4 and offered no close (the demo note instead). Checks that wrote (two records as
  the demo teacher, a test cycle, the wave 4) were undone by `reset_demo()` (the last returned `surveys_deleted` 1),
  and the state is 1 / 34 / 33 / 53, 2496 synthetic answers (1300 + 1196), 0 real, 0 invitations.

- **Redirect URLs widened (O10)** 2026-12-14 by the developer: `http://localhost:3000/**` added to Supabase's redirect
  URLs, so a local magic link keeps `?next=`. Not yet tested from a local sign-in. Lane ports (3001-3005) are still
  not on the list.

- **Wave 5 scripts `040` and `041` applied** 2026-12-14 with `psql` (direct connection, password from `.env.local`),
  each right after `reset_demo()`. Before `040`: live's pairing write policies and `faculty_directory` were checked
  equal to `031`'s, and no pairing had a non-teacher (51 teachers, 2 leads). Before `041`: `npm run demo:setup:dry`
  against live passed its preflight and wrote nothing. After each, the verify scripts for everything applied so far
  (finally `015`-`041` and `privacy_verify`) passed against live, rolled back. Browser checks on the live site: after
  `040`, the demo lead's map, Participation and both faculty cards read 51, and 52 with a roster row added on
  `/admin/people`; the lead's dashboard says "School leads aren't paired."; the demo teacher's pairing form lists no
  lead. After `041`, `/admin`'s picker lists Fall 2025, Spring 2025 and Fall 2024 (10 of 33, 13 of 26 and 7 of 18
  aligned), the demo teacher's journal shows Priya's two earlier records and the log form offers only Fall 2025's two
  pairings. Task 39 timed the live map once as the demo lead (861 ms, read only). Each check ended with `reset_demo()`;
  the state is now 3 cycles / 78 pairings / 77 logs / 53 profiles, 2496 synthetic answers, 0 real, 0 invitations.

- **Wave 6 scripts applied** 2026-12-14 with `psql` (direct connection, password from `.env.local`), in this order,
  each right after `reset_demo()`: `042`, `044`, `045`, `043`. Before each, a read-only check of the state (3 / 78 /
  77 / 53, 0 real answers, 0 invitations), and live's `prosrc` for every function a script redefines compared with
  the script that defined it (`028`, `009`, `033`, `038`: identical md5 and length; `reset_demo()`'s
  `cfdcc862…`, as `043` pins). After each, every verify applied so far (finally `015`-`045` and `privacy_verify`) passed
  against live from the merged scripts, rolled back. Over the API `anon` gets `42501` on `school_themes`,
  `strategic_alignment`, `concern_domain_counts`, `set_member_role`, `professional_learning_totals` and
  `activity_times`. `042` tagged the 77 sample records (public and snapshot); `043` added 77 sample times (public and
  `demo_baseline.activity_times`). Browser checks on the live site as the demo accounts: the teacher's and the
  lead's dashboards show "What our school is noticing" (Fall 2025: six strengths, Celebrations "fewer than 5");
  `/admin`'s alignment unchanged (10 of 33, 13 of 26, 7 of 18); making Owen Perez a lead while he had a pending
  request (made as the demo teacher) said "Owen Perez has a pending pairing request. Approve or reject it first.",
  and worked after rejecting it; a logged visit refused a debrief before the visit (text kept), saved its times,
  took an edit and, once submitted, kept them with no Edit; `/dashboard/learning` lists Priya's three records (2024-25
  1.5 hours, 2025-26 1.3), the CSV has the BOM and CRLF, the print view works, the dashboard card says "1.3 hours in
  2025-26", and `/admin`'s Professional learning card reads 33 / 64.8 / 51, 26 / 49.9 / 40 and 18 / 34.8 / 28 with
  the picker. Each check that wrote ended with `reset_demo()`; the state is 3 cycles / 78 pairings / 77 logs (77
  tagged, 77 with times) / 53 profiles, 2496 synthetic answers, 0 real, 0 invitations.

- **Script `046` applied** 2026-12-14 with `psql` (direct connection, password from `.env.local`), right after
  `reset_demo()`. Before: a read-only check (3 / 78 / 77 / 53, 0 real answers, 0 invitations, roster snapshot 53).
  Six teachers added to the demo school, two each to English, Math and Science (8 -> 10), in `public.profiles` and
  `demo_baseline.roster`, taking part in no cycle, so `/admin`'s Participation table shows some department cells
  (a department needs 10 teachers before `037` can show any). After: `015`-`046` and `privacy_verify` pass against
  live (rolled back); state 3 / 78 / 77 / **59 profiles (57 teachers)**, 0 real answers, 0 invitations. On the live
  site as the demo lead, Fall 2025 reads 57 teachers (hosted 56%), English 50 / 50 / 50%, Math visited and debrief
  50%, Science hosted and debrief 50%, the rest hidden. The Culture Scan's headcount is 59, floor 36; waves 1 and 2
  stay released.

- **Wave 7 scripts applied** 2026-12-14 with `psql` (direct connection, password from `.env.local`), in this order:
  `047`, `048`, `049`, then `reset_demo()` and `050` straight away. Before: a read-only check (3 / 78 / 77 / 59, 0 real
  answers, 0 invitations), and live's bodies of every function `048` and `049` redefine matched the scripts they
  supersede (`037`'s `completion_totals` `703b6137…`, `043`'s `professional_learning_totals` `0f77ff93…`, `038`'s
  `launch_survey` and `close_survey`, `039`'s `culture_scan_result`). `048` compared the demo's 6 cycle answers before
  and after (unchanged beyond `taking_part` and `hidden`); `049` stored headcount 53 on the demo's waves 1 and 2;
  `050` moved 32 Fall 2025 submission dates (public and snapshot). After each, every verify from the merged scripts
  (finally `015`-`050` and `privacy_verify`) passed against live, rolled back; the state stayed 3 / 78 / 77 / 59,
  2496 synthetic answers, 0 real, 0 invitations. Over the API `anon` gets `42501` on `my_partner_emails` and
  `visit_pace`. Browser checks from local dev servers against live (read only): the demo teacher's `/dashboard`
  (Fall 2025 ended Dec 20 · 1 of 2 visits done; Grace's card Oct 16 / Oct 17 / submitted Oct 21; "Read the
  debrief" and "Log this visit" work; the Email buttons show the demo note; 1.3 hours in 2025-26); the demo lead's
  `/admin` opens on tile 4 (0 of 36, 59 links), tile 1 12 and 9 of 34, tile 2 33 of 34 with both flat stretches
  shaded, tile 3 33 visits up from 26, taking part 28 / 40 / 51, hours 34.8 / 49.9 / 64.8, 39 / 50 / 30%, tile 4's
  last time 46 of 53, tile 5 Structural up. At phone width every page scrolls 28px sideways because of the demo
  banner (O13, older than this wave).

- **Wave 8 script `051` applied** 2026-12-15 with `psql` (direct connection, password from `.env.local`), right after
  `reset_demo()`. Before: a read-only check (3 / 78 / 77 / 59, `050`'s dates in place, 0 real answers, 0
  invitations, no `pd_credit_requests`), and live's `reset_demo()` `md5(prosrc)` was `043`'s `e1408ffd…`, as `051`
  pins; after, `2cd0cf86…`. `051` wrote the demo's 3 requests to public and `demo_baseline`. Every verify from the
  branch (`015`-`051` and `privacy_verify`) passed against live, rolled back. Over the API `anon` gets `42501` on
  `send_`, `withdraw_` and `decide_pd_credit_request` and on the table. Browser checks from a local dev server
  against live: the demo teacher's card lists Fall 2025 (75 min, Not sent), Spring 2025 (25) and Fall 2024
  (Approved by Morgan Reyes); the review panel names both leads and Grace; send, withdraw and send again worked,
  each dated "Dec 22, 2025" (M9's display rule); as the demo lead `/admin` opened on tile 3 ("Needs you · 3 credit
  requests"); a return with a note and an approval moved them to Decided; the teacher then saw Returned with the
  note and sent again. At phone width no new section overflows (the page's 28px is O13). `reset_demo()` then
  returned `pd_requests_deleted` 3 and the 3 baseline requests were back exactly; state 3 / 78 / 77 / 59, 0 real
  answers, 0 invitations.

- **Wave 9 script `052` applied** 2026-12-15 with `psql` (direct connection, password from `.env.local`), right after
  `reset_demo()`. Before: a read-only check (3 / 78 / 77 / 59, 57 teachers, nothing draft or pending, 0 real answers,
  0 invitations, 3 PD requests, 1 school), live's `reset_demo()` `md5(prosrc)` `051`'s `2cd0cf86…` and
  `completion_totals()` `048`'s `9c1b8d64…` (5925 characters), as `052` pins. The backfill froze the demo's 3 cycles
  at 57; `reset_demo()` is now `2325a0ca…`. Every verify from the branch (`007`, `015`-`052` and `privacy_verify`)
  passed against live, rolled back. Over the API `anon` gets `42501` on `freeze_cycle_teacher_counts` and on
  `cycle_teacher_counts`; the service key's `freeze_cycle_teacher_counts()` returned 0. The daily
  `/api/cron/freeze-cycle-counts` (09:00 UTC) uses the existing `CRON_SECRET`.
- **Wave 9 script `053` applied** 2026-12-15 with `psql` (a function only, no reset around it; before, no
  `suggest_pairing` on live and the state 3 / 78 / 77 / 59). Every verify from the branch (`007`, `015`-`053` and
  `privacy_verify`) passed against live, rolled back; over the API `anon` gets `42501` on `suggest_pairing`. Browser
  checks of task 50 from a local dev server against live, as the demo accounts: `/admin` opens on This cycle with
  the spec's figures (89 / 97 / 26 / 30%, 51 of 57, the district line, pace rows 5+ · 9 … 33 · 34, 1 short); tabs
  switch without a reload and `?tab=` follows; `?tab=approvals`, `?tile=4` and `?tile=1` open their tabs; every
  font size on the page is on the scale; at 390px the tabs wrap to two rows, controls are 44px and only O13's 28px
  overflows (the department grid scrolls in its box after a fix to 40px columns). Writes: Grace's PD hours returned
  with a note (Return disabled while empty), Liam's approved; a Spring 2027 `upcoming` cycle added on `/admin/cycles`
  showed on Plan as 0 of 57; as the demo teacher, suggestions to visit Owen Perez, then Hana Sato (replacing Owen's),
  and to host Jack Martin gave the line "You'd like to visit Hana Sato and host Jack Martin."; Approvals showed 2
  suggestions with tags, Plan "1 more teacher suggested a partner"; "Pair them" moved Plan to 2 of 57 and
  `/admin/pairings` to "1 pairing suggestion is waiting"; the teacher is kept out of `/admin` and reads "PD hours".
  `reset_demo()` then returned `pd_requests_deleted` 2 (before 4 cycles / 80 pairings); state 3 / 78 / 77 / 59,
  nothing pending, 0 real answers, 0 invitations, the 3 PD requests and the 3 counts of 57 back.

**Open:** "Build first" is done (M4 and O6 by the nightly reset); the pre-pilot gate above. **Setup finished 2026-12-13**.
`SUPABASE_DB_PASSWORD` is in `.env.local` again (put back by the developer for the Wave 1 scripts, 2026-12-13).

Next.js 16 (App Router, Turbopack) + React 19 + TypeScript. The app is the repo root (it was `apps/web` in the original monorepo layout; paths below are relative to the root).

## ⚠️ Demo/pilot open access — MUST be reverted before real school data goes live

**This copy's plan (decided 2026-12-13, `docs/REQUIREMENTS.md` O8):** the live site is a sandbox with fake data only; a real
school would get a second Supabase project and deployment of the same code, with demo features off. The open access below
is not kept in the sandbox. It is replaced in **both** copies, so their databases carry the same rules: `/report` is gated
(P8), and on the demo `/login` offers the "Try as" buttons; one-time survey codes (P4) replace `003`/`004`; synthetic
answers exist only in the sandbox's database, so `INCLUDE_SYNTHETIC` is removed (P9). The demo gets two surveys (P5):
wave 1 closed with the synthetic answers, wave 2 open for visitors. Since task 34 (S4) it has three: waves 1 and 2 closed
with synthetic answers (a baseline and a follow-up to compare), wave 3 open for visitors. The checklist below is the
original deployment's.

Deployed to Vercel at `app.mentorful.co` for principal demos and friction-free pilot use. During this phase, access is **intentionally loosened**:

- **`/report` is PUBLIC** — the auth gate was removed so a principal can open the link and it just works. It currently renders **synthetic demo data** behind an amber banner.
- **`/survey` is PUBLIC and anonymously submittable** — pilot teachers take the scan with no login. RLS was opened so the `anon` role can read `survey_items` and insert `survey_responses` (guarded: must reference a valid, not-closed survey + an active item; anonymity preserved; one-submission-per-browser is a client-side `localStorage` guard only — bypassable). **In this copy, retired by `027` (task 20, written, not yet applied):** the survey still needs no sign-in, but takes a one-time code (P4); `003`/`004`'s anon insert policy and `019`'s signed-in one are dropped and INSERT on `survey_responses` is revoked from `anon` and `authenticated`; answers go in only through `submit_survey()`.
- `/dashboard` and `/admin` remain gated.

**Before any real school's data goes live, ALL of the following are required:**
1. **Re-gate `/report`** — restore the `getUser()` gate (and add school/role scoping; it was auth-only, never authorization-scoped).
2. **Wipe the synthetic rows** — `npm run synthetic:clean`, and flip `INCLUDE_SYNTHETIC = false` in `src/lib/report/data.ts`.
3. **Tighten submission** — revoke or restrict the `anon` INSERT policy on `survey_responses` (back to authenticated, or add real rate-limiting/CAPTCHA; RLS cannot rate-limit, and the `localStorage` guard is trivially bypassed).

The open-access RLS changes are in `scripts/003_demo_open_access.sql`. Reverting them is part of the checklist above. In
this copy, item 3 is done by `027` (one-time codes replace the open insert); `anon` keeps SELECT on `survey_items`.

## Pre-pilot gate

Three values are hardcoded to keep the demo working. Each is wrong for a real school, and **none of them fails loudly** — the product renders normally with all three in place, which is precisely why they need a list. The warning above covers the RLS and auth surface; this covers hardcoded values. Both have to clear before a real school sees anything.

Verified against source 2026-08-27.

### 1. `MIN_RESPONDENTS` — `src/lib/report/data.ts:43`

**Done in this copy (task 11, 2026-12-13):** the constant is gone; the floor (30 or 60% of the school's profiles,
whichever is higher), the 5-respondent rule and release after close are enforced in `culture_scan_aggregate()`
(script `023`). The notes below are the original reasoning.

- **Now:** `1`. The report opens as soon as a single response exists. It gates the `below-floor` branch at `data.ts:130`, so with a value of 1 that branch is effectively unreachable.
- **Needs to become:** `>= 30 respondents OR 60% of faculty, whichever is higher`. The `below-floor` branch already exists and renders — only the threshold is wrong. **Blocked on faculty headcount:** the 60% half has no denominator.
- **If shipped as-is:** a school reads dimension means off a handful of responses and small-n noise is presented as culture. It also quietly weakens the anonymity promise — an aggregate over three people is not anonymous in practice, whatever the schema guarantees.

### 2. `INCLUDE_SYNTHETIC` — `src/lib/report/data.ts:36`

**In this copy (decided 2026-12-13, P9/O8):** the flag is removed (task 04, 2026-12-13); synthetic rows live only in the demo sandbox's database, and `/report` shows the amber banner whenever `culture_scan_aggregate` reports `synthetic_n > 0`.

- **Now:** `true`. Every number on `/report` comes from the 50 synthetic respondents. `data.ts:90` applies `.eq("synthetic", false)` *only* when the flag is off.
- **Needs to become:** `false`, **and** the synthetic rows wiped (`npm run synthetic:clean`). Flipping alone is not enough — the rows stay in the table, and any future query that forgets the `synthetic` filter picks them up again.
- **If shipped as-is:** demo data blends into a real school's numbers, marked only by the amber banner that `includesSynthetic` drives on `/report`.

### 3. `FACULTY_PROGRESS` — `src/app/survey/complete/page.tsx:65`

**Removed in this copy 2026-12-13 (requirement S8):** the progress block is gone from the thank-you page rather than
made real, since anonymous answers leave no honest count to show. The notes below are the original reasoning.

- **Now:** `{ finished: 32, total: 50, closes: "Friday" }`. Invented, identical for every teacher who finishes, and always claims the scan closes Friday.
- **Needs to become:** a real count of distinct respondents over a real faculty headcount, with the close date read off `surveys`. Two blockers: headcount isn't modelled (no denominator), and the numerator **cannot** be read from the browser — `survey_responses` has no SELECT policy, so a real count needs a server route using the service key that returns an aggregate only, never rows.
- **If shipped as-is:** a teacher is told 32 of 50 colleagues have finished when the true number might be 3. This is the screen immediately after she is asked to trust the privacy promise, so being caught inventing a number here costs more than the number is worth.

### Faculty headcount is the shared blocker — model it, stop routing around it

It now blocks **two of the three**: the 60% half of `MIN_RESPONDENTS`, and the denominator of `FACULTY_PROGRESS`. Each was routed around separately — the floor dropped to `1`, the progress bar hardcoded — and each workaround is now its own thing to remember, find, and undo.

Modelling it is small: a headcount on `schools`, or a real staff roster if the faculty map ends up needing one anyway. Doing it once retires both workarounds and switches the `below-floor` branch back on. Continuing to route around it means a third stub the next time something needs a denominator, and the stubs are individually cheap in a way that hides how they add up.

**The merge is about to supply this.** Step 3 lands 50 faculty rows in `profiles`, school-scoped, with `is_demo` separating generated identities from real ones — which is the staff roster, and therefore the denominator. Both workarounds become removable in the same pass. Do not let that pass end without removing them, or the roster arrives and the stubs stay anyway.

## Where we left off (2026-09-07)

### Open items — read these first

- **The Neon → Supabase merge is DONE** (Steps 1–5, 2026-09-06 → 09-12). **One database; Prisma and Neon are removed.** Only Step 6 remains — decommission the Neon instance and drop `DATABASE_URL` from Vercel — and that is post-soak cleanup, not urgent, since no code reads it. See "Neon → Supabase merge" below, which supersedes anything else in this file about Prisma, about `conversation_logs` not existing, or about `survey_responses` holding only synthetic rows.
- **The `invites` policy is broken and blocks roster work.** It errors instead of denying (`42501 permission denied for table users`) — a policy predicate reaches into `auth.users` as the calling role. Same class of bug as the one `004` fixed. Fix it in Step 2.
- **`006` is written but NOT applied.** Until it is, v2 and v3 items cannot coexist, so no v3 can be seeded. `005` is applied and confirmed firing.
- **The `pg_constraint` confirmation for `006`.** `006` is written against the inference that `survey_items_position_key` is a single-column unique on `position` — PostgreSQL's default name for `<table>_<column>_key`, where a composite would have been `survey_items_instrument_version_position_key`. Strong, but record the actual query output here once you have it rather than leaving this as an inference. (Query C in the Step 0 catalog covers it.)
- **The participation floor is not really enforced.** `MIN_RESPONDENTS = 1` in `src/lib/report/data.ts`. The documented rule (>= 30 respondents or 60% of faculty, whichever is higher) is a TODO there — faculty headcount isn't modelled, so today the report opens as soon as any response exists. **Merge Step 3 lands 50 faculty rows in `profiles`, which is the denominator this has been blocked on** — see the headcount section above.
- **`INCLUDE_SYNTHETIC = true`.** Every number on `/report` is generated. Flip it and wipe the synthetic rows before any real school sees the page. Note this is no longer an all-or-nothing choice: **52 real rows now exist** (2 respondents), so flipping the flag makes `/report` render off n=2 — which at `MIN_RESPONDENTS = 1` would be presented as a school's culture. The floor and the flag have to move together.

### State

- Magic-link auth working end to end: `/login` → email → `/auth/callback` → `/dashboard`.
- **Culture Scan v1 → v2 complete.** The instrument is now the 4-dimension social-capital scan (structural / relational / cognitive / efficacy, 26 items, reverse on positions 5/11/21/25). `survey_items.instrument_version = 2`. `surveys` gained a `wave int` column for delta-readiness (baseline vs re-measure). `survey_responses` did **not** change — long format with anonymous respondent token was already correct.
- **Survey-taking flow works end to end.** `/dashboard` shows a Culture Scan card with status (Not started / In progress / Completed). `/survey` presents the 26 items across 4 sections in dimension order (no dimension header shown — biases answers), Back/Next gated on all items answered, submit writes 26 rows to `survey_responses` in one insert. **Real submissions exist again.** As of 2026-09-06 `survey_responses` holds 1352 rows: 1300 synthetic (50 respondents) and **52 real (2 respondents, `synthetic = false`, submitted 2026-08-02 and 2026-09-01)**. An earlier note here said the only rows were synthetic; that stopped being true in August. The `synthetic = false` path is testable without re-taking the survey.
- **Report engine: synthetic data, validated math, and the deck are all built.** 50 synthetic respondents seeded; dimension means / Pearson / partial-correlation math verified. `/report` renders six 16:9 slides (intro, dimension means, network, efficacy–structure gap, start here, actions) with a PNG/PDF/CSV export toolbar (whole deck only; the per-slide SVG/PNG buttons were removed 2026-12-15). All aggregation runs server-side with the service key — the anon/authenticated role literally cannot read `survey_responses`.
- **The instrument is frozen and committed**, with a canonical definition and a hash to prove it hasn't drifted. See "The instrument is frozen" above. This is the prerequisite for a meaningful wave-2 delta.
- **Branding and theme done** (`cc540bd`): shared `SiteHeader` on `/`, `/login`, `/survey`, `/report`; real title/template/description replacing the create-next-app defaults; 256px logo favicon; the scaffolded dark-mode block removed and `color-scheme: light` declared, since the report palette and exported slides are authored for light surfaces.
- **Landing, login, and check-email screens ported** (`67d84d8`) from the `app-screens` prototype: navy hero with demo cards on `/`, two-column `/login` with the Culture Scan orientation panel, and a styled check-email state with resend and start-over. App typography is Lora / Public Sans / JetBrains Mono on a warm paper surface, matching mentorful.co. Live at `app.mentorful.co`.
- **Merge Step 1 done** (`007`, 2026-09-06): identity decoupled via `profiles.auth_user_id`, the three empty tables reshaped to receive Neon's data, `concern_domain` enum created, `surveys.item_ids` dropped, `002` retired. Login verified after.
- **Merge complete through Step 5** (2026-09-12). One database; Prisma and Neon removed.
- **Next up:** the pre-pilot gate at the top of this file — `MIN_RESPONDENTS`, `INCLUDE_SYNTHETIC`, `FACULTY_PROGRESS`. Step 3 supplied the faculty headcount all three were blocked on. `006` is also still open and independent of the merge.

## Database

**Supabase is the live DB.** Project: `https://kxcjmsqjogaoaiazucsk.supabase.co`. **Nine** tables: `schools`, `profiles`, `cycles`, `pairings`, `conversation_logs`, `invites`, `surveys`, `survey_items`, `survey_responses`. **RLS is on with policies everywhere** as of `009` (2026-09-07) — the survey tables, `profiles`/`schools`, and the four merged tables. None of them is empty any more: `profiles` holds 54 rows (50 migrated + 4 real), `cycles` 1, `pairings` 32, `conversation_logs` 32, `survey_responses` 1352.

Schema changes are hand-run SQL, kept in `scripts/*.sql` and numbered. Applied so far:
- `001_add_synthetic_column.sql` — `survey_responses.synthetic boolean not null default false`, plus an index on `(survey_id, synthetic)`. **Every report query must filter on `synthetic`.**
- `002_fix_survey_item_resolution.sql` — **RETIRED. Never applied — do not apply it.** The Step 0 reconciliation (2026-09-06) proved it never ran: `surveys.item_ids` was still present holding `[0,1,2,3,4,5,6,7]`, and `surveys.instrument_version` did not exist, even though this list claimed 002 was applied. Its `instrument_version` half was superseded by `005` (see "Item resolution" below — pinning the version on the survey is now redundant). Its one real effect, dropping the dead `item_ids`, was folded into `007`.
- `003_demo_open_access.sql` — **demo/pilot only.** Opens `anon` SELECT on `survey_items` and guarded `anon` INSERT on `survey_responses`. Must be reverted before real data (see the open-access warning at the top).
- `004_fix_anon_submit_guard.sql` — **required with 003.** Fixes a bug where 003's insert `WITH CHECK` read `surveys` (which anon can't SELECT), rejecting every anonymous submission. Replaces the check with a `SECURITY DEFINER` function `survey_is_open()`. Revert alongside 003.
- `005_instrument_version_invariant.sql` — **applied 2026-07-30.** A `DEFERRABLE INITIALLY DEFERRED` constraint trigger enforcing that every row with `active = true` shares one `instrument_version`. Confirmed firing with errcode `23514`. This is what makes `active = true` sufficient on its own everywhere — see "Item resolution" below. Adds no table and no new anon-readable surface.
- `006_position_unique_per_version.sql` — **WRITTEN, NOT YET APPLIED.** Replaces the global `unique (position)` (`survey_items_position_key`) with `unique (instrument_version, position)`. Until this is applied, v2 and v3 items **cannot coexist as rows**, so seeding a v3 fails on the first insert and 005's deferrable swap protects a state the schema can't reach. Apply 005 first. Before applying, confirm the existing constraint really is single-column:

```sql
select conname, pg_get_constraintdef(oid)
  from pg_constraint
 where conrelid = 'public.survey_items'::regclass and contype in ('u','p');
```

- `007_merge_neon_schema.sql` — **applied 2026-09-06.** Step 1 of the Neon → Supabase merge. Schema only; no RLS, no data. ⚠️ Its `cycles_status_check` block was a **no-op** — see "Status vocabularies" below. See "Neon → Supabase merge" for the rest.
- `007_verify.sql` — read-only verification for 007. Not a migration.
- `008_dimension_enum.sql` — **applied 2026-09-07.** `survey_items.dimension` text → `culture_dimension` enum. Instrument hash unchanged.
- `009_rls_merged_tables.sql` — **applied 2026-09-07.** Step 2: RLS + policies on `cycles`/`pairings`/`conversation_logs`/`invites`, the `SECURITY DEFINER` helpers, the `invites` `auth.users` fix, and school/admin assignment for the 4 real profiles. Its `concern_domain_counts()` is redefined by `044` (every domain, zero included); do not re-run 009's function after `044`.
- `010_drop_profiles_id_fkey.sql` — **applied 2026-09-07.** Drops the `profiles.id` → `auth.users(id)` FK that 007 left behind, completing the identity decoupling.
- `011_conversation_logs_pair_private.sql` — **applied 2026-09-08.** Closes an admin read leak on `conversation_logs` and consolidates duplicate read policies on `profiles`/`cycles`/`pairings`. See "The conversation_logs leak" below. Verified: admin-visible logs went **32 → 0**.
- `015_profiles_self_update_columns.sql` — **applied 2026-12-13 to this copy's project** (requirement A7). Replaces table-wide UPDATE on `profiles` with a column grant: a user may update only name, department, years teaching, teaching style, inspiration, tags, `onboarding_complete` and `updated_at` on their own row. `role`, `school_id`, `email`, `id`, `auth_user_id` and `is_demo` are locked, and so is any column added later until it is granted. Self-asserts its end state. `015_verify.sql` tests it as a teacher, rolled back.
- `016_drop_loose_write_policies.sql` — **applied 2026-12-13 to this copy's project** (requirements V7, C8, A8). The write-side twin of `011`: drops "teachers can insert logs" (any teacher could insert a submitted log for any pair) and "teachers can request pairings" (any teacher could insert an approved pairing), replacing the latter with "teacher requests own pairing" (pending, self as host or visitor and `requested_by`, both people in your school). Also drops the dead `is_admin()` policies on `pairings`/`surveys` and the function. Asserts the end state. `016_verify.sql` tests it, including the app's draft-then-submit path and admin approval.
- `017_log_integrity.sql` — **applied 2026-12-13 to this copy's project** (requirements V8, V9). Replaces the single-column `pairing_id` foreign key on `conversation_logs` with one over (pairing, host, visitor, school, cycle), MATCH FULL, so a log's people must be its pairing's; the insert policy also requires an approved pairing. Only the author updates a draft ("author updates own drafts"), and a column grant limits updates to domain, the four text fields, status and submitted_at. Side effect: a pairing's people, school or cycle cannot change once it has logs. `017_verify.sql` tests it.
- `018_anon_access.sql` — **applied 2026-12-13 to this copy's project** (requirement P7, widened). `anon` keeps only SELECT on `survey_items`, INSERT on `survey_responses` and EXECUTE on `survey_is_open()`; defaults make new functions, tables and sequences closed to it. Policies that applied to every role now apply to `authenticated`; `authenticated` loses TRUNCATE/REFERENCES/TRIGGER. **Reverting 003/004 later means also revoking those two anon grants.** `018_verify.sql` tests it.
- `019_write_rule_audit.sql` — **applied 2026-12-13 to this copy's project** (requirements C9, S9: the write-rule audit). Signed-in survey answers need an open survey and an active item; pairing writes (teacher request, admin insert and update) need the cycle and both people in the caller's school. **Supersedes 016's pairing policy: do not re-run 016 after 019**, or the teacher-request policy loses its cycle check. `019_verify.sql` tests it.
- `020_drop_duplicate_pairing_key.sql` — **applied 2026-12-13 to this copy's project** (requirement C4); a duplicate pairing is still refused, and `016`/`017`/`019` verify pass after it. Drops the second, identical `UNIQUE (cycle_id, host_id, visitor_id)` on `pairings` (`pairings_cycle_id_teacher_a_teacher_b_key`), chosen by definition, keeping `pairings_cycle_host_visitor_key`. Asserts exactly one remains. Changes no rows.
- `021_demo_reset.sql` — **applied 2026-12-13 to this copy's project** (requirements M4, O6). Snapshots the demo school
  (1 cycle, 34 pairings, 33 logs, the two demo profiles' editable columns) into schema `demo_baseline` (not exposed by
  the API; `service_role` only) and adds `public.reset_demo()` (`service_role` only), which rebuilds cycles, pairings and
  logs from it, restores the demo profiles, and deletes the school's invites and `synthetic = false` survey answers, in
  one transaction. Refuses to snapshot unless the school is in its seed state. **Re-running it retakes the snapshot**, so
  only re-run right after a reset. Called nightly by `/api/cron/reset-demo`. `021_verify.sql` tests it (a bad night,
  including deleting the cycle; rolled back). **Superseded by `035`: do not re-run `021` after `035`** (it would drop
  the roster snapshot and redefine the reset without it); re-run `035` instead.
- `025_score_in_database.sql` — **applied 2026-12-13 to this copy's project** (requirement S7). A `BEFORE INSERT OR UPDATE` trigger on
  `survey_responses` (`survey_responses_score`, function `score_survey_response()`, `SECURITY DEFINER`, nobody may call
  it directly) sets `scored_value = scale_min + scale_max - raw_value` for a reverse question and `raw_value` otherwise,
  overwriting whatever the client sent. It runs before the insert rules and `NOT NULL`, so a client may leave the
  column out. Refuses to run if any stored answer already breaks the rule (it never rewrites answers). Asserts its end
  state; safe to re-run. `025_verify.sql` tests it as anon, a teacher and the service key (rolled back).
- `026_response_school_from_survey.sql` — **applied 2026-12-13 to this copy's project** (requirement S6; task 15). A `BEFORE INSERT`
  trigger on `survey_responses` (`survey_responses_school`, function `response_school_from_survey()`, `SECURITY
  DEFINER`, nobody may call it directly) sets `school_id` from the row's survey, overwriting whatever the client sent,
  so a client may leave it out (the survey page now does). A survey with no school is refused (`23514`); an unknown
  survey is left to the insert rules and the foreign key. Fires before `025`'s `survey_responses_score` (name order;
  asserted). Refuses to run if any stored answer is filed under another school than its survey's (it never rewrites
  answers). Asserts its end state; safe to re-run. `026_verify.sql` tests it as anon, a teacher and the service key
  (rolled back). The app's survey page needs it: without it, an answer with no `school_id` fails `NOT NULL`.
- `031_faculty_directory.sql` — **applied 2026-12-13 to this copy's project** (requirement T5). Colleagues read the view
  `public.faculty_directory` (id, school, name, department, strength tags, teaching style, archetype, `is_demo`), never
  the `profiles` table. The view runs with its owner's rights and filters to `my_school_id()` itself (the Supabase
  linter flags it; deliberate); SELECT for `authenticated` only, so it cannot be written through. Drops "same school
  reads profiles": `profiles` keeps only "read own profile". Also recreates `019`'s three pairing write policies with
  the people count read from the view, since through the table it would see only the caller's own row. **Do not
  re-run 019 after 031**: it would put the table count back and refuse every pairing write. `031_verify.sql` tests it.
  **Redefined by `040`** (the view gains `role`, the policies count teachers); do not re-run `031` after `040`.
- `022_culture_scan_aggregate.sql` — **applied 2026-12-13 to this copy's project** (requirements P6, P8, O3). Adds
  `public.culture_scan_aggregate(p_survey)` (`SECURITY DEFINER`, `authenticated` only): for a school admin and a survey
  of their own school, returns jsonb `{n, dropped, synthetic_n, dimensions: [{dimension, items, mean, sd}], covariance}`,
  computed as `src/lib/report/stats.ts` does (mean of active items per respondent and dimension, listwise drop, sample
  SD and covariance). Anyone else gets `42501`. Totals only; `survey_responses` stays unreadable. `/report` needs it,
  through the session client. Ends with a schema cache reload. `022_verify.sql` checks the reference numbers as the
  demo lead and the refusals (rolled back).
- `032_claim_profile.sql` — **applied 2026-12-13 to this copy's project** (requirement A5). Adds `public.claim_my_profile()`
  (`SECURITY DEFINER`, `authenticated` only, no arguments), which `/auth/callback` calls after every sign-in. It returns
  `linked` (the login already has a profile), `claimed` (exactly one profile with `lower(email) = my_email()`,
  `auth_user_id` null and `is_demo` false: now linked), `none`, or `ambiguous` (more than one: nothing linked; the
  callback sends the reader to `/dashboard?notice=roster-ambiguous`). A profile linked to another login is never
  touched. Serialised per email by an advisory lock. No table, policy or table grant changes; `015`'s lock on
  `auth_user_id` still holds outside the function. Asserts its end state; safe to re-run. `032_verify.sql` (rolled back).
  **Redefined by `033`** (A9: a confirmed email is required); do not re-run `032` after `033`.
- `023_report_release_floor.sql` — **applied 2026-12-13 to this copy's project** (requirements P11, P2, P1, P5; task 11). Redefines
  `survey_is_open()` as "exists and not closed", closed = `status = 'closed'` or `closes_at <= now()` (before, only
  `closes_at` counted; a draft is open), keeping `anon`'s EXECUTE. Redefines `culture_scan_aggregate()` with the same
  gate and arithmetic plus `status`, `headcount` (every profile in the school) and `floor` (max(30, ceil(0.6 ×
  headcount))): `open` while `survey_is_open()` is true and `below-floor` when closed under the floor return the
  counts only; `released` returns everything, with `covariance` null under 25; under 5 respondents the function
  raises rather than return dimension results (P1). Asserts its end state; safe to re-run. **Run `npm run
  demo:setup` straight after it on live** (closes the demo's wave 1, adds the open wave 2); locally,
  `scripts/local-db.sh demo-surveys <port>`. `023_verify.sql` needs those surveys (rolled back); `022_verify`'s
  reference numbers also need wave 1 closed from then on. **`culture_scan_aggregate()` is redefined by `039`** (its
  arithmetic moved, unchanged, into a private helper); do not re-run `023` after `039`.
- `030_draft_tag_editable.sql` — **applied 2026-12-13 to this copy's project** (requirements V4, V14; task 17). Adds `strategic_tag` to
  `017`'s UPDATE column grant on `conversation_logs`, so the author can fix a draft saved without a tag (the app's Edit,
  `updateDraft`). `017`'s policy still limits updates to the author's own drafts. Asserts the column list is exactly
  `017`'s eight plus `strategic_tag`. **Do not re-run `017` after `030`**: it revokes UPDATE and re-grants its own eight
  columns, dropping `strategic_tag`. The app's Edit needs `030` on live first. `030_verify.sql` (rolled back).
- `privacy_verify.sql` — not a migration (task 10, requirement O5). The privacy checks no numbered verify makes (P1 for
  conversation logs, P3, P7, P9, P12), rolled back, with a map of where each of P1 to P9 and P12 is tested. P12
  (task 28) is a catalogue check: anon's privileges on everything in `public` and `graphql_public` must be exactly
  the survey's (after `027`), so a new object left open fails it without being listed. `npm run test:db -- <port>`
  (`scripts/local-db.sh test`) builds a throwaway database, runs every `VERIFY` script and this one, then removes it;
  non-zero exit naming what failed, logs kept. Must pass before a task is finished (`docs/tasks/README.md` rule 10).
- `033_roster_functions.sql` — **applied 2026-12-13 to this copy's project** (requirements A4, A10, A9; task 14). Three `SECURITY
  DEFINER` functions, `authenticated` only, each `42501` unless `is_school_admin()`: `add_to_roster(email, first, last,
  department, role)` inserts a roster row in `my_school_id()` (new id, `lower(trim(email))`, `auth_user_id` null,
  `is_demo` false, role `teacher`/`admin`; `22023` for an empty email or name or another role, `23505` for an email
  already on a profile of the school); `set_member_role(profile, role)` (never your own row, `42501`; another school's
  or a missing row, `P0002`); `school_roster()` (every profile of the school with email and `signed_in`), which is how
  `/admin/people` sees emails while `profiles` stays own-row. Also redefines `claim_my_profile()` to return `none`
  unless `auth.users.email_confirmed_at` is set (A9). No table, policy or table grant changes. The nightly reset does
  not undo roster rows or role changes until `035` (task 19). `033_verify.sql` (rolled back; its unconfirmed-login
  case prints SKIP where postgres can't update `auth.users`). **`set_member_role()` is redefined by `045`**; do not
  re-run `033` after `045`.
- `034_log_strength_tags.sql` — **applied 2026-12-13 to this copy's project** (requirement V3; task 18). Adds
  `conversation_logs.strength_tags jsonb` with a CHECK (`conversation_logs_strength_tags_check`: null, or a JSON array
  of 1-12 strings, each 1-40 characters; the app's `MAX_STRENGTH_TAGS`/`MAX_STRENGTH_TAG_LENGTH` in
  `src/lib/log-content.ts` match), and `grant update (strength_tags)` to `authenticated`. Asserts the column, the CHECK,
  table-wide INSERT, and the update column list (`017`'s, `030`'s and `strength_tags`). Safe to re-run; after it,
  re-running `030` fails its exact-list check (changes nothing). **Does not touch `reset_demo()`**: `021_verify` fails
  until task 19's `035` retakes the snapshot (the reset itself still runs; restored logs have null tags). The dashboard
  selects the column, so `034` must be on live before the code, or the journal comes back empty.
- `035_demo_reset_wave2.sql` — **applied 2026-12-13 to this copy's project** (requirement M4, README rule 9; task 19). The nightly reset
  covers Wave 2's writes. Preflight: `021`'s seed-state checks plus 53 profiles in the demo school, the two seed admins
  (Morgan Reyes, Imani Ellis), no `strength_tags`, and every row equal to the current snapshot (cycle status and
  `strength_tags` aside). Sets the demo cycle (Fall 2025) to `active` (task 16's requests land in it), re-takes
  `demo_baseline`'s cycles, pairings and logs wholesale (so `strength_tags` is in), and adds `demo_baseline.roster`
  (id, role, names, department, email of the school's 53 profiles). Redefines `reset_demo()`: also restores
  `strength_tags`, deletes profiles of the school not in the roster (a visitor's `add_to_roster` rows, claimed or not;
  no auth user is deleted), and puts every roster row's role, names, department and email back; returns
  `profiles_deleted` too. `auth_user_id` and `updated_at` are not restored. Apply after `033` and `034`, the same day,
  right after calling `reset_demo()` and removing any test roster rows. **Re-running it retakes the snapshot**; only
  right after a reset. `035_verify.sql` (a bad night through the app's rules; rolled back), then `021_verify.sql`.
  **Redefined by `027`**: after re-running `035`, re-run `027`, then `038`. **After `041`, re-running `035` fails its preflight (it
  expects one cycle) and changes nothing.**
- `027_survey_codes.sql` — **applied 2026-12-14 to this copy's project** (requirements P4, S10; task 20). One-time survey codes, and the
  open insert retired. Apply it right before the task 20 code goes live: from then on the old survey page's direct insert
  is refused. Preflight: `pgcrypto` in schema `extensions` (asserted, never created), `023`, `025`/`026`'s triggers and
  `035`'s `reset_demo()` present, `survey_responses` owned by the script's role without FORCE RLS.
  * Schema `survey_private` (no API role has USAGE; not exposed): `keys`, one row of two random 32-byte keys (`k_nonce`,
    `k_mac`) made once and never changed by a re-run; `send_key`, zero or one row, the SHA-256 hex of the server's
    `SURVEY_SEND_KEY` (task 21's setup fills it; every `issue_*`/`withdraw_*` call is refused while it is empty);
    private helpers `token_nonce`, `code_for_nonce`, `code_is_valid` (nobody may call them).
  * `public.survey_invitations` (id, survey, profile, `token_hash` unique, `created_at`; one per survey and profile) and
    `public.survey_codes_used` (survey, `code_hash`; **no timestamp column**). RLS on, no policies; `anon` and
    `authenticated` hold nothing; `service_role` holds exactly SELECT (survey_id) and DELETE (for `reset_demo()`).
  * The code for a token t of survey s: `nonce = hex(hmac(t, k_nonce))`, `code = nonce || hex(hmac(s || ':' || nonce,
    k_mac))`, 128 hex characters. The database stores only the token's hash, so it cannot recompute anyone's code.
  * Functions, all `SECURITY DEFINER`: `survey_link_for(token)` (anon, authenticated; VOLATILE so the API takes it by
    POST only; writes nothing, never reads the caller) returns (survey_id, code) or nothing for an unknown token or a
    closed survey. `submit_survey(survey, code, answers)` (anon, authenticated): open survey (else `P0001`), valid code
    (`22023`), answers exactly the active questions with 1-6 (`22023`), the code's hash recorded once (`23505`, re-raised
    without the hash), 26 rows with a respondent uuid made there and `synthetic = false` (`026`/`025` set school and
    score). `issue_survey_invitation(survey, profile, send_key)` (authenticated): `42501` unless a lead of the survey's
    school with the right send key; `22023` for a closed survey or a person not on the roster with an email; `23505` if
    already invited; returns the token once. `withdraw_survey_invitation(...)` (same `42501` checks) deletes one.
    `survey_invitations_sent(survey)` (authenticated, leads of that school) returns profile ids only.
    `demo_survey_code(survey)` (service_role only) mints a code from a random nonce and stores nothing.
  * Drops every INSERT/ALL policy on `survey_responses` (enumerated) and revokes INSERT from `anon` and `authenticated`.
    `anon` ends with exactly SELECT on `survey_items` and EXECUTE on `survey_is_open`, `survey_link_for` and
    `submit_survey` (asserted). **Do not re-run `018`, `019` or `023` after `027`**: their end-state checks expect the
    old open insert, so they fail (and change nothing).
  * Rule 9: `reset_demo()` is `035`'s exactly (asserted) plus deleting the demo school's surveys' invitations and used
    codes, returning `survey_invitations_deleted` and `survey_codes_used_deleted`; the snapshot is untouched (asserted).
  Safe to re-run (keys kept). Ends with a schema cache reload. `027_verify.sql` (rolled back). Known and accepted: P15.
  **Redefined by `038`**: after re-running `035`, re-run `027`, then `038`. Re-running `027` alone after `038` fails
  its own check and changes nothing.
- `028_strategic_alignment.sql` — **applied 2026-12-14 to this copy's project** (requirements D3, D7; task 22). Adds
  `public.strategic_alignment(p_cycle)` (`SECURITY DEFINER`, `stable`, `authenticated` only, `42501` unless
  `is_school_admin()` and the cycle is in `my_school_id()`): jsonb `{submitted, aligned, priority}` for the cycle's
  submitted records, aligned = tag equal to the cycle's `strategic_priority` after `normalise_tag()` (lower case,
  whitespace runs collapsed, trimmed). Both counts null under 5 submitted records (P1); `aligned` and `priority` null
  when the cycle has no priority. Also adds `public.normalise_tag(text)` (immutable; nobody but its owner may execute
  it). `/admin` needs it for "Aligned to priority" (it shows "n/a" without it). Adds functions only; safe to re-run;
  ends with a schema cache reload. `028_verify.sql` (rolled back; calls `reset_demo()` first). **`strategic_alignment()`
  is redefined by `044`**; do not re-run `028` after `044`.
- `029_completion_totals.sql` — **applied 2026-12-14 to this copy's project** (requirements C5, D1; task 23). Adds
  `public.completion_totals(p_cycle)` (`SECURITY DEFINER`, `stable`, `authenticated` only, `42501` unless
  `is_school_admin()` and the cycle is in `my_school_id()`): jsonb `{teachers, hosted, visited, debrief, complete,
  visits, departments: [...]}` from submitted records. Teachers = the school's profiles with `role = 'teacher'`;
  hosted / visited = host / visitor of an approved pairing of the cycle with a submitted record; debrief = wrote a
  submitted record (`logged_by`); visits = such pairings; department null is "Unassigned". Every count but `teachers`
  and `visits` is null under 5 (P1). `/admin` needs it for Participation and Visits ("n/a" without it). Adds a
  function only; safe to re-run; ends with a schema cache reload. `029_verify.sql` (rolled back; calls `reset_demo()`
  first). **Redefined by `037`**; do not re-run `029` after `037`.
- `036_cycle_dates_check.sql` — **applied 2026-12-14 to this copy's project** (requirement C10; task 24). Adds `cycles_dates_check
  CHECK (starts_at is null or ends_at is null or ends_at > starts_at)` to `cycles`. Preflight: refuses, naming them,
  if any cycle already ends on or before its start (changes no rows; on live, apply right after `reset_demo()`, which
  removes any cycle a visitor added). Guarded by definition, not name: a CHECK with this definition under any name
  means nothing to do; `cycles_dates_check` with another definition stops it. Asserts exactly one such validated
  CHECK. `reset_demo()` is unaffected (the demo cycle runs 2025-09-01 to 2025-12-20). `/admin/cycles` maps the
  `23514` to the form's own message, and works before or after the script. `036_verify.sql` (rolled back).
- `037_completion_complement.sql` — **applied 2026-12-14 to this copy's project** (requirement P14, with P1; task 29). Redefines
  `029`'s `completion_totals(p_cycle)` (same gate, counting rules, `SECURITY DEFINER`, `stable`, `authenticated`
  only) so a count can't give one person away by complement or subtraction. Each of hosted, visited, debrief and
  complete, school-wide and per department, is null when it is under 5 (`"few"`), when fewer than 5 are left out
  (`"most"`; a group of under 10 is `"few"`), or, per measure, when exactly one department cell would otherwise be
  hidden while the school's is shown: then the shown department cell with the smallest count (ties by name, collate
  `"C"`) is hidden too (`"secondary"`). A `hidden` object next to the counts names the reason for each null (`{}`
  when none). `teachers` and `visits` stay shown. Departments sort by name, collate `"C"`, "Unassigned" last. In the
  demo every department has under 10 teachers, so every department cell is hidden (English, Math and Science's
  hosted, visited and debrief as `"most"`); the school-wide figures are unchanged. `/admin` reads `hidden` and works
  with `029`'s shape too (every null reads "fewer than 5"). Asserts its end state; safe to re-run; ends with a schema
  cache reload. `037_verify.sql` (rolled back; calls `reset_demo()` first); `029_verify.sql`'s department figures
  expect it. **Redefined by `048`** (adds `taking_part`); do not re-run `037` after `048`.
- `039_school_culture_scan.sql` — **applied 2026-12-14 to this copy's project** (requirement T2; task 33). Teachers see the four
  dimension means of their school's latest released survey. Moves the body of `023`'s `culture_scan_aggregate()` after
  its gate, word for word (school passed in), into `survey_private.culture_scan_result(survey, school)` (nobody but
  its owner may execute it; `survey_private` has no API USAGE), and redefines `culture_scan_aggregate()` as `023`'s
  gate plus that helper, so its answers are unchanged (`022_verify`/`023_verify` pass as they are). Adds
  `public.school_culture_scan()` (`SECURITY DEFINER`, `stable`, `authenticated` only; `42501` without a profile and
  school): of the caller's school's surveys that are not open, in the report's newest-first order (wave, closes_at,
  created_at, descending, nulls last), the first the helper calls `released`, as jsonb `{survey_id, wave, n,
  synthetic_n, dimensions: [{dimension, mean}]}`; jsonb null when none is released. No SDs, covariance or deck (the
  report stays the lead's, P8). Changes no table, policy or row; safe to re-run; ends with a schema cache reload.
  Re-running `027` after it still passes (its `survey_private` check covers every function there, by privilege, not
  name). `/dashboard` calls it on the session client and shows nothing without it. `039_verify.sql` (rolled back;
  pins no survey, so it passes before and after task 34's follow-up wave). **`culture_scan_result()` is redefined by
  `049`** (the stored headcount); do not re-run `039` after `049`.
- `038_launch_close_survey.sql` — **applied 2026-12-14 to this copy's project** (requirement S4, part 2; README rule 9; task 35).
  Before it `authenticated` had no write path to `surveys` (`016` dropped the seed's "admins can manage surveys";
  the only policy is "school members can read surveys"; Supabase's default INSERT/UPDATE/DELETE grants remain, so a
  direct insert is refused by RLS and an update or delete matches nothing). Adds two `SECURITY DEFINER` functions,
  `authenticated` only, `42501` unless `is_school_admin()`:
  * `launch_survey(p_closes_at timestamptz default null)` returns the new survey's id: the next wave of the School
    Culture Scan for `my_school_id()` (highest + 1, or 1; serialised per school by an advisory lock), status
    `active`, named "School Culture Scan", the optional close date (`22023` unless in the future). The template is
    the instrument; nothing else is configurable.
  * `close_survey(p_survey)` sets `status = 'closed'` and `closes_at = now()`. `42501` for another school's survey
    or a missing one ("That survey isn't one of your school's.") and for any survey of the demo school ("Surveys
    can't be closed in the demo; a school lead closes them here"): the demo school is the one whose surveys are in
    `demo_baseline.surveys`, not an id in the function. `22023` if already closed (`survey_is_open()` false).
  * Rule 9: snapshots the demo school's surveys into `demo_baseline.surveys` (id, wave, status, closes_at, name;
    `service_role` SELECT only), refusing unless they are task 34's three (by id, wave and status; waves 1 and 2
    closed in the past, wave 3 open), with 1300 and 1196 synthetic answers and no real answers, invitations or used
    codes. Redefines `reset_demo()` as `027`'s exactly (asserted) plus: delete the demo school's surveys not in the
    snapshot (their answers, invitations and used codes first, explicitly), put every snapshot survey's wave, status,
    closes_at and name back, and return `surveys_deleted`.
  Changes no policy or grant on `surveys` (asserted). Apply right after `reset_demo()`, once task 34's demo data is on
  live. **Re-running it retakes the snapshot**; only right after a reset. To retake the whole demo snapshot: `035`
  (never `021`), then `027`, then `038`. Ends with a schema cache reload. `038_verify.sql` (rolled back). The app's
  `/admin/survey` needs it ("isn't set up on this site yet" without it). **`reset_demo()` is redefined by `043`** (`038`'s body plus restoring the demo's activity times); after `043`, re-running `038` fails its own check and changes nothing. **`launch_survey()` and `close_survey()` are
  redefined by `049`** (they set `surveys.headcount`).
- `040_faculty_teachers.sql` — **applied 2026-12-14 to this copy's project** (requirements C11, D8; task 37). Faculty = profiles with
  `role = 'teacher'`; school leads are never paired and are not on the map or in `/admin`'s faculty cards.
  Preflight: refuses, naming them, if any pairing in any school has a host or visitor who is not a teacher (changes no
  rows; on live, apply right after `reset_demo()`). `faculty_directory` gains `role` as its last column (`create or
  replace view`, `031`'s options, owner, filter and grants). Enumerates, echoes and drops the pairings write policies
  and recreates `031`'s three ("teacher requests own pairing", "admin writes pairings", "admin updates pairings") with
  the people count `... where p.id in (host_id, visitor_id) and p.role = 'teacher') = 2`. Asserts the view's ten
  columns, its options and privileges, and exactly those three policies each counting two teachers; safe to re-run;
  ends with a schema cache reload. C12: a pairing whose person is later made a lead can't be approved, rejected or
  changed; since `045` (applied 2026-12-14) `set_member_role()` refuses to make a lead of someone in a pending
  pairing, so a request can't get stuck that way. **Do not re-run `031` after `040`**: its `create or replace view` can't drop `role`,
  so it fails and changes nothing. `040_verify.sql` (rolled back); `031_verify.sql` passes before and after. The app
  needs it on live first: the map, `/admin`'s faculty cards and the pairing form read `faculty_directory.role`.
- `041_demo_history.sql` — **applied 2026-12-14 to this copy's project** (requirement M1; task 38). Apply on live after `040`, right
  after a `reset_demo()`. Two earlier, finished cycles for the demo school, added to `public` and to `demo_baseline` in
  one transaction (no change to `reset_demo()`): Fall 2024 (2024-09-03 to 2024-12-20, priority Belonging, 18 pairings)
  and Spring 2025 (2025-01-21 to 2025-05-30, Assessment Literacy, 26), both `complete`, academic year 2024-25. One
  submitted record per pairing, by its visitor. Fixed ids `d3300000-0041-…` (cycles `…-000000000001`/`…0002`, pairings
  `…-00000000C0NN`, records `…-00000001C0NN`). Teachers only (task 37), approved by Morgan Reyes (the demo lead there
  would stop `demo:remove`). Priya Shah visits Hannah King (Fall 2024) and hosts Ethan Johnson (Spring 2025); Amelia
  Chen is left out. Totals after: 3 cycles, 78 pairings, 77 logs. Per cycle (51 teachers): Fall 2024 visits 18, hosted
  / visited / debrief / complete 18 / 18 / 18 / 8, 7 of 18 aligned; Spring 2025 26, 26 / 26 / 26 / 12, 13 of 26; Fall
  2025 unchanged (33, 32 / 33 / 32 / 14, 10 of 33); no school-wide count hidden. Preflight: 035's seed state (1 / 34 /
  33 and the snapshot equal), or its rows already in both places and identical (then nothing is written); anything
  else is refused. Asserts the end state, including those totals. **After `041`, re-running `035` fails its
  preflight and changes nothing**, so the snapshot can no longer be retaken with `035`, `027`, `038`; a retake needs a
  new script. `021_verify`, `035_verify` and `036_verify` expect the three cycles. `041_verify.sql` (rolled back).
- `042_school_themes.sql` — **applied 2026-12-14 to this copy's project** (requirement T2, themes; task 41). Apply on live after `041`,
  right after a `reset_demo()`; passes whether or not `043` is applied. Adds `public.school_themes(p_cycle)`
  (`SECURITY DEFINER`, `stable`, `authenticated` only; `42501` unless the caller has a profile in the cycle's school,
  teachers and leads alike; a missing cycle gets the same error): jsonb `{submitted, strengths: [{tag, count}],
  domains: [{domain, count}]}` over the cycle's submitted records. `strengths` lists all 16 preset tags (a literal list
  in the function, held equal to `TAG_TO_DOMAIN` by `src/lib/school-themes.test.ts`; exact match, so custom tags are
  never counted), ordered by the shown count (nulls last), then tag (collate `"C"`); `domains` all five in enum order,
  from the record's own domain. Every count null under 5 (P1, zero included); `submitted`, `strengths` and `domains`
  all null under 5 submitted records. Demo data: every submitted demo-school record (all 77) gets one or two preset
  tags of its own domain, in `public` and `demo_baseline` (so the reset keeps them; `reset_demo()` is unchanged): a
  domain's presets in `TAG_TO_DOMAIN` order are A-D, and the cycle's records of the domain, in `md5(id)` order, take
  {A}, {B}, {A,B}, {A,C}, {B,D} in turn. Fall 2025 then shows six presets (Classroom Presence 6, Unit Architecture 6,
  Discussion Craft, Family Communication, Student Conferencing and Task Design 5) and hides the other ten (each on 1-4
  records); Spring 2025 shows two, Fall 2024 two (the header lists every count; asserted). Preflight: the seed state
  after `041` (3 / 78 / 77, all submitted, none pending, 53 profiles, the two seed admins, the snapshot 3 / 78 / 77 and
  equal to public, `strength_tags` included); then either no record carries tags (they are tagged) or every one
  carries exactly its tags in both places (nothing written); anything else is refused. Asserts its end state; safe to
  re-run (`041` still passes after it); ends with a schema cache reload. `035_verify` now expects the snapshot's
  tagged count (not none). `042_verify.sql` (rolled back). `/dashboard`'s "What our school is noticing" card needs it
  (shows nothing without it).
- `044_alignment_hiding.sql` — **applied 2026-12-14 to this copy's project** (requirements P17, P1; task 44). Functions only; no
  reset needed around it (apply after one so the live verifies see the baseline). Redefines `028`'s
  `strategic_alignment(p_cycle)` (same gate, counting rules, `SECURITY DEFINER`, `stable`, `authenticated` only): as
  `completion_totals()` does since `037`, `aligned` is null when it is under 5 (`"few"`, zero included) or fewer than
  5 submitted records are not aligned (`"most"`), and a new `hidden` object names why (`{"submitted": "few",
  "aligned": "few"}` under 5 submitted records; no `aligned` key with no priority; `{}` when nothing is hidden).
  `submitted` and `priority` unchanged. Redefines `009`'s `concern_domain_counts(p_cycle)` (same signature, gate and
  grants): one row per `concern_domain` value in enum order (all five), `n` null under 5, zero included; another
  school's or a missing cycle gives five nulls. Echoes each function's previous body digest; asserts privileges,
  `prosecdef`, `stable`, the result types and no overloads; safe to re-run; ends with a schema cache reload. **Do not
  re-run `028` or `009` after it.** The demo's figures are unchanged (7 of 18, 13 of 26, 10 of 33). `/admin` reads
  `hidden` ("fewer than 5", "all but fewer than 5"). `044_verify.sql` (rolled back; calls `reset_demo()` first);
  `028_verify.sql`, `041_verify.sql` and `privacy_verify.sql` expect it.
- `045_promote_with_pending.sql` — **applied 2026-12-14 to this copy's project** (requirement C12; task 45). Functions only; no reset
  needed around it (apply after one so the live verifies see the baseline). Redefines `033`'s
  `set_member_role(p_profile, p_role)` with the same gates, codes and messages, plus: making someone a lead (`admin`)
  is refused with `22023` "*First Last* has a pending pairing request. Approve or reject it first." while they are
  host or visitor of a `pending` pairing of the caller's school. Approved pairings don't block it; demoting is never
  blocked. Locks the person's profile row (a pairing write naming them takes a key-share lock on it through the
  foreign keys, so one that got there first is waited for and then seen) and, when promoting, their pairings of the
  school, then checks in a fresh statement. Not closed: a request whose policy check ran before the promotion
  committed but whose foreign-key lock came after it (the lead can demote, decide it, and promote again). `040`'s
  policies unchanged (asserted). Echoes the previous body's digest; asserts privileges, `prosecdef`, volatility, the
  check and no overloads; safe to re-run; ends with a schema cache reload. **Do not re-run `033` after it.**
  `/admin/people` shows the message through `rosterErrorMessage`. `045_verify.sql` (rolled back; calls
  `reset_demo()` first); `033_verify` (its seed teacher has no pending request), `035_verify` (rejects the demo
  teacher's second request before promoting her) and `040_verify` (C12 case set below the function) pass with it.
- `043_activity_times.sql` — **applied 2026-12-14 to this copy's project** (requirements H1, H3, H5; task 42). **Redefines
  `reset_demo()`.** Apply on live right after a `reset_demo()`, after `041` (and before or after `042`: it passes
  either way). Preflight: the demo school at its seed state after `041` (3 cycles, 78 pairings, 77 records, all
  submitted, no pairing not approved, 53 profiles, the two seed admins, the snapshot holding 3 / 78 / 77, public's
  cycles, pairings and records equal to the snapshot row for row, `strength_tags` whatever they are), and
  `reset_demo()`'s source, with this script's block taken out, hashing to `038`'s (`md5`
  `cfdcc862ea7c71606d29542298d5b12e`).
  * `public.activity_times`: `log_id` (primary key, references `conversation_logs` on delete cascade) and the visit's
    and the debrief's date, start and end (`date`, `time`; local clock times, no time zone). CHECKs: each part all
    set or all null; end after start; at most 4 hours; `debrief_date >= visit_date` when both are set (dates only).
    A row with every field null means "no times" (there is no delete policy). RLS on and FORCE. Policies, for
    `authenticated`: "pair reads own times" (exists the record, read through `conversation_logs`' own pair-only
    policy, so a lead reads none), "author writes own draft times" and "author updates own draft times" (the
    record's `logged_by` is `my_profile_id()` and it is a draft). `authenticated` holds SELECT, INSERT, UPDATE;
    `service_role` those and DELETE; `anon` nothing. `017`'s column grant on `conversation_logs` is unchanged.
  * `public.professional_learning_totals(p_cycle)` (`SECURITY DEFINER`, `stable`, `authenticated` only, `42501`
    unless `is_school_admin()` and the cycle is in `my_school_id()`): jsonb `{records, with_times, hours, teachers}`.
    `records` = the cycle's submitted records (always shown); `with_times` = those with a visit or a debrief (null
    under 5); `hours` = teacher-hours by H5 (the visitor the visit and the debrief, the host the debrief), one
    decimal; `teachers` = people credited more than 0 minutes; `hours` and `teachers` null when `with_times` or
    `teachers` is under 5 (P1).
  * Demo: sample times for all 77 submitted demo records, chosen from each record's id (a weekday visit of 40-55
    minutes between 08:00 and 15:30, a debrief of 25-45 minutes 0-7 days later, inside the cycle and before the
    day the record was submitted), in `public` and a new `demo_baseline.activity_times` (`service_role` SELECT
    only). Per cycle (records / with times / teacher-hours / teachers): Fall 2024 18 / 18 / 34.8 / 28, Spring 2025
    26 / 26 / 49.9 / 40, Fall 2025 33 / 33 / 64.8 / 51. Priya Shah: 1.5 hours in 2024-25, 75 minutes (1.3 hours) in
    2025-26.
  * Rule 9: `reset_demo()` is `038`'s exactly (asserted by the hash) plus putting `demo_baseline.activity_times`
    back after the records are restored (deleting the school's records has already removed every time of the
    school, by the cascade). Times are on for the demo accounts; a visitor's go with their record.
  Asserts its end state (the CHECKs by behaviour, policies, privileges, the function, the demo rows and their
  totals, the reset's hash); safe to re-run (a re-run writes no rows); ends with a schema cache reload. **After
  `043`, re-running `038` fails its own check and changes nothing**; re-running `041` still passes. The app's log
  and edit forms and the journal need it on live first. `043_verify.sql` (rolled back). **`professional_learning_totals()` is
  redefined by `048`** (P18); do not re-run `043` after `048`. **`reset_demo()` is redefined by `051`**; after `051`,
  re-running `043` fails its own hash check and changes nothing.
- `046_demo_more_teachers.sql` — **applied 2026-12-14 to this copy's project** (demo data). Six teachers, two each in
  English, Math and Science (fixed ids `d3300000-0046-…-0000000000NN`, `is_demo` true, no login, full profiles, in
  no pairing), added to `public.profiles` and `demo_baseline.roster` (so `reset_demo()`, unchanged, keeps them).
  Every demo department had fewer than 10 teachers, so `037` hid every department cell; at 10, a count of exactly 5
  shows. Fall 2025: English hosted, visited, debrief; Math visited, debrief; Science hosted, debrief. Spring 2025:
  Math hosted, visited, debrief; Science hosted. Fall 2024 and every "complete" stay hidden. Totals after: 59
  profiles, 57 teachers; Culture Scan headcount 59, floor 36. Preflight: the seed state after `043` with 53 profiles
  (rows added), or the six already in both places and identical (nothing written). **After `046`, re-running `041`,
  `042` or `043` fails its preflight** (53 profiles) and changes nothing. `023`, `029`, `035`, `037` and `041`'s
  verifies now expect the larger roster. `046_verify.sql` (rolled back). **After `049`, re-running `046` fails its
  end-state check** (waves 1 and 2 keep headcount 53) and changes nothing.
- `047_partner_emails.sql` — **applied 2026-12-14 to this copy's project** (requirements T5, T7; task 46). Functions only; no reset
  needed around it. Adds `public.my_partner_emails()` returning `table (profile_id uuid, email text)` (`SECURITY
  DEFINER`, `stable`, `search_path = ''`, `authenticated` only; revoked from PUBLIC and `anon`): for each **approved**
  pairing in `my_school_id()` where `my_profile_id()` is host or visitor (any cycle), the other person's id and
  `lower(email)`, distinct, skipping a null email and anyone not in the pairing's school. Pending or rejected pairings
  give nothing; a caller with no profile gets no rows. The only way a teacher reads another person's address, and
  only a partner's (`faculty_directory` still has none, `profiles` stays own-row). Echoes a previous body's digest;
  asserts privileges, `prosecdef`, `stable`, the empty search_path, one overload with that result type, and no rows
  with no signed-in user; safe to re-run; ends with a schema cache reload. Rule 9: no visitor write, `reset_demo()`
  unaffected. `/dashboard` works without it (no Email buttons); with it, each visit card has "Email *First name*".
  `047_verify.sql` (rolled back; calls `reset_demo()` first): the demo teacher's four partners across three cycles, a
  pending request adds nobody, a rejected pairing drops out, lower case, a null email skipped, one row per partner,
  the lead / a login with no profile / another school's teacher get none, `anon` refused.
- `048_lead_tile_totals.sql` — **applied 2026-12-14 to this copy's project** (requirements D10, C5, P18; task 47). Functions only;
  no reset needed around it. Adds `public.visit_pace(p_cycle)` (`SECURITY DEFINER`, `stable`, `search_path = ''`,
  `authenticated` only, `42501` unless `is_school_admin()` and the cycle is in `my_school_id()`): jsonb `{pairs,
  visits, steps: [{week, visits}]}`, the cycle's approved pairings, those with a submitted record, and the weeks
  (Monday, UTC) where the cumulative count of visits, each dated by its pairing's earliest `submitted_at` (else
  `created_at`), floored to a multiple of 5, changes (D10: a step can't be tied to one pair). Redefines `037`'s
  `completion_totals()` with a school-wide `taking_part` (teachers who hosted or visited, `037`'s flags), hidden by
  `037`'s bands with its reason in `hidden.taking_part`, nothing else changed (asserted against `037`'s answers for
  every demo cycle, impersonating the demo lead). Redefines `043`'s `professional_learning_totals()`: `teachers` is
  also null when fewer than 5 of the school's teachers are left out (`"most"`, P18), and a `hidden` object names each
  null (`with_times`, `hours`, `teachers`). Echoes both previous body digests (037's `703b6137…`, 043's `0f77ff93…`);
  asserts privileges (`completion_totals` keeps `service_role`'s EXECUTE, which `037` never revoked), `prosecdef`,
  `stable`, the result types and no overloads; safe to re-run; ends with a schema cache reload. **Do not re-run `037`
  or `043` after it.** **`completion_totals()` is redefined by `052`** (the frozen teacher count); do not re-run `048` after `052`. `048_verify.sql` (rolled back); `037_verify.sql` allows the new key. `/admin`'s tiles 2 and 3
  read it and say "not set up on this site yet" without it.
- `049_survey_headcount.sql` — **applied 2026-12-14 to this copy's project** (requirement S14; task 47). Adds `surveys.headcount
  integer` (CHECK `headcount is null or headcount >= 0`, found by definition). `launch_survey()` sets it to the
  school's headcount, `close_survey()` again at closing; `survey_private.culture_scan_result()` uses it for a survey
  that is not open and has one, else today's count (so `culture_scan_aggregate()` and `school_culture_scan()` keep a
  released wave released as the roster grows). Backfill where null: the demo's waves 1 and 2 = 53 (the roster when
  they were released), other closed surveys today's count, open ones null. Preflight pins the three bodies' md5s
  (`038`'s two, `039`'s helper, as on live; or its own on a re-run). Rule 9: `reset_demo()` unchanged (no visitor can
  change a demo survey's headcount). Safe to re-run; ends with a schema cache reload. **Do not re-run `038` or `039`
  after it; re-running `046` after it fails its end-state check** (it expects headcount 59) and changes nothing.
  `049_verify.sql` (rolled back); `023_verify` and `046_verify` read the stored headcount when the column exists.
- `050_demo_submission_dates.sql` — **applied 2026-12-14 to this copy's project** (requirement M8; task 47). Demo data. Apply on live
  right after a `reset_demo()`, after `048`. The 32 Fall 2025 records submitted 2026-03-01 (the seed's migration day)
  get `submitted_at` = their debrief date + 2 days, 16:00 UTC, in `public` and `demo_baseline` (each from its own
  `activity_times`); Grace's (Oct 21, 2025) keeps its date; `reset_demo()` unchanged. Pins the weekly cumulative
  totals Sep 1 … Dec 15, 2025: 1, 3, 5, 7, 7, 10, 13, 17, 17, 17, 20, 22, 26, 27, 30, 33 (the spec's list without
  the Sep 29 week, which is also empty: the line is level from Sep 15 and from Oct 20), and `visit_pace(Fall 2025)`
  steps 5, 10, 15, 20, 25, 30 (Sep 15, Oct 6, Oct 20, Nov 10, Nov 24, Dec 8). Preflight: the seed state after `046`
  (3 / 78 / 77, 59 profiles, 57 teachers, public equal to the snapshot, 77 times), then either the 32 old dates or
  the new ones already in both places (nothing written). Safe to re-run. `050_verify.sql` (rolled back).
- `051_pd_credit_requests.sql` — **applied 2026-12-15 to this copy's project** (requirements H7, P19, D4; task 48). **Redefines
  `reset_demo()`.** Apply on live right after a `reset_demo()`, after `050`. Preflight: the seed state after `050`
  (3 / 78 / 77, nothing pending or draft, 59 profiles, 57 teachers, the two seed admins, public equal to the snapshot,
  77 times, no Fall 2025 record submitted in 2026), and `reset_demo()`'s source, with this script's fragments taken
  out, hashing to `043`'s (`md5` `e1408ffd4c07f9f112a961d5663fc3da`; after `051` the whole source is
  `2cd0cf8689e3bce561a920b5ad3a9fb5`).
  * `public.pd_credit_requests`: a frozen copy of what a teacher sent for one ended cycle (school, cycle, teacher,
    status `sent`/`approved`/`returned`, `sent_at`, the cycle's name and school year, the teacher's name and
    department, `minutes`, `records` jsonb: each record's id, role, partner name, visit and debrief date and times,
    whole minutes; never text, domain or tags), and the decision (`decided_by`, its name, `decided_at`, a `note` on a
    return only, 1-500 characters, trimmed). One `sent` request per teacher and cycle (partial unique index). RLS on
    and FORCE; policies for `authenticated`: "teacher reads own requests", "lead reads school's requests" (no write
    policy); `authenticated` SELECT only, `service_role` SELECT, INSERT (for `reset_demo()`), DELETE; `anon`
    nothing. Deleting a cycle with requests is refused (`23503`); deleting a teacher's profile removes theirs.
  * `pd_credit_records(teacher, cycle, new_only)` (private: nobody may execute it): the teacher's submitted records of
    the cycle's approved pairings with times, minutes by H5 rounded per record to whole minutes (decision F), over
    0; with `new_only`, those in no sent or approved request.
  * Functions, `SECURITY DEFINER`, `search_path = ''`, `authenticated` only: `send_pd_credit_request(cycle)` (a
    teacher of the cycle's school, `42501`; the cycle ended (C13), `22023`; no request already `sent`, `23505`; new
    hours, `22023`; returns the id), `withdraw_pd_credit_request(id)` (own and still `sent`; deletes it),
    `decide_pd_credit_request(id, 'approve'|'return', note)` (a lead of the school, never their own; still `sent`; a
    return needs a note, an approval takes none).
  * Demo (rule 9): Priya's Fall 2024 approved by Morgan Reyes (65 min); Grace Clark's Fall 2025 (150 min: 70 + 35 +
    45) and Liam Rivera's Fall 2025 (140 min: 40 + 100) waiting, sent 2025-12-21; in `public` and a new
    `demo_baseline.pd_credit_requests` (`service_role` SELECT only). `reset_demo()` is `043`'s exactly plus deleting
    the school's requests before its cycles and putting the snapshot's back after the records, returning
    `pd_requests_deleted`.
  Asserts its end state; safe to re-run (a re-run writes no rows); ends with a schema cache reload. **Do not re-run
  `043` after it.** `021_verify` and `041_verify` delete a cycle's requests before deleting the cycle. `051_verify.sql`
  (rolled back). The app's PD credit parts (`/dashboard/learning`, the dashboard card's list, tile 3's requests and
  its Needs you) need it on live; without it they are left out and the pages work as before. **`reset_demo()` is
  redefined by `052`**; after `052`, re-running `051` fails its own hash check and changes nothing.
- `052_cycle_teacher_counts.sql` — **applied 2026-12-15 to this copy's project** (requirement D13; C5 and P14 changed; task 49).
  **Redefines `reset_demo()` and `completion_totals()`.** Apply on live right after a `reset_demo()`, after `051`; then
  call `freeze_cycle_teacher_counts()` once with the service key (it returns 0: the backfill did the work). Preflight:
  the seed state after `051` (3 / 78 / 77, nothing pending or draft, 59 profiles, 57 teachers, the two seed admins,
  public equal to the snapshot, 77 times, the 3 PD requests equal to the snapshot); `completion_totals()`'s source
  hashing to `048`'s (`md5` `9c1b8d643cb018eed907b19f7677ee1b`) or this script's; `reset_demo()`'s, with this script's
  fragment taken out, to `051`'s (`2cd0cf86…`; after `052` the whole source is `2325a0cafa1d3fdfa5ea2b342cfe91fa`); and
  either no count of the demo's or exactly its three in public and the snapshot, equal.
  * `public.cycle_teacher_counts` (`cycle_id` primary key, references `cycles` on delete cascade; `teachers` >= 0;
    `frozen_at`): each ended cycle's number of teachers (`role = 'teacher'`). RLS on and FORCE, no policies; `anon`
    and `authenticated` hold nothing; `service_role` SELECT, INSERT, DELETE. A table, not a column on `cycles`, so the
    reset's column list and the snapshot's whole-row checks are untouched.
  * `public.freeze_cycle_teacher_counts()` → integer (`SECURITY DEFINER`, volatile, `search_path = ''`, `service_role`
    only): for every cycle with no row that has ended by C13 (`ends_at < current_date`, or no end date and `complete`),
    inserts its school's teacher count; returns how many; never updates a row. A cycle added with past dates is frozen
    at the next run with that day's count. Called daily by `/api/cron/freeze-cycle-counts` (09:00 UTC).
  * `completion_totals()`: `048`'s body plus a headcount: the school-wide `teachers` is the frozen count when the cycle
    has one, else today's, and every school-wide "most" band (hosted, visited, debrief, complete, `taking_part`)
    uses it; new key `teachers_frozen`. Department figures unchanged. Same gate, grants (`service_role`'s kept),
    `stable`, search_path; for every demo cycle its answers equal `048`'s without `teachers_frozen` (asserted).
  * Backfill (the job's statement, once): the demo's three cycles at 57. Rule 9: `demo_baseline.cycle_teacher_counts`
    (`service_role` SELECT only); `reset_demo()` is `051`'s exactly plus putting the snapshot's counts back right after
    the cycles (deleting the cycles has removed them by the cascade, a visitor's ended cycle's included).
  Asserts its end state; safe to re-run; ends with a schema cache reload. **Do not re-run `048` or `051` after it.**
  `029_verify`'s added teacher with no department reads school-wide 57 (frozen) once the table exists.
  `052_verify.sql` (rolled back; calls `reset_demo()` first).
- `053_suggest_pairing.sql` — **applied 2026-12-15 to this copy's project** (requirement C14; task 50). Function only; no reset needed
  around it. Adds `public.suggest_pairing(p_cycle, p_colleague, p_direction 'visit'|'host', p_domain, p_tag default
  null)` returning the new pairing's id (`SECURITY DEFINER`, volatile, `search_path = ''`, `authenticated` only):
  before a cycle starts (`starts_at` after today; else `22023`), a teacher suggests whom to visit or host. `040`'s
  rules are checked inside (teacher caller and colleague, same school, cycle of the school, not yourself; `42501` /
  `22023`); the tag defaults to the cycle's priority. Under an advisory lock per caller and cycle it deletes the
  caller's own **pending** pairing of that cycle for that role, then inserts the new pending one, so a teacher holds at
  most one suggestion per role; `23505` if the pair already exists (nothing deleted). Never deletes an approved or
  rejected pairing or one someone else asked for. Rule 9: a suggestion is a pending demo pairing, which `reset_demo()`
  (unchanged) removes. No table, policy or table grant changes; asserts its end state; safe to re-run; ends with a
  schema cache reload. `requestPairing` (`src/app/dashboard/pairing-actions.ts`) calls it for a cycle that hasn't
  started and falls back to the plain insert on `PGRST202`. `053_verify.sql` (rolled back).
- `scripts/migrate-neon-to-supabase.ts` — **run 2026-09-07, deleted 2026-09-12** (Step 5; it imported `pg`). Step 3 data migration. Recoverable from git history at `2810363~1` if ever needed.
- `scripts/step0_catalog.sql` is not in this repo — it was the read-only reconciliation used to establish what was actually live before 007. **Its lesson stands: this list is documentation, not truth.** 002 sat here marked applied for weeks while the database said otherwise. Verify against `pg_policies` / `pg_constraint` / `pg_trigger` before trusting any entry.

### Item resolution (read before writing report queries)

`survey_items` is a **global item bank**. It has no `survey_id` and no `school_id` — items are scoped only by `active` and `instrument_version`. A survey's item set is therefore *not* stored as a list; resolve it as:

```sql
select * from survey_items
 where active
 order by position;
```

**This supersedes the old rule.** Earlier guidance here said to pin `instrument_version` on every read, because "all active items" would silently span versions the moment a v3 was seeded. That is no longer true: `005` enforces at the database that all active rows share a single `instrument_version`, so `active = true` already identifies exactly one instrument. Pinning the version is now redundant, and the invariant holds even for a caller who forgets — which was the actual failure mode, since a filter every reader has to remember is a filter someone eventually doesn't.

Two consequences worth holding onto:

- `order by position` is a **total order** only because of `005`. `006` makes `position` unique per version rather than globally, so if the active set ever spanned two versions the positions would interleave. `005` is what prevents that. The two migrations are load-bearing as a pair.
- `position` is **presentation order, never identity**. Audited 2026-07-30: report scoring (`src/lib/report/stats.ts`) joins `survey_responses.item_id → survey_items.id` and reads `dimension`/`reverse` off the matched row; the survey flow keys answers by `item.id` and inserts `item_id`. `position` appears only in `ORDER BY` and in deriving section order from the dimension sequence. Keep it that way — anything that looks up an item *by position* breaks the moment a second version exists.

`surveys.item_ids` used to look like it held the item set, but it was `integer[]` while `survey_items.id` is `uuid` — it could never have referenced an item. **Dropped in `007`** (2026-09-06); `002`, which was supposed to drop it, never ran. If you find code reading it, that code is broken.

### Prisma and Neon are GONE (removed 2026-09-12, merge Step 5)

**There is one database. Every read and write in this app goes to Supabase.**

Nothing named `prisma` or `pg` remains: no `src/lib/prisma.ts`, no `prisma/` directory, no `prisma.config.ts`, no `@prisma/*` / `pg` / `@types/pg` packages, no `prisma generate` in `build`, **no `postinstall` script at all**, and no `DATABASE_URL` (the `.env` file that held it is deleted; `.env.local` keeps the Supabase vars). The `loadFromNeon()` rollback branch and the `FACULTY_MAP_SOURCE` flag are gone from `src/app/admin/map/page.tsx` — the map reads Supabase unconditionally.

Verified by `rm -rf node_modules .next && npm ci && npm run build`, which is what Vercel runs and where the `postinstall` trap would have fired. Clean, plus `tsc --noEmit` clean and all 9 routes building.

**Do not reintroduce an ORM or a second database.** Data access is the Supabase client: `src/lib/supabase/server.ts` (session client — use this in server components so RLS applies) and `client.ts` (browser). Schema changes are hand-run SQL in `scripts/*.sql`, numbered, applied by hand. The service key is server-only and bypasses RLS; it belongs in the report engine and one-off scripts, never in a page.

Two references survive on purpose and are not stragglers: a comment in `scripts/007_merge_neon_schema.sql` explaining why a CHECK exists that Prisma could not express, and the historical notes in this file. Both are records of how the schema got here.

## Neon → Supabase merge (COMPLETE through Step 5)

Consolidated onto one database. Supabase is the only datastore; Prisma and Neon were removed on 2026-09-12. **Only Step 6 remains — decommissioning the dormant Neon instance — and nothing depends on it.**

Two things found during planning that contradicted this file: Supabase already had **nine** tables (not eight) — `cycles`, `pairings`, `conversation_logs`, and `invites` existed but were empty, so `conversation_logs` is *not* "not yet built" — and `survey_responses` holds **52 real rows** (2 respondents, submitted 2026-08-02 and 2026-09-01) on top of the 1300 synthetic, not zero.

### Step 1 — DONE (`007`, applied 2026-09-06, login verified after)

- **Identity decoupled.** `profiles.id` no longer has to equal `auth.users.id`. A nullable, unique `profiles.auth_user_id` → `auth.users(id)` (`on delete set null`) carries the link explicitly; the 4 existing rows were backfilled `auth_user_id = id`. This is what lets a roster row exist for a teacher who hasn't signed up yet. **RLS keys on `auth_user_id`, never on `id`** — the "update own profile" policy was rewritten in the same migration, since leaving it on `id` would have been silently wrong the moment a roster row appeared.
- `profiles` also gained `strength_tags` / `personality_tags` / `fun_tags` (jsonb), `is_demo`, `neon_id`, and a `role` CHECK of `(admin, teacher)`.
- **`cycles`, `pairings`, `conversation_logs` reshaped** to receive Neon's data. `pairings.teacher_a`/`teacher_b` became `host_id`/`visitor_id` — a pairing is directional, the host is observed and the visitor observes, and `a`/`b` threw that away. `conversation_logs` gained `vision`, `host_id`, `visitor_id`, `strategic_tag`, `status`, `submitted_at`.
- **`concern_domain` enum created** (see the two-axes rule below).
- **`surveys.item_ids` dropped.**

`neon_id` on the four migrated tables is **temporary** — Step 3 upserts on it for idempotency, Step 5 drops it.

### 008 — DONE (applied 2026-09-07)

`survey_items.dimension` is now the `culture_dimension` enum (`structural, relational, cognitive, efficacy`, in instrument order). `npm run items:verify` still prints **`d9ca364b…`**, and the retype was independently confirmed applied — so the unchanged hash means what it should: the instrument's content did not move, only its storage type. Wave-1 → wave-2 comparability is intact. Both axes are now distinct Postgres types.

### 009 — DONE (Step 2, applied 2026-09-07)

RLS enabled with policies on `cycles`, `pairings`, `conversation_logs`, `invites`. Helpers `my_profile_id()` / `my_school_id()` / `is_school_admin()` / `my_email()` are `SECURITY DEFINER` — a policy on `profiles` that queried `profiles` would recurse — and key on `auth_user_id`, never `id`.

- **`conversation_logs` has no admin SELECT policy, by design.** Pair-private only. Admin visibility is `concern_domain_counts(cycle)`: counts per domain, nulled below a cell floor of 5, never rows. Same shape as `survey_responses` + `survey_is_open()`. **Do not add an admin read policy to this table.**
- **`invites` fixed.** It used to error rather than deny (`42501 permission denied for table users`) because a policy predicate read `auth.users` as the calling role — the same bug `004` fixed for `surveys`. Now routed through `my_email()`; anon gets `200` and an empty result.
- The 4 real profiles are attached to the sandbox school; `nick@kurianconsulting.com` is `role = 'admin'`.
- `009` §4 also added a same-school SELECT on `profiles`, which Step 4 needs. It is row-level, so it exposes `email` / `why_teach` / `big_five` alongside the map fields. **Replace it with a column-restricted view before real teachers are in this table.**

### 010 — DONE (applied 2026-09-07)

Dropped `profiles_id_fkey`. **007's decoupling was half-done:** it added `auth_user_id` and rewrote the policy but left a foreign key from `profiles.id` to `auth.users(id)`, so `id` was still *required* to be a real auth user and every roster row was rejected. The link now lives in `auth_user_id` alone. For signup-created rows `id` still happens to equal it — that is a convention now, not a constraint.

### Step 3 — DONE (applied 2026-09-07)

`npm run migrate:neon` landed 50 profiles, 1 cycle, 32 pairings, 32 conversation logs. Verified independently against Neon rather than by the script's own report: counts, per-domain tallies, FK resolution, 1:1 log↔pairing, byte-identical prose across all five text fields, and a teacher's partner list matching end to end. `survey_responses` untouched at 1352; the 4 real profiles untouched and none flagged `is_demo`.

Decisions baked in: `Test School` dropped (created by the stray `api/test` route, not real); `Mentorful Demo School` → the existing `Mentorful Sandbox` row; the three duplicate `Fall 2025` cycles collapsed to the one carrying all 32 pairings (`prisma/seed.ts:78` hardcodes a create inside the loop, producing three identical rows); `clerkUserId` dropped; logs migrated as `submitted`; `approved_at` backfilled from `created_at` (Neon set `status = APPROVED` but never wrote a date); all 50 get `is_demo = true` and `auth_user_id = null`.

`scripts/migrate-neon-to-supabase.ts` derives every target id as **UUIDv5 of the Neon cuid**, so the cuid→uuid map is built in one pass before any write and re-runs converge byte-identically. `--dry-run` and `--clean` (deletes only rows with `neon_id not null`) are both supported.

### 011 — DONE (applied 2026-09-08): the `conversation_logs` leak

**An admin could read all 32 pair-private conversation logs.** Caught by testing RLS as the admin account before deploying Step 4, not by a report.

Two causes, and both matter:

1. **A pre-existing `"teachers can read own logs"` policy carried an `is_admin()` clause.** That is a deliberate admin-read grant from the original schema design, and it directly contradicts the pair-private model. Its *non-admin* branch was also broken — it compared `host_id = auth.uid()` when `host_id` references `profiles.id`, and since `010` those are different values — so it matched nothing and **the admin clause was doing 100% of the work**.
2. **`009` added policies without dropping pre-existing ones.** Postgres OR-s permissive policies, so the old grant survived alongside the new one. `009` §3 did drop-then-recreate for `invites`; §4–§7 did not.

Blast radius was `authenticated` only — `anon` saw 0 rows and no prose, verified the same day. Not public exposure.

`011` fixes it by **enumerating and dropping every SELECT/ALL policy** on the four tables, then recreating exactly the intended set — deterministic regardless of what was there, which is the property `009` lacked. It also adds `FORCE ROW LEVEL SECURITY` on `conversation_logs`, and **self-tests inside the transaction**: it aborts unless `conversation_logs` ends with exactly one read policy whose `qual` contains no `is_school_admin` / `my_school_id` / `is_admin`. That assertion is a permanent regression guard — re-adding an admin branch makes this migration fail.

Final policy set: `conversation_logs` 1 (pair only) · `profiles` 2 (read own + same school) · `cycles` 1 (same school) · `pairings` 1 (participant or admin).

**`profiles` has two, not one, deliberately.** A self-read path has to exist independently of the same-school one, or anyone whose `school_id` is null — the state every new signup starts in — cannot read their own row, and `/admin/map`'s `where auth_user_id = <me>` returns nothing.

⚠️ **The lesson, and it is the third instance of one root cause.** `007` guarded a constraint by *name* and silently no-op'd. `009` added policies without dropping and silently under-secured. `011` was needed because both assumed an object wasn't already there. **Assume it is. Enumerate, echo, replace — and assert the end state before committing.** A migration that reports success while changing nothing is worse than one that fails.

Open question this raises: the `is_admin()` clause was somebody's intentional design. **The same "does this table assume admin reads?" question may apply elsewhere in that schema** — worth auditing before any other table starts holding candid teacher writing.

### Step 4 — DONE (deployed and verified 2026-09-08)

**`/admin/map` reads Supabase. Verified in the browser: Nodes 50 / Edges 32, with the `(supabase)` label.** Matches what Neon rendered, which was the bar.

At the time, `src/app/admin/map/page.tsx` carried both `loadFromSupabase()` and `loadFromNeon()` behind a `FACULTY_MAP_SOURCE` flag, so rollback was an env var rather than a revert, and the header rendered the active source beside the counts — which is what made the verification above readable at a glance. **Step 5 removed both the flag and the Neon branch;** the function is now just `loadFacultyMap()`.

- The fetch runs on the **user's session client** (anon key + cookies via `@supabase/ssr`), never the service key — `009`/`011` policies are what scope the page to the reader's own school. **Do not "optimise" this to the service key**; it would bypass every policy and silently show one school's faculty to another.
- Cycle is picked by `ends_at desc`, **not** `status = 'active'` — the one migrated cycle is `complete`, and an `active` filter renders an empty graph.
- School comes from the reader's own profile, replacing the old "school with the most rows" heuristic that existed only to dodge a stray `Test School`.
- `FacultyMapClient` was **unchanged and needed no change**. The page adapts Supabase's shape to it: `first_name`+`last_name` → `name`, `strength_tags` → `strengthTags`.
- Nodes were filtered to `is_demo = true`. **Done in this copy (task 37, script `040`):** the map, like `/admin`'s faculty cards, now shows the school's teachers (`role = 'teacher'`), so a real roster row appears; `is_demo` decides nothing there.

### Step 5 — DONE (2026-09-12): Prisma removed, one database

**The rollback path is gone and the merge is effectively complete.** Prisma, `pg`, the `prisma/` directory, `prisma.config.ts`, `src/lib/prisma.ts`, the `migrate-neon-to-supabase.ts` script, the `loadFromNeon()` branch, the `FACULTY_MAP_SOURCE` flag, `DATABASE_URL`, and the `postinstall: prisma generate` line all went in one commit — they had to, since dropping the packages while `postinstall` survived would break every `npm ci` including Vercel's.

Also swept: the stray root `src/` (with `api/test/route.ts`, the GET handler that created a `Test School` row on every request), the three `prisma/seed.ts.bak*` files, and the `next` / `web@0.1.0` junk artifacts, now gitignored. `tsconfig.json`'s `exclude` no longer lists `prisma`.

Verified before commit: clean `npm ci` (where the trap would fire), `tsc --noEmit` clean, `next build` green across all 9 routes.

See "Prisma and Neon are GONE" above for what the data-access story is now.

### Remaining

**Step 6 — decommission Neon.** The only migration item left, and it is **post-soak cleanup, not urgent**: nothing reads Neon, so it costs nothing to leave sitting. `pg_dump` to somewhere durable first, leave the branch read-only for a couple of weeks, then delete. `DATABASE_URL` is still set in **Vercel** — harmless now that no code reads it; remove it **last**, after the database is actually gone. A stale build-time env var is harmless; a prematurely deleted database is not.

**Debts that outlive the merge:**

- **Retire the `neon_id` columns** on `profiles` / `cycles` / `pairings` / `conversation_logs` once Step 5 lands. They exist only for migration idempotency.
- ~~**Drop the `is_demo = true` filter** in `loadFromSupabase()` when a real roster exists, or real teachers will not appear on the map.~~ Done in this copy (task 37, script `040`): faculty = `role = 'teacher'` on the map and `/admin`.
- ~~**Audit the rest of the schema for `is_admin()` read grants.**~~ Done in this copy (`016`, 2026-12-13): the last two `is_admin()` policies (`pairings` UPDATE, `surveys` ALL) and the function are gone. The same audit found two loose write policies, also dropped in `016`.
- **The pre-pilot gate at the top of this file is still open**: `MIN_RESPONDENTS = 1`, `INCLUDE_SYNTHETIC = true`, `FACULTY_PROGRESS` hardcoded. Merge Step 3 supplied the faculty headcount those were blocked on — 50 school-scoped rows in `profiles` — so the denominator excuse is gone.

### Status vocabularies — use the schema's words, not the ones you'd pick

These are the **real** allowed values, read off `pg_constraint` on 2026-09-07. They predate the merge and are intentional (the same design that gave `profiles` its `disc_style` / `teaching_style` / `archetype_id` columns and a `superadmin` role). **Do not standardise them to something tidier** — the tables were designed this way on purpose.

| table | column | allowed values |
|---|---|---|
| `cycles` | `status` | `upcoming` · `active` · **`complete`** |
| `pairings` | `status` | `pending` · `approved` · `rejected` |
| `conversation_logs` | `status` | `draft` · `submitted` |

⚠️ **`007` claims to add `cycles_status_check` allowing `planned/active/closed`. That block was a no-op** and those values are wrong. A constraint of that name already existed, and 007's guard keyed on the constraint *name* rather than its definition, so the `ADD` was skipped while the migration reported success. The file carries a correction comment; it is applied history, so it was not rewritten.

**The lesson, which cost three failed runs:** PostgREST's OpenAPI document — what every probe in this repo reaches for first — reports columns, types, defaults, and foreign keys *within the exposed schema*. It does **not** report CHECK constraints, cross-schema foreign keys (anything pointing at `auth.*`), triggers, or RLS policies. Every merge defect so far lived in exactly that blind spot: `profiles_id_fkey` → `auth.users` (invisible), `cycles_status_check` (invisible), and `002`'s phantom application. **Before writing DDL against a table, query `pg_constraint` / `pg_trigger` / `pg_policies` directly.** Guard clauses should test a constraint's *definition*, not its name.

### A new RPC needs a PostgREST schema reload before the app can call it

Same family as the blind spot above, and it bit on `014`. A function can exist and work perfectly in the SQL editor while the app gets a 404, because **SQL talks to Postgres and the app talks to PostgREST, which serves functions from a cached schema.** Until that cache refreshes, the function is invisible over the API.

```
POST /rest/v1/rpc/<new_function>
  → 404  {"code":"PGRST202","details":"Searched for the function public.<name> ..."}
```

**`PGRST202` means "not in the API schema cache", not "does not exist".** It reads like a client bug — wrong name, wrong argument, wrong casing — and sends you to debug perfectly correct code. Distinguish it in one call: a function that *is* exposed returns its own error (`42501` for an admin-gated one), not a 404.

After any migration that adds or changes a function signature:

```sql
notify pgrst, 'reload schema';
```

If that doesn't take, force it from outside Postgres: Dashboard → Settings → API → **Reload schema cache**. Propagation is not always instant — re-probe rather than assuming, and note that the SQL editor will keep reporting success the whole time because it never goes through PostgREST.

Two practical consequences:
- **Verify a new RPC over the API, not just in SQL.** `curl` the `/rest/v1/rpc/` endpoint, or check that the app actually shows the value. A green SQL verification proves the function, not the route to it.
- **Give any RPC-backed UI a fallback** that degrades to something true. `/admin`'s conversation count falls back to the rows the caller can actually read, so a cold cache shows an undercount rather than a crash — but be aware that the fallback is also what makes the failure quiet.

### Turbopack can serve a stale CSS chunk, and a restart does not always clear it

The same shape again: the source is right, the thing serving it is stale, and the symptom points at your own code. This cost three wrong diagnoses while building the teacher dashboard.

`globals.css` contained all 62 `.tch-*` rules and was valid (braces balanced, no parse error). The page rendered **completely unstyled**. The served chunk had the `.adm-*` rules from an earlier append and **zero** `.tch-*` rules.

What did *not* fix it:
- a browser hard reload (⌘⇧R)
- killing the dev server, `rm -rf .next/cache`, and restarting — it served the **identical chunk hash**

What did: appending a throwaway rule to the end of the file, which forced a recompile that picked up everything. Removing the marker afterwards kept the real rules.

**The likely trigger is appending with `cat >> globals.css`** — a shell append that the file watcher does not always register. Prefer an editor write (the Edit/Write tools) over `cat >>` for CSS. If a style is provably in the file but not on the page, **check what is actually being served before touching the CSS**:

```bash
CSS=$(curl -s http://localhost:3000/login | grep -o '/_next/static/[^"]*\.css' | head -1)
curl -s "http://localhost:3000$CSS" | grep -c 'your-class-name'
```

Zero there with the rule present in the file means a stale build, not a CSS mistake. Rewriting correct CSS to fix a caching problem is the trap.

### Identity: matching teachers to auth users

All 50 Neon emails are `@demo.mentorful.co`, generated by the seeder. **Zero overlap with the 4 real auth users** — email matching is the right mechanism, it just has nothing to match until a real roster is loaded. Claim-on-first-login sets `auth_user_id` by `lower(email)`; match on `lower()`, since Supabase Auth lowercases but a hand-entered roster won't.

Two existing-data notes: all 4 `profiles` rows have `school_id = null`, so any school-scoped policy returns nothing for them until they're attached; and the signup path writes `first_name` = the email local part with an empty `last_name`, which is worth repairing while there are only four rows to fix.

## Auth

Magic link (email OTP) via Supabase Auth, SMTP through Resend. **Not Google OAuth.** Working end to end: login → email link → callback → dashboard.

Files:
- `src/lib/supabase/client.ts` — browser client (`createBrowserClient`)
- `src/lib/supabase/server.ts` — server client (`createServerClient`, async `cookies()` for Next 16)
- `src/app/login/page.tsx` — email input → `signInWithOtp` → "check your email" state
- `src/app/auth/callback/route.ts` — `exchangeCodeForSession` → redirect to `/dashboard`
- `src/app/dashboard/page.tsx` — server-side `getUser()`, redirects to `/login` if unauthenticated

Supabase Auth → URL Configuration must include `http://localhost:3000/auth/callback` in Redirect URLs (already configured).

## School Culture Scan

Seeded in Supabase (v2, social-capital instrument). Items are data, not hardcoded — the taking flow reads them from the DB and derives section ordering from `position`.

- `survey_items` — 26 items across 4 dimensions: `structural` (6), `relational` (9), `cognitive` (6), `efficacy` (5). The split is uneven — do not assume equal counts; always compute per-dimension scores as a mean, never a sum. Section order in the UI is the order dimensions first appear by position (structural → relational → cognitive → efficacy). Reverse-scored items: positions **5, 11, 21, 25** — apply `scored_value = 7 - raw_value` before any analysis. Column `instrument_version = 2` marks the v2 seed; the CHECK constraint on `dimension` was updated accordingly.
- `surveys` — has a `wave int` column so the same instrument can be re-run for baseline vs delta measurements without collision.
- `survey_responses` — **long format**, one row per (respondent, item). `respondent` is a random per-submission uuid, never `auth.uid()`. **No API role inserts directly since `027`** (written, not yet applied): answers go in only through `submit_survey()`, which takes a one-time code and makes the respondent uuid itself (before `027`, RLS allowed inserts from `anon` and `authenticated` with `respondent <> auth.uid()`). **No SELECT policy**: the report reads totals through `culture_scan_aggregate()` (`022`/`023`), never rows.
- Report gating: participation floor is >= 30 respondents OR 60% of faculty, whichever is higher.

### The instrument is frozen — canonical definition and hash

The instrument used to exist only as 26 rows in one Supabase project: nothing to review, nothing to diff, nothing to rebuild from. It now has a committed canonical definition, and the DB is downstream of it.

`scripts/seed-culture-scan-items.ts` holds all 26 items as a literal array — position, dimension, framing, reverse, text, scale_min, scale_max, and the **real uuids**, so re-seeding is a rebuild rather than a fork and `survey_responses.item_id` keeps resolving. `active` and `instrument_version` are applied as constants, so the seed structurally cannot emit a mixed-version or half-active bank. Idempotent: rows upsert on primary key.

```
npm run items          # upsert, then verify
npm run items:dry      # print the instrument + hash, no DB access
npm run items:verify   # read-only drift check; exits non-zero on mismatch
```

**Frozen as of 2026-07-30:**

| | |
|---|---|
| instrument_version | `2` |
| items | 26 (structural 6, relational 9, cognitive 6, efficacy 5) |
| reverse positions | 5, 11, 21, 25 |
| canonical form | `mentorful.culture-scan.canonical.v1` |
| instrument hash | `d9ca364b4feae67af90ab764bd5ed1ef5cfb71f3618dad5a3797eb28b517843d` |

The hash is SHA-256 over every field that determines what a respondent is asked and how it scores: position, dimension, framing, reverse, scale_min, scale_max, text. It excludes `id` (a storage detail) and `active`/`instrument_version` (deployment state, enforced by 005). The exact canonical encoding is documented in the script's `instrumentHash` docstring and was cross-checked against an independent implementation.

**Run `npm run items:verify` before wave 2.** If the hash still reads `d9ca364b…`, the instrument is unchanged and a wave-1 → wave-2 delta measures the school. **If the hash has changed, the instrument drifted and the wave comparison is invalid** — a delta then conflates a change in the school with a change in the questions, and there is no way to separate them after the fact. Record the canonical form alongside the hash; a bare digest means nothing without the recipe that produced it. `CANONICAL_FORM` is itself hashed, so a future change to the recipe moves the number *and* announces itself rather than silently looking like instrument drift.

### Survey-taking flow (built)

- `src/app/dashboard/page.tsx` — the teacher dashboard (rebuilt 2026-09-17; reorganised around the cycle's visits by task 46, T7). The name once in the header ("Science · Fall 2025 ran Sep 1 – Dec 20, 2025"), then a main column (`VisitCards.tsx`, the Culture Scan banner while a survey is open, the journal) and a sidebar (About you, `LearningCard.tsx` with its "PD hours" list per cycle since task 48 (worded "PD hours" since task 50; code still says credit), `YourSchoolCard.tsx`: the released scan means as a 2×2 grid and the cycle's top three strengths, "+N more" for the rest, no domain list since 2026-12-15). Reads run in two parallel rounds on the session client: pairings (any status), `faculty_directory`, cycles, surveys, logs, `school_culture_scan()`, `my_partner_emails()` (`047`; an error leaves no Email buttons); then the records' `activity_times` and `school_themes()`. `VisitCards.tsx` draws `visitSection` (`src/lib/visit-cards.ts`, pure, tested): one card per approved pairing of the current cycle, "You visit" then "You host", Visit and Debrief steps, the times notes, "Log this visit" (`/dashboard?log=<pairing>#log`: the page passes it to `LogConversationForm` only if it is one of its pairings), "Read the debrief" / "Open your draft" (`#log-<id>`, opened by `JournalHashOpener.tsx`) and `EmailButton.tsx` (`mailto:`; in the demo school it shows a note and opens no mail). An empty role shows the pending or rejected request and `PairingRequestForm` with the direction set (only while the cycle is the active one and hasn't ended, C13). Between the visit cards and the Culture Scan banner, a quiet line about the next cycle (C14, task 50; `src/lib/next-cycle.ts`, tested): "**<Name> starts <date>.** You'd like to visit X and host Y. Your school lead makes the pairs.", with "+ Suggest a colleague" (`SuggestForm.tsx`: colleague, who visits, domain, the tag only when the cycle has no priority; "Send to your school lead"). The cycle a request goes to is `requestCycle` (`src/lib/pairings.ts`); for one that hasn't started, `requestPairing` calls `suggest_pairing()` (`053`), one suggestion per role, and the lead decides it in `/admin`'s Approvals. All reads on the session client, so `011` scopes a teacher to their own profile, their own pairings and the logs they are a party to. `actions.ts` holds the journal's write paths (`createLog`, `updateDraft`, `submitLog`); the client components are `LogConversationForm.tsx` and `EditableDraft.tsx` (both built on `LogFields.tsx`, and both submit with onSubmit so a refusal keeps what was typed), `SubmitLogButton.tsx` and `CultureScanCard.tsx`. `ConversationJournal.tsx` renders the entries, each a one-line `<details id="log-<id>">` (the reader's own draft starts open): only a draft's author gets Edit and Submit. **Nothing here reads `survey_responses`** — the Culture Scan is anonymous and a teacher's own answers are deliberately unrecoverable.
- **The survey is reached by a per-school link, `/survey/<surveyId>` (requirement S6, task 15), and takes a one-time code after `#` (P4, task 20, script `027`).** No environment variable chooses the survey or the school. A teacher's emailed link is `/survey/start#t=<token>` (task 21 sends it); `src/app/survey/start/page.tsx` (client) calls `survey_link_for()` and replaces itself with `/survey/<id>#code=<code>`, or says "This link isn't working…". Neither the token nor the code is ever in a query string or a log. The dashboard page reads the school's surveys (`"school members can read surveys"`) and passes the newest open one by `wave` (`pickOpenSurvey` in `src/lib/survey-link.ts`, using `isSurveyClosed` from `src/lib/survey-status.ts`, the app's copy of `023`'s definition of closed) to the card. The landing page's Culture Scan card is a form posting to `startDemoSurvey` (`src/app/demo/actions.ts`), which mints a sample code for the demo's open survey (`DEMO_SURVEY_OPEN_ID` in `src/lib/demo.ts`; wave 3 since task 34, wave 2 before, same id) with `demo_survey_code()` and the service key and redirects to `/survey/<that id>#code=…`. Bare `/survey` says to use your school's link and has no form. Helpers (reading the hash, the answers object, the refusal messages) are in `src/lib/survey-code.ts`.
- `src/app/dashboard/learning/` — the teacher's professional learning record (task 43), grouped by cycle since task 48
  (H7): each cycle's chip and state from `creditByCycle` (`src/lib/pd-credit.ts`, pure, tested), `?review=<cycle>`
  opens the review panel (what the lead will see, then Send), Withdraw while sent, a return's note and "Review and send
  again". `actions.ts` calls `send_pd_credit_request()` / `withdraw_pd_credit_request()` (`051`) on the session
  client. For the demo school a sent or decided date after `DEMO_TODAY` shows as `DEMO_TODAY` (`creditDay`; stored
  times stay real; M9). Without `051` the cycles show their records and no credit parts.
- `src/app/admin/survey/` — the school lead's Culture Scan screen (task 21, P4; same gate as `/admin/people`, linked from `/admin`): the school's surveys and, per open survey, the roster marked sent or not (`school_roster()`, `survey_invitations_sent()`). The button calls `sendSurveyLinks` (`actions.ts`), which runs `sendLinks` from `src/lib/survey-send.ts`: for each person not yet sent, `issue_survey_invitation(..., SURVEY_SEND_KEY)`, then an email through Resend with `/survey/start#t=<token>` (site from the request), withdrawn again if the email fails; paced at 2 a second, stopping after 45 s (`maxDuration` 60; press again to carry on). The demo school (`DEMO_SCHOOL_ID`) never emails: each press withdraws every demo invitation for the survey and shows fresh links for the whole roster on the page. Never logs a token or link. Since task 35 (S4, script `038`) the page also starts the next wave ("Start the next Culture Scan", an optional close date that closes at the end of that day, UTC; `launchSurvey`) and closes an open one ("Close now", `closeSurvey`); helpers and messages in `src/lib/survey-launch.ts`. In the demo school the note "Surveys can't be closed in the demo; a school lead closes them here" replaces "Close now" (the function refuses anyway); a visitor's launched wave is deleted by the nightly reset.
- `src/app/dashboard/CultureScanCard.tsx` — client component, a banner since task 46; takes `surveyId`, and the page renders it only while the school has an open survey (none: nothing). No link (the survey needs a code): it says the school lead emails a link that works once and doesn't sign you in; for the demo's open survey (`DEMO_SURVEY_OPEN_ID`) it also offers "Open a sample link" (`startDemoSurvey`). Reads `localStorage` for that survey's status: keys `mentorful:culture-scan-v2:<surveyId>:progress` and `:completed`, so finishing one wave doesn't mark the next as done. Clears the old keys (v1, and v2 without a survey id) on load.
- `src/app/survey/[surveyId]/page.tsx` — server page. An id that isn't a uuid shows "Survey not found"; otherwise it calls `survey_is_open(id)` (anon may) and shows "This survey is closed" when false (the function can't tell closed from missing, so both get that message), or renders `SurveyTaker`. A server page so a one-time code (P4) can be read from the link here later.
- `src/app/survey/[surveyId]/SurveyTaker.tsx` — client component. Fetches items, groups into 4 sections by dimension in position order, "Section X of 4" header (no dimension name — biases answers), 6-point forced-choice per item, Back/Next disabled until every item on the screen is answered. Reads the code from `#code=` (in an effect: arriving by the demo's server-action redirect, the URL is only in place after render) and keeps it in the per-survey progress, so a reload resumes; with no code it shows "To take this survey, open the link from your email." and no questions. Selects no `reverse` (S10). On submit, calls `submit_survey(survey, code, {item_id: raw_value})`; the database checks the code once, makes the respondent uuid, and sets `school_id` (`026`) and `scored_value` (`025`). A used code says "This link has already been used to answer the survey"; a closed survey says closed. Progress persisted in `localStorage` (per survey) for same-device resume; cleared on successful submit and replaced with a `completed` timestamp. `/survey/complete` is unchanged.
- The respondent uuid is made by `submit_survey()` per submission (`gen_random_uuid()`), never sent by the browser and never `auth.uid()`.

### The leadership page (`/admin`, tasks 47 and 50)

Four tabs since task 50 (D12; they replaced task 47's five tiles, D9): **Plan** (department mixing over every cycle's
approved pairs, the never-paired groups, the next cycle and "*r* more teachers suggested a partner · Review in
Approvals"), **This cycle** (none / running / ended: the pace by month and week from `visit_pace()`, then took part,
logged, crossed departments and priority alignment as shares of the cycle's teachers, with the two cycles before,
hours and `school_themes()`; an ended cycle's teacher count is the frozen one, D13, `052`), **Culture Scan** (the open
wave's count against its floor and links sent, or the latest released wave against the one before, `compareWaves`)
and **Approvals** (PD hours requests, `051`, and pairing suggestions, C14, `053`, in one list over any cycle; "Pair
them" / "Dismiss", Approve / "Return with a note"). Each tab has a one-line status beside its name. The tabs are one
client component, `LeadershipTabs.tsx` (arrow keys, `?tab=plan|cycle|scan|approvals` kept with `replaceState`, no
reload); the panels are server-rendered in `LeadPanels.tsx` and passed in. Which tab opens: `?tab=`, else the old
`?tile=` (1 Plan, 2-3 This cycle, 4-5 Culture Scan), else This cycle while a cycle runs or in the 42 days after one ends, Plan otherwise (`openTab`); the demo
opens on This cycle (Fall 2025 ended two days before `DEMO_TODAY`).
The decision buttons (`CreditDecision.tsx`, `SuggestionReview.tsx`) call `decideCreditRequest`, `approvePairing`,
`rejectPairing` and keep their messages in the tabs' context across revalidation. Words, dates and every figure are
worked out in `src/lib/lead-tabs.ts` (pure, tested; the demo's shares, pace rows and groups are pinned there), with
the phase from `src/lib/cycle-phase.ts` (C13). For the demo school "today" is **`DEMO_TODAY` = 2025-12-22**
(`src/lib/demo.ts`, M8, cycle phase only; surveys use the real clock), and the header says so (`DEMO_DATE_NOTE`).
Every read on the session client, in two parallel rounds; a function not on the site yet (`PGRST202`) reads "not set
up on this site yet" in its own part, and without `051` the PD hours requests are left out. `/admin/pairings` keeps
the cycle's pairs and "Not in any pairing yet" and points to Approvals for suggestions. `concern_domain_counts()` has
no reader (D11; left in place).

## Report engine

### Synthetic demo data

`scripts/seed-synthetic-culture-scan.ts` generates 50 synthetic respondents for the wave-1 Culture Scan and prints the full stats. Node runs it directly (type-stripping, no tsx needed):

- `npm run synthetic:dry` — generate + print stats in memory, no DB access. Add `-- --n=5000` to see the generator's population structure with sampling noise averaged out.
- `npm run synthetic` — insert, then print stats **read back from Supabase**. Refuses to run if synthetic rows already exist (`--force` to override).
- `npm run synthetic:clean` — delete all synthetic rows for the survey.

Every mode takes `--wave=2` for the demo's **synthetic follow-up** (task 34, S4), on the closed wave 2 survey
`DEMO_SURVEY_FOLLOW_UP_ID` (`d3300000-…-0302`) that `npm run demo:setup` writes: `npm run synthetic:follow-up` inserts
it (run demo:setup first; it refuses if the rows exist, and has no `--force`), `npm run synthetic:follow-up -- --dry-run`
prints its stats with no DB access, and `node scripts/seed-synthetic-culture-scan.ts --wave=2 --sql` prints its rows as
one SQL transaction (what `scripts/local-db.sh` loads, so a throwaway database holds exactly live's rows).

How it works, and why it's built this way:

- Answers come from a **latent path model**, not from noise: `structural → relational → cognitive`, and `relational → efficacy ← cognitive`. Structural has *no* direct path to cognitive or efficacy. That produces the intended "fragile efficacy" demo story — structural is low-scoring and its apparent link to efficacy exists only through relational, so it survives raw correlation and vanishes under partialling.
- It writes both `raw_value` and `scored_value`, deriving `raw` by inverting the live flow's rule (`scored = reverse ? 7 - raw : raw`), and asserts the invariant on every row before inserting.
- `SEED` is **deliberately chosen**, not arbitrary. At n = 50 the sampling error on a partial correlation is roughly ±0.14, and many draws from this model land with a *negative* structural–efficacy edge, which would tell the viewer that structural suppresses efficacy — an artifact, not the model. Seed 2568 was picked from a 4000-seed scan as a draw close to the model's population values (~4% qualify). Nothing is injected that the path model doesn't already imply; `--n=5000` shows the underlying structure.
- Respondent tokens are per-submission `crypto.randomUUID()`, never `auth.uid()`, matching the real flow's anonymity guarantee.
- **The follow-up** ("one mentoring cycle later"): the same path model and loadings, 46 respondents (over the floor of
  32 for 53 profiles), with the target means shifted structural +0.5, relational +0.15, cognitive 0, efficacy +0.15. Its
  rows are fixed, unlike wave 1's: respondents `d3300000-0302-4000-8000-0000000000NN` (01-46), `created_at`
  2026-11-19 12:00 UTC, item ids from the canonical instrument. Its survey: wave 2, closed, created 2026-10-05 13:00
  UTC, `closes_at` 2026-11-20 17:00 UTC. **Seed 1625**, from a scan of seeds 1-4000 at n = 46 (2026-12-14; the scan
  script was a throwaway). The model's expected values were averaged over 400 other seeds at n = 2000 (each seed draws
  its own item offsets). A seed qualified when every partial is within .10 of its expected value and structural-efficacy
  within .05 of 0, every mean within .08 of its expected value, and, against wave 1's stored numbers, structural's
  difference exceeds 2·SE + .05 (SE = √(sd₁²/n₁ + sd₂²/n₂)), relational and efficacy are up and cognitive is within .10.
  **3 of 4000 qualified** (wave 1 drew a high cognitive mean, which the last rule has to match); 1625 is the closest to
  the expected values. `src/lib/report/synthetic-follow-up.test.ts` pins both waves' numbers and the `--sql` rows.

### Validated math

The three quantities the report engine needs are implemented and checked in that script:

1. **Dimension means** — mean of `scored_value` per dimension, per respondent, then across respondents.
2. **Pearson correlation matrix** (4×4) between dimension scores across respondents.
3. **Partial correlation matrix** — invert the correlation matrix to the precision matrix `P`, then `partial(i,j) = -P(i,j) / sqrt(P(i,i) · P(j,j))`. These are the network edges.

The partial-correlation path was cross-checked against an independent method (OLS-regress each pair on the other two dimensions, correlate the residuals); the two agree to ~2e-16, and `R · R⁻¹ = I` to the same precision. If you refactor the matrix code, re-run that check — a wrong inversion produces plausible-looking numbers rather than an obvious failure.

Respondents missing an entire dimension are listwise-dropped before the covariance is computed, and the count is logged.

Reference output on the current synthetic set (50 respondents):

```
means:    structural 3.10   relational 4.61   cognitive 4.52   efficacy 4.54
raw:      s-r .412   s-c .312   s-e .260   r-c .603   r-e .644   c-e .575
partial:  s-r .280   s-c .094   s-e -.036  r-c .329   r-e .447   c-e .308
```

The headline: structural–efficacy goes **.260 → -.036** under partialling.

Reference output for the follow-up (wave 2, 46 respondents, seed 1625; `culture_scan_aggregate()` on a throwaway
database gives the same means and SDs, n 46, floor 32, released):

```
means:    structural 3.61   relational 4.71   cognitive 4.47   efficacy 4.58
sd:       structural 1.081  relational 0.964  cognitive 1.009  efficacy 1.103
raw:      s-r .418   s-c .319   s-e .248   r-c .602   r-e .541   c-e .591
partial:  s-r .288   s-c .089   s-e -.008  r-c .371   r-e .278   c-e .393
```

Against wave 1: structural +0.51 (twice its standard error is 0.45, so a real change), relational +0.09, cognitive
-0.05, efficacy +0.05 (all within noise). The story holds: structural–efficacy goes **.248 → -.008** under partialling.
The deck's findings read true on it (checked through `findings.ts`): relational load-bearing, structural weakest at 3.6,
efficacy 1.0 ahead of structural, efficacy 4.6 second of four.

### Still to build

The deck is built — six 16:9 slides in `src/app/report/slides/` (seven when an earlier wave is released too: the comparison, task 36, is slide 3; the page numbers the slides), shared shell in `SlideShell.tsx`, layout constants in `src/lib/report/deck.ts`, export (PDF, PNG, and a CSV of the numbers from `src/lib/report/csv.ts`, S5) in `DeckExport.tsx`. What remains:

- ~~**The real participation floor.**~~ Done in this copy (task 11, script `023`): the database enforces it, with headcount = every profile in the school.
- ~~**Turning off synthetic data.**~~ Done differently in this copy (task 04): `INCLUDE_SYNTHETIC` is gone; only the demo sandbox's database holds synthetic rows (P9).
- ~~**Delta / wave 2.**~~ Done (task 36, S4): `/report` compares the report's survey with the released survey of the next-lower wave (`chooseComparisonSurvey`, `loadReportWithComparison`), slide "Since wave *a*": two means, the difference and up / down / within noise (twice the standard error, `compareWaves` in `src/lib/report/compare.ts`); the CSV gains a comparison section. `INSTRUMENT_HASH` in `deck.ts` is held to `instrumentHash(ITEMS)` by a test.

All aggregation runs in the database: `public.culture_scan_aggregate(survey)` (script `022`) returns dimension-level totals only, to a school admin of that survey's school, called on the session client. The report no longer uses the service key (P6, O3); never add a raw-row read back.

### The two-axes rule (never merge)

Mentorful has two separate measurement axes. They meet only on the admin dashboard as lagging vs leading indicators. **Never store them in one shared field.**

- **Culture Scan = 4 social-capital DIMENSIONS.** School-level, anonymized, admin product. Lagging indicator. Field name: `dimension` on `survey_items`. Values: `structural`, `relational`, `cognitive`, `efficacy`. Still `text` + CHECK; becomes the `culture_dimension` enum in `008`.
- **Domains of Concern = 4+1 activity DOMAINS.** Conversation-driven, private to the mentoring pair, individual-teacher product. Leading indicator. Field name: `domain` on `pairings` and `conversation_logs`. Type: the **`concern_domain` enum**, created in `007`. Values: `CLASSROOM`, `PLANNING`, `COMMUNICATION`, `ASSESSMENT`, `CELEBRATIONS`.

If a single "domain" or "dimension" field is ever asked to hold both, that is the bug — split it.

**Both axes now live in one database**, which is exactly when they get easy to confuse: four values each, near-synonymous English names. The guards are structural, not conventional:

- **Distinct enum types, deliberately against this schema's `text` + CHECK convention.** A CHECK catches a bad *value*; a distinct type catches a bad *column*. Assigning a dimension into a domain is a type error at the point of the mistake, and a query that UNIONs the two axes fails outright instead of returning a plausible-looking blend.
- **Never let the column names cross.** No `domain` on a survey table, no `dimension` on a pairing or log table.
- **Keep the value sets textually disjoint.** They are (`structural` vs `CLASSROOM`, different casing too). Never rename a concern domain to something like "Structural Planning" — disjointness is what makes a mix-up visible in a result set rather than merely wrong.
- **No shared lookup table.** Don't build `taxonomies` or `categories` with a `kind` discriminator. That table is how these two collapse into one field, and it will look like normalization when it happens.

`CELEBRATIONS` — the "+1" — exists in the enum but has no Neon source; Neon only ever had four. It was added while every consuming table was empty, because later it means `ALTER TYPE … ADD VALUE`, which can't share a transaction with other DDL.

## Env

`.env.local` (gitignored) holds:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — **server-only**, bypasses RLS entirely
- `SURVEY_SEND_KEY` — **server-only** (task 21, P4): a random secret (`openssl rand -hex 32`); the database holds only
  its SHA-256 in `survey_private.send_key` (script `027`) and refuses to issue or withdraw a survey link without it, so
  only the app's send step on `/admin/survey` can, never a lead calling the function from the browser. Needed by the
  demo too (its links are issued the same way, just not emailed).
- `RESEND_API_KEY` — **server-only** (task 21): a Resend key with sending access for `mail.etotheric.com`; the send step
  emails survey links with it from `no-reply@mail.etotheric.com` (`fetch` to Resend's API, no package). Not needed by
  the demo school, which never emails.

`SUPABASE_SERVICE_ROLE_KEY` must never be given a `NEXT_PUBLIC_` prefix and must never be imported into client code — it can read every row of `survey_responses` and would break the anonymity guarantee the whole instrument rests on. It's used by `scripts/seed-synthetic-culture-scan.ts`, demo sign-in (`src/app/demo/actions.ts`) and the nightly reset (`/api/cron/reset-demo`), and the daily freeze of ended cycles' teacher counts (`/api/cron/freeze-cycle-counts`, task 49, D13). The report does not use it (task 04, script `022`).

Neither send key ever gets a `NEXT_PUBLIC_` prefix. Setting them up (Vercel and `.env.local`, then the key's hash on
live) is in task 21's spec.

The survey and its school come from the link (`/survey/<id>`, task 15, S6) and the report picks the lead's own school's survey (task 12, S12); the old `NEXT_PUBLIC_CULTURE_SCAN_*` variables are gone.

Two Vercel crons (`vercel.json`), both refused without `CRON_SECRET` (no other variable): `/api/cron/reset-demo` at
08:00 UTC and `/api/cron/freeze-cycle-counts` at 09:00 UTC (task 49; it needs script `052` on live, and answers 500
until then). Vercel Hobby runs each at some point within its hour, so they are an hour apart.

`MAP_BENCHMARK=1` is **local only** (task 39): `npm run bench:map` sets it on the `next start` it runs, so `/dev/map-benchmark` renders; it is in no `.env` file and never set in Vercel, so on the live site that page is a 404.

## Conventions

- Path alias: `@/*` → `./src/*`
- App Router under `src/app/`
- Styling is intentionally unstyled inline for now; Tailwind v4 is wired via `@tailwindcss/postcss` for later polish
