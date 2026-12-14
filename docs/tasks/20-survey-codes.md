# Task 20: one-time survey codes in the database; the survey takes a code

Requirements: P4 (one-time survey codes: each teacher answers once, and nothing records who used which code), S10 (the
survey page stops reading `survey_items.reverse`). Lane B, session 3. Script `027`. Task 21 (the lead's screen that
emails the links) builds on it.

## Why

Anyone with `/survey/<id>` can submit, as often as they like: scripts `003`/`004` let `anon` insert answers directly,
and `019` lets a signed-in user do the same. The only "once" is a `localStorage` flag. The client's rule is one answer
per teacher with nothing linking a teacher to their answers.

## Decided (Dec 2026)

- **A teacher gets a personal link by email** (task 21 sends it). Opening it does not sign them in. The page trades the
  link for an anonymous one-time **survey code**; no email ever contains a survey code.
- **Nothing stored joins a person to a code.** The code is *derived* from the emailed token with keys only the database
  holds; the database stores a hash of the token, never the token. Opening the same email again gives the same code.
  The answers never store the code, and the record of a used code has no timestamp.
- **The code travels after `#`** (`/survey/<id>#code=…`), which browsers never send to the server, so it stays out of
  request logs. The emailed token does too (`/survey/start#t=…`).
- **The demo** (O8): the landing page's Culture Scan card hands each visitor a fresh sample code for wave 2, minted on
  the server with the service key, the way demo sign-in works. Nothing about it is stored until it is used.
- Submitting goes through one database function in both copies; the open insert (`003`/`004`, and `019`'s signed-in
  policy) is retired.

## What to build

### Script `027_survey_codes.sql`

Preflight: `pgcrypto` is installed in schema `extensions` (Supabase has it there; assert, don't create).

- **Schema `survey_private`**: no grants to `anon`, `authenticated` or `service_role`, not exposed by the API. It holds:
  - `keys`: one row with two random 32-byte keys (`k_nonce`, `k_mac`), made once by the script with
    `extensions.gen_random_bytes` and never changed by a re-run.
  - `send_key`: zero or one row holding the SHA-256 hex of the server's send key (filled by task 21's setup step; empty
    until then, and every `issue_*` call is refused while it is empty).
- **`public.survey_invitations`** `(id uuid pk, survey_id → surveys on delete cascade, profile_id → profiles on delete
  cascade, token_hash text unique not null, created_at)`, unique on `(survey_id, profile_id)`. RLS on, no policies, no
  grants to `anon` or `authenticated`: reached only through the functions below.
- **`public.survey_codes_used`** `(survey_id → surveys on delete cascade, code_hash text, primary key both)`. **No
  timestamp column.** RLS on, no policies, no grants.
- **The code.** For a token *t* of survey *s*: `nonce = hex(hmac(t, k_nonce, 'sha256'))`,
  `mac = hex(hmac(s || ':' || nonce, k_mac, 'sha256'))`, `code = nonce || mac` (128 hex characters; it is never
  typed). A code is valid for *s* when its second half is the mac of its first. A private helper does this; nobody may
  call it directly.
- **`public.survey_link_for(p_token text)`** returns `(survey_id uuid, code text)`, `SECURITY DEFINER`, EXECUTE to
  `anon` and `authenticated`. Finds the invitation by `sha256(p_token)`; returns nothing if there is none or the survey
  is not open (`survey_is_open()`). **Writes nothing**, and never reads who is calling.
- **`public.submit_survey(p_survey uuid, p_code text, p_answers jsonb)`** returns the number of answers stored,
  `SECURITY DEFINER`, EXECUTE to `anon` and `authenticated`. In order: the survey is open (else `P0001` "closed"); the
  code is valid for it (else `22023`); `p_answers` is an object `{item_id: 1..6}` covering exactly the active items
  (else `22023`); insert `sha256(code)` into `survey_codes_used` (a second use fails `23505`; let it surface); insert
  one row per answer with `respondent = gen_random_uuid()` (made here, never sent by the client), `synthetic = false`,
  no `school_id` or `scored_value` (`026` and `025`'s triggers set them). One transaction.
- **`public.issue_survey_invitation(p_survey uuid, p_profile uuid, p_send_key text)`** returns the plaintext token,
  `SECURITY DEFINER`, EXECUTE to `authenticated` only. Refuses (`42501`) unless `is_school_admin()`, the survey is in
  `my_school_id()`, and `sha256(p_send_key)` matches `survey_private.send_key`. The survey must be open and the profile
  in the same school with an email (`22023`); an existing invitation for the pair is `23505`. Makes a random 32-byte
  token, stores its hash, returns the token once.
  **Why the send key:** a school lead can call any `authenticated` function from the browser console. Without the key,
  a lead could issue every teacher's token to themselves and from it every teacher's code. The key lives only on the
  server (task 21), so only the app's send step can issue a token.
- **`public.withdraw_survey_invitation(p_survey uuid, p_profile uuid, p_send_key text)`**: the same checks; deletes
  that invitation (used by task 21 when an email fails to send, so the person shows as not sent).
- **`public.survey_invitations_sent(p_survey uuid)`** returns the profile ids with an invitation for that survey,
  `SECURITY DEFINER`, EXECUTE to `authenticated` only, `42501` unless an admin of the survey's school. Who was sent a
  link is roster information, not answers; it never returns a token or hash.
- **`public.demo_survey_code(p_survey uuid)`** returns a valid code from a random nonce, stores nothing, EXECUTE to
  `service_role` only.
- **Retire the open insert.** Enumerate and drop every INSERT/ALL policy on `survey_responses` (`003`/`004`'s anon policy
  and `019`'s "signed-in submits survey answers"), echoing each; `revoke insert on survey_responses from anon,
  authenticated`. `anon` ends with exactly: SELECT on `survey_items`, EXECUTE on `survey_is_open`, `survey_link_for` and
  `submit_survey`. Assert it, as `018` does.
- **Rule 9.** Redefine `public.reset_demo()` with `035`'s body plus: delete the demo school's surveys' rows from
  `survey_invitations` and `survey_codes_used` (the seed has none), and return both counts. Copy `035`'s function
  exactly otherwise; assert the snapshot schema is untouched.
- Asserts the end state; safe to re-run (the keys are kept, policies enumerated); `notify pgrst, 'reload schema'`.

### `scripts/027_verify.sql` (rolled back)

As anon: `survey_link_for` with a real token gives the code, twice the same; with a wrong token, nothing. A submit with
that code stores 26 rows with the survey's school and scored values; the same code again is refused; a forged code
(a valid nonce with a wrong mac, or a code for another survey) is refused; 25 answers, an inactive item or a 7 is
refused; a closed survey is refused. A direct insert into `survey_responses` is denied for anon and a teacher. A
teacher calling `issue_survey_invitation` gets `42501`; an admin without the send key, or for another school's survey,
gets `42501`; with it, a token; twice for one person, `23505`. `survey_invitations_sent` lists that person for the
admin and refuses a teacher. `survey_codes_used` has no timestamp column (catalogue
check). `reset_demo()` clears invitations and used codes for the demo school. `018_verify.sql`, `019_verify.sql`,
`025_verify.sql`, `026_verify.sql` and `privacy_verify.sql` are updated where they insert answers directly or list
anon's grants, and still pass. Update P4's line in `privacy_verify.sql`'s map.

`scripts/local-db.sh`: the stand-ins add schema `extensions` with `pgcrypto` (Homebrew's PG16 has it), so the local
database matches live.

### App

- **`src/app/survey/start/page.tsx`** (client): reads `#t=` from `location.hash`, calls `survey_link_for` with the
  browser client, then `location.replace('/survey/<id>#code=<code>')`. No token, an unknown one or a closed survey: "This
  link isn't working. It may be for a survey that has closed." The token never goes in a query string or a server log.
- **`SurveyTaker.tsx`**: reads `code` from the hash and keeps it in the per-survey progress (so a reload resumes). With no
  code: "To take this survey, open the link from your email." with no questions. Submit calls `submit_survey` with an
  `{item_id: raw_value}` object; a used code says "This link has already been used to answer the survey"; a closed
  survey says closed. The respondent uuid is no longer made in the browser. Stops selecting `reverse` (S10).
- **`src/app/page.tsx`**: the Culture Scan card becomes a form posting to a new server action in
  `src/app/demo/actions.ts`, which calls `demo_survey_code(DEMO_SURVEY_WAVE2_ID)` with `createAdminClient()` and
  redirects to `/survey/<wave 2>#code=<code>`.
- **`CultureScanCard.tsx`**: for an open survey, "Your school lead emails you a link to the Culture Scan. It works once
  and doesn't sign you in." No link (the open link no longer works). On the demo school, also offer the sample link
  (the same server action).
- Pure helpers (reading the hash, building the answers object) in `src/lib/` with tests.

## Know about

- **Apply `027` right before pushing this task**: from the moment it is on live, the old survey page's direct insert
  is refused.
- What anonymity rests on: the database stores the token's hash and the keys, never a token, so it cannot recompute a
  person's code; the email holds the token, never the keys. Only someone holding both a teacher's email and the
  database's keys could link them. The server sees the token and the code for an instant while handling a click and
  keeps neither.
- Whoever writes the roster decides how many links go out (A10): a lead who adds roster rows gets extra codes. Each row
  also counts in the report's headcount (P2).
- A lost email can't be replaced without letting that person answer twice (P13, a question for the client).
- Wave 1's synthetic answers have no codes; wave 1 is closed. The nightly reset still deletes visitors' answers.

## Not in this task

- The lead's send screen and the email itself (task 21). The catalogue check of anon's grants (P12, task 28).

## Done when

- `027_verify.sql` passes on a throwaway database, and every script in `VERIFY` plus `privacy_verify.sql` still passes
  (`npm run test:db -- 55433`).
- Against live after `027` (coordinator): signed out, the landing card opens wave 2 with a code; submitting stores 26
  answers (count by script with the service key; the reset clears them); a second submit with the same link says
  used; the old link without a code says to use the email; anon gets `42501` on a direct insert over the API.
- `docs/REQUIREMENTS.md`: P4 Partly (the database and the survey; sending is task 21), S10 Built, P7's note updated.
  CLAUDE.md: `027` in the script list, **WRITTEN, NOT YET APPLIED**; the "Survey-taking flow" section and the open-access
  warning at the top updated (003/004 retired). The commit message says `027` must be applied before merging.
