# Setting up Mentorful on your own Supabase project

The app needs a Supabase project: Postgres with row-level security, emailed-link sign-in, and the anon and service-role keys.
Everything it needs is in this repo. You do not need access to the original project.

These steps were tested on a local Postgres with stand-ins for Supabase's built-in roles and `auth` schema, and then on a real
Supabase project (Postgres 17, December 2026), where every step worked as written.

## 1. Create the project

Create a project at supabase.com (the free plan is enough) and keep the database password. Supabase runs Postgres 17, which is
what the seed file was made from.

## 2. Load the seed database

`db/mentorful_seed.sql` holds the schema, the row-level security policies, the database functions and the sample data:
the "Mentorful Sandbox" school, 50 demo teachers and 1 admin, 32 pairings and conversation logs, the 26 survey questions and 50
synthetic survey respondents.

It has to be loaded with `psql` (on a Mac: `brew install libpq`, or the `postgresql` formula). The Supabase SQL editor cannot run
it, because the data is in `COPY ... FROM stdin` blocks.

1. In Supabase, open **Connect** and copy the connection string. Use the direct connection, or the session pooler if your
   network has no IPv6, and put your database password in it.
2. Load the file and stop at the first error:

   ```bash
   psql "<connection string>" -v ON_ERROR_STOP=1 -f db/mentorful_seed.sql
   ```

3. Run every script numbered 014 and up, in number order. The seed doesn't contain them: 014 is the count the admin
   dashboard needs, 015 stops a user from changing their own role or school (requirement A7), and 016 removes write
   policies that let a teacher forge logs and pairings (V7, C8). Skip the `_verify.sql`
   files; they are tests. This loop runs them all and stops at the first error:

   ```bash
   for f in scripts/0[0-9][0-9]_*.sql; do
     case "$f" in *_verify.sql) continue ;; esac
     [ "$(basename "$f" | cut -c1-3)" -ge 14 ] || continue
     echo "== $f"; psql "<connection string>" -v ON_ERROR_STOP=1 -f "$f" || break
   done
   ```

   Every new database change is added as the next numbered script, so this step doesn't change when one is added.

4. Check it worked: `select count(*) from public.profiles;` returns 51, and `select public.conversation_log_count(null);` returns
   the error "admin only" (that error is correct: you are not signed in as a school lead).

Do not run scripts 001 to 013. The seed already contains their result. `006_position_unique_per_version.sql` was never applied
in the original project and isn't needed until a second version of the survey exists.

## 3. Sign-in settings (Supabase, Authentication)

1. **URL Configuration:** set **Site URL** to the address the app runs at (`http://localhost:3000` while developing). Under
   **Redirect URLs** add `http://localhost:3000/auth/callback`, and later the deployed address's `/auth/callback`.
2. **Email:** the built-in sender allows only a few emails an hour, which is enough for you alone. Before anyone else signs in,
   set up a custom SMTP sender (for example Resend or Postmark) and raise the rate limit (requirement O2).

## 4. Environment variables

Fill in `.env.local` at the repo root (git ignores it):

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<project ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon / publishable key>
SUPABASE_SERVICE_ROLE_KEY=<service-role / secret key>   # server only
```

The service-role key bypasses row-level security. It is read on the server only: by demo sign-in
(`src/lib/supabase/admin.ts`), the nightly reset (`/api/cron/reset-demo`) and the `npm run` scripts. Never give it a
`NEXT_PUBLIC_` prefix. The survey and the school come from the link (`/survey/<id>`), so no ID is needed here.
`CRON_SECRET` (a random value; the nightly reset refuses every call without it) is needed only in the host.

Set the same variables in your host (for example Vercel) when you deploy. Mark the service-role key as sensitive.

**Survey links (task 21, after script `027`).** The school lead's "Email links" on `/admin/survey` needs two more
server-only variables, in `.env.local` and the host (Production and Preview), never with a `NEXT_PUBLIC_` prefix:

```bash
RESEND_API_KEY=<a Resend API key with sending access, for your verified sending domain>
SURVEY_SEND_KEY=<a random secret: openssl rand -hex 32>
```

Then store the send key's SHA-256 in the database (only the hash; the database refuses every issue or withdraw call
until it is there, and one whose key doesn't match):

```sql
insert into survey_private.send_key (key_hash) values (encode(extensions.digest('<SURVEY_SEND_KEY>', 'sha256'), 'hex'));
```

or compute the hash locally (`printf %s "$SURVEY_SEND_KEY" | shasum -a 256`) and insert that, so the key itself never
reaches the database. To change the key later, `update survey_private.send_key set key_hash = '<new hash>'` and change
it in the host at the same time.

## 5. Link your account to a profile

Every profile in the seed is unlinked: nobody can sign in as anyone yet. The seed's sample profiles have made-up emails
(`@demo.mentorful.co`), so they still need the manual link below. A real roster does not: on first sign-in, `/auth/callback`
calls `claim_my_profile()` (script `032`), which links the login to the one unclaimed, non-demo profile whose email matches
the signed-in address (any case). If the address is on more than one roster it links nothing and the dashboard says to ask
the school lead.

To sign in as the school lead:

1. Run the app (`npm install && npm run dev` from the repo root), sign in at `/login` with your own email, and click the link. You land on
   `/dashboard`, which says "No teacher profile is linked to <your email>". That is expected, and the sign-in created your login.
2. In the SQL editor, attach that login to the sample admin, "Morgan Reyes":

   ```sql
   update public.profiles
   set auth_user_id = (select id from auth.users where lower(email) = lower('<your email>'))
   where email = 'admin@demo.mentorful.co' and auth_user_id is null;
   ```

3. Open `/admin` for the leadership dashboard and `/admin/map` for the faculty map. Signing in always lands on `/dashboard`;
   there is no admin landing yet.

To try the teacher side too, sign in with a second address you own (for example `you+teacher@gmail.com`) and link it the same way
to a teacher, for example `where email = 'amelia.chen@demo.mentorful.co'`.

Nothing in the seed creates a profile when someone signs up. The original project's `handle_new_user` trigger lived in the
`auth` schema and isn't part of the seed, and it is out of date. Don't recreate it: a real roster is claimed on
first sign-in (requirement A5, script `032`), and the seed's sample profiles are linked by hand as above.

## 6. Check the privacy rules

Signed in as the admin, these should hold. They held on the local test copy and on a real Supabase project:

| As | Check | Expected |
|---|---|---|
| Admin | Read `conversation_logs` directly | 0 rows (an admin is not part of any conversation) |
| Admin | `conversation_log_count(null)` | 32 |
| Admin | Read `survey_responses` directly | 0 rows (only the report reads them, with the service key) |
| Not signed in | Read `survey_items` | 26 rows (the survey is open by design during the pilot; requirement P4) |
| Not signed in | Read `profiles` | 0 rows |
| Teacher | Forge a log or a pre-approved pairing | Refused. Check it with `psql "<connection string>" -X -f scripts/016_verify.sql`, which also checks that saving and submitting a draft still work |
| Teacher | Change their own `role`, `school_id` or `email` | Refused. Check it with `psql "<connection string>" -X -f scripts/015_verify.sql` once you have signed in once; it signs in as a sample teacher inside a transaction it rolls back, and prints PASS or FAIL per case |
