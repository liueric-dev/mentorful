# Setting up Mentorful on your own Supabase project

The app needs a Supabase project: Postgres with row-level security, emailed-link sign-in, and the anon and service-role keys.
Everything it needs is in this repo. You do not need access to the original project.

These steps were tested on a local Postgres with stand-ins for Supabase's built-in roles and `auth` schema, not yet on a real
Supabase project.

## 1. Create the project

Create a project at supabase.com (the free plan is enough) and keep the database password. Supabase runs Postgres 17, which is
what the seed file was made from.

## 2. Load the seed database

`apps/web/db/mentorful_seed.sql` holds the schema, the row-level security policies, the database functions and the sample data:
the "Mentorful Sandbox" school, 50 demo teachers and 1 admin, 32 pairings and conversation logs, the 26 survey questions and 50
synthetic survey respondents.

It has to be loaded with `psql` (on a Mac: `brew install libpq`, or the `postgresql` formula). The Supabase SQL editor cannot run
it, because the data is in `COPY ... FROM stdin` blocks.

1. In Supabase, open **Connect** and copy the connection string. Use the direct connection, or the session pooler if your
   network has no IPv6, and put your database password in it.
2. Load the file and stop at the first error:

   ```bash
   psql "<connection string>" -v ON_ERROR_STOP=1 -f apps/web/db/mentorful_seed.sql
   ```

3. Run Nick's script 014, which the admin dashboard needs. It isn't in the seed. You can use the SQL editor or `psql`:

   ```bash
   psql "<connection string>" -v ON_ERROR_STOP=1 -f apps/web/scripts/014_conversation_log_count.sql
   ```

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

Create `apps/web/.env.local` (git ignores it):

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<project ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon / publishable key>
SUPABASE_SERVICE_ROLE_KEY=<service-role / secret key>   # server only; read by src/lib/report/data.ts
NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID=ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f
NEXT_PUBLIC_CULTURE_SCAN_SCHOOL_ID=a0000000-0000-0000-0000-000000000001
```

The two IDs are the survey and the school in the seed. The service-role key goes away once requirement P6 is built.

Set the same variables in your host (for example Vercel) when you deploy. Mark the service-role key as sensitive.

## 5. Link your account to a profile

Every profile in the seed is unlinked: nobody can sign in as anyone yet. To sign in as the school lead:

1. Run the app (`cd apps/web && npm install && npm run dev`), sign in at `/login` with your own email, and click the link. You land on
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
`auth` schema and isn't part of the seed, and it is out of date. Don't recreate it: linking by hand is the setup until
requirement A5 is built.

## 6. Check the privacy rules

Signed in as the admin, these should hold. They held on the local test copy:

| As | Check | Expected |
|---|---|---|
| Admin | Read `conversation_logs` directly | 0 rows (an admin is not part of any conversation) |
| Admin | `conversation_log_count(null)` | 32 |
| Admin | Read `survey_responses` directly | 0 rows (only the report reads them, with the service key) |
| Not signed in | Read `survey_items` | 26 rows (the survey is open by design during the pilot; requirement P4) |
| Not signed in | Read `profiles` | 0 rows |

**A known hole to fix first (requirement A7):** a signed-in teacher can change their own `role` to `admin`. Don't let anyone you
don't trust sign in until that is fixed.
