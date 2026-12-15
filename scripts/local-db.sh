#!/usr/bin/env bash
# A throwaway local Postgres that looks like this copy's live Supabase database, for testing a numbered SQL
# script before the coordinator applies it to live. Never points at the live project.
#
#   scripts/local-db.sh up <port>      build a fresh one (replaces any existing one on that port), then run the
#                                      verify scripts as a smoke test
#   scripts/local-db.sh down <port>    stop it and delete its files
#   scripts/local-db.sh url <port>     print its connection string
#   scripts/local-db.sh test <port>    up, then scripts/privacy_verify.sql, then down (npm run test:db -- <port>)
#   scripts/local-db.sh demo-surveys <port>  the demo's three surveys: waves 1 and 2 closed (2 with its synthetic
#                                      follow-up), wave 3 open (after 023)
#
# Then:  psql "$(scripts/local-db.sh url 55433)" -X -f scripts/0NN_verify.sql
#
# What "up" builds, in order:
#   1. Supabase stand-ins: roles anon, authenticated, service_role (bypasses RLS), authenticator; schema auth with
#      auth.users and auth.uid() (reads the sub claim the way Supabase does); schema extensions with pgcrypto;
#      Supabase's default grants on public.
#   2. db/mentorful_seed.sql (a PG17 dump: its transaction_timeout line is dropped so it loads on PG16).
#   3. The scripts in APPLIED below, in order, with the demo rows added just before 021, as on live. DEMO_SURVEYS
#      in that list runs demo_surveys() below: the three surveys `npm run demo:setup` writes on live, and the
#      follow-up's synthetic answers `npm run synthetic:follow-up` writes (on live both ran after 027; no
#      preflight between 023 and 027 depends on that order).
#   4. Four logins, as on live: two developer logins (the first linked to Morgan Reyes, the sample admin; the
#      second to Amelia Chen, a sample teacher) and the two demo accounts. The verify scripts sign in as the first.
#
# Needs Homebrew's postgresql@16 (initdb, pg_ctl, psql on PATH) and node. Files go in $MENTORFUL_PG_DIR, or
# ${TMPDIR:-/tmp}/mentorful-pg-<port>. Each session uses its own port (see docs/tasks/README.md).

set -euo pipefail

# Scripts applied to the live project, in order. When the coordinator applies a new one to live, add it here in
# the same commit as the CLAUDE.md setup record, so local databases keep matching live.
APPLIED=(014 015 016 017 018 019 020 DEMO 021 025 031 022 032 030 023 DEMO_SURVEYS 033 034 035 026 028 029 036 027 037 039 038 040 041 042 044 045 043 046 047 048 049 050 051 052 053)
# Verify scripts run as the smoke test after "up" (each is rolled back).
VERIFY=(015 016 017 018 019 021 025 031 022 032 030 023 033 034 035 026 028 029 036 027 037 039 038 040 041 042 044 045 043 046 047 048 049 050 051 052 053)

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cmd="${1:-}"
port="${2:-}"
if [[ -z "$cmd" || -z "$port" || ! "$port" =~ ^[0-9]+$ ]]; then
  sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
fi

dir="${MENTORFUL_PG_DIR:-${TMPDIR:-/tmp}/mentorful-pg-$port}"
dir="${dir%/}"
url="postgresql://postgres@localhost:$port/mentorful"

p() { psql "$url" -X -q -v ON_ERROR_STOP=1 "$@"; }

# The demo's three surveys (requirements P5, S4; tasks 11 and 34), as scripts/setup-demo-accounts.ts writes them,
# then the follow-up's synthetic answers, as `npm run synthetic:follow-up` writes them on live: the seeder prints
# the same rows as SQL (--sql; fixed respondent ids and created_at). Keep in step with those files and with
# DEMO_SURVEY_BASELINE_ID / DEMO_SURVEY_FOLLOW_UP_ID / DEMO_SURVEY_OPEN_ID in src/lib/demo.ts. Converges on a
# re-run. Needs node.
demo_surveys() {
  p <<'SQL'
update public.surveys
   set status = 'closed', closes_at = created_at
 where id = 'ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f';
insert into public.surveys (id, school_id, name, wave, status, closes_at, anonymity, created_at) values
  ('d3300000-0000-4000-8000-000000000302', 'a0000000-0000-0000-0000-000000000001', 'School Culture Scan', 2,
   'closed', '2026-11-20T17:00:00Z', 'anonymous', '2026-10-05T13:00:00Z'),
  ('d3300000-0000-4000-8000-000000000301', 'a0000000-0000-0000-0000-000000000001', 'School Culture Scan', 3,
   'active', null, 'anonymous', '2026-12-13T00:00:00Z')
on conflict (id) do update set
  school_id = excluded.school_id, name = excluded.name, wave = excluded.wave, status = excluded.status,
  closes_at = excluded.closes_at, anonymity = excluded.anonymity, created_at = excluded.created_at;
SQL
  (cd "$REPO" && node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/seed-synthetic-culture-scan.ts --wave=2 --sql) | p
}

stop() {
  if [[ -f "$dir/data/postmaster.pid" ]]; then
    pg_ctl -D "$dir/data" -m fast stop >/dev/null 2>&1 || true
  fi
}

case "$cmd" in
  url)
    echo "$url"
    exit 0
    ;;
  down)
    stop
    rm -rf "$dir"
    echo "local-db: stopped and removed $dir"
    exit 0
    ;;
  test)
    # The privacy tests (requirement O5): a fresh database with every verify script ("up"), then
    # scripts/privacy_verify.sql, then down, whatever happened. Logs of a failed run are kept in $dir.
    trap stop EXIT
    log="$(mktemp "${TMPDIR:-/tmp}/mentorful-test-$port.XXXXXX")"
    failed=()
    "$0" up "$port" 2>&1 | tee "$log" || true
    if ! grep -q '^local-db: ready at' "$log"; then
      failed+=("up (the database did not build)")
    else
      while read -r name; do failed+=("$name"); done < <(grep -o '[0-9A-Za-z_]*_verify FAILED' "$log" | sed 's/ FAILED//')
      echo "local-db: privacy_verify"
      if p -f "$REPO/scripts/privacy_verify.sql" >"$dir/verify-privacy.log" 2>&1; then
        echo "  privacy_verify ok"
      else
        echo "  privacy_verify FAILED (see $dir/verify-privacy.log)" >&2
        failed+=("privacy_verify")
      fi
    fi
    mkdir -p "$dir"
    mv "$log" "$dir/up.log"
    stop
    if (( ${#failed[@]} )); then
      for f in "$dir"/verify-*.log; do
        [[ -f "$f" ]] && grep -E 'FAIL|ERROR' "$f" | sed -E "s|^psql:[^ ]+ (NOTICE: +)?||; s|^|  $(basename "$f" .log): |" >&2 || true
      done
      rm -rf "$dir/data"
      echo "local-db test: FAILED: ${failed[*]}. Logs kept in $dir" >&2
      exit 1
    fi
    rm -rf "$dir"
    echo "local-db test: all passed (database removed)"
    exit 0
    ;;
  demo-surveys)
    demo_surveys
    echo "local-db: demo surveys set (waves 1 and 2 closed, wave 3 open)"
    exit 0
    ;;
  up) ;;
  *)
    echo "local-db: unknown command '$cmd' (up, down, url, test, demo-surveys)" >&2
    exit 2
    ;;
esac

for bin in initdb pg_ctl psql node; do
  command -v "$bin" >/dev/null || { echo "local-db: $bin not found (brew install postgresql@16; node for the demo's follow-up)" >&2; exit 1; }
done
if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 && [[ ! -f "$dir/data/postmaster.pid" ]]; then
  echo "local-db: port $port is in use by something else" >&2
  exit 1
fi

stop
rm -rf "$dir"
mkdir -p "$dir"
initdb -D "$dir/data" -U postgres --auth=trust >"$dir/initdb.log" 2>&1
pg_ctl -D "$dir/data" -l "$dir/postgres.log" -w \
  -o "-p $port -k $dir -c listen_addresses=localhost" start >/dev/null
psql "postgresql://postgres@localhost:$port/postgres" -X -q -c "create database mentorful" >/dev/null

echo "local-db: stand-ins"
p <<'SQL'
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role authenticator noinherit login;
grant anon, authenticated, service_role to authenticator;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
-- As Supabase defines it: the sub claim, from either form PostgREST sets.
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

-- As on Supabase: extensions live in schema extensions (pgcrypto among them), usable by the API roles. 027 needs
-- pgcrypto there and asserts it rather than creating it.
create schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

-- Supabase's defaults on public: every API role gets everything, and policies and later scripts narrow it.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
SQL

echo "local-db: seed"
grep -v '^SET transaction_timeout' "$REPO/db/mentorful_seed.sql" | p >/dev/null

echo "local-db: logins"
p <<'SQL'
-- All four have confirmed emails, as on live (a magic-link sign-in confirms it; A9's claim needs it).
insert into auth.users (id, email, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-00000000a001', 'dev-admin@local.test',       '2026-01-01 00:00:01+00', '2026-01-01 00:00:01+00'),
  ('00000000-0000-4000-8000-00000000a002', 'dev-teacher@local.test',     '2026-01-01 00:00:02+00', '2026-01-01 00:00:02+00'),
  ('00000000-0000-4000-8000-00000000a003', 'lead@demo.etotheric.com',    '2026-01-01 00:00:03+00', '2026-01-01 00:00:03+00'),
  ('00000000-0000-4000-8000-00000000a004', 'teacher@demo.etotheric.com', '2026-01-01 00:00:04+00', '2026-01-01 00:00:04+00');
update public.profiles set auth_user_id = '00000000-0000-4000-8000-00000000a001' where email = 'admin@demo.mentorful.co';
update public.profiles set auth_user_id = '00000000-0000-4000-8000-00000000a002' where email = 'amelia.chen@demo.mentorful.co';
SQL

# The rows scripts/setup-demo-accounts.ts writes (requirements M1, M3). Keep in step with that file.
demo_rows() {
  p <<'SQL'
insert into public.profiles (id, school_id, first_name, last_name, email, auth_user_id, onboarding_complete, role,
                             department, years_teaching, archetype_id, teaching_style, inspiration, strength_tags,
                             personality_tags, is_demo) values
  ('d3300000-0000-4000-8000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Imani', 'Ellis',
   'lead@demo.etotheric.com', '00000000-0000-4000-8000-00000000a003', true, 'admin', 'Leadership', 14, 'fixer',
   'architect', null, null, null, false),
  ('d3300000-0000-4000-8000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'Priya', 'Shah',
   'teacher@demo.etotheric.com', '00000000-0000-4000-8000-00000000a004', true, 'teacher', 'Science', 6, 'puzzler',
   'activator', 'Watching a student explain a lab result to the class in her own words.',
   '["Discussion Craft", "Mastery Checks"]', '["Analyst", "Entertainer"]', true);

insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, domain, strategic_tag,
                             approved_at, created_at) values
  ('d3300000-0000-4000-8000-000000000101', 'a0000000-0000-0000-0000-000000000001',
   '16ddcc27-4ccf-5879-8ede-2d13f22376a1', 'd3300000-0000-4000-8000-000000000002',
   'efbda83e-cb1c-5732-812a-c20bf863e375', 'approved', 'CLASSROOM', 'AI Adoption',
   '2025-10-14T15:30:00Z', '2025-10-14T15:30:00Z'),
  ('d3300000-0000-4000-8000-000000000102', 'a0000000-0000-0000-0000-000000000001',
   '16ddcc27-4ccf-5879-8ede-2d13f22376a1', '580d4475-12d0-5e91-9c65-2a622a314b71',
   'd3300000-0000-4000-8000-000000000002', 'approved', 'COMMUNICATION', 'AI Adoption',
   '2025-10-14T15:30:00Z', '2025-10-14T15:30:00Z');

insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by, domain,
                                      strategic_tag, vision, strength_noted, more_frequently, less_frequently,
                                      resources, is_visit_debrief, status, submitted_at, created_at) values
  ('d3300000-0000-4000-8000-000000000201', 'a0000000-0000-0000-0000-000000000001',
   'd3300000-0000-4000-8000-000000000102', '16ddcc27-4ccf-5879-8ede-2d13f22376a1',
   '580d4475-12d0-5e91-9c65-2a622a314b71', 'd3300000-0000-4000-8000-000000000002',
   '580d4475-12d0-5e91-9c65-2a622a314b71', 'COMMUNICATION', 'AI Adoption',
   'Families hear about learning before they hear about problems: a short, specific note home in the first month for every student.',
   'Strengths: warm, specific openers; students co-wrote two of the notes; a clear routine for when replies come in.',
   'More: quick positive calls on Fridays; inviting families into one lab day per unit.',
   'Less: long emails that bury the one thing a family can do at home.',
   'Support: share the note template with the department and try it with two families each.',
   true, 'submitted', '2025-10-21T20:10:00Z', '2025-10-21T20:10:00Z');

-- The seed cycle is active on the demo (task 19), so a teacher's pairing request lands in it.
update public.cycles set status = 'active' where id = '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
SQL
}

for n in "${APPLIED[@]}"; do
  if [[ "$n" == DEMO ]]; then
    echo "local-db: demo rows"
    demo_rows
    continue
  fi
  if [[ "$n" == DEMO_SURVEYS ]]; then
    echo "local-db: demo surveys"
    demo_surveys
    continue
  fi
  files=("$REPO"/scripts/"$n"_*.sql)
  script=""
  for f in "${files[@]}"; do [[ "$f" != *_verify.sql && -f "$f" ]] && script="$f"; done
  [[ -n "$script" ]] || { echo "local-db: no script $n in scripts/" >&2; exit 1; }
  echo "local-db: $(basename "$script")"
  p -f "$script" >"$dir/apply-$n.log" 2>&1 || { cat "$dir/apply-$n.log" >&2; exit 1; }
done

echo "local-db: smoke test"
failed=0
for n in "${VERIFY[@]}"; do
  if p -f "$REPO/scripts/${n}_verify.sql" >"$dir/verify-$n.log" 2>&1; then
    echo "  ${n}_verify ok"
  else
    echo "  ${n}_verify FAILED (see $dir/verify-$n.log)" >&2
    failed=1
  fi
done

counts=$(p -At -c "select (select count(*) from public.profiles) || ' profiles, ' ||
                          (select count(*) from public.pairings) || ' pairings, ' ||
                          (select count(*) from public.conversation_logs) || ' logs, ' ||
                          (select count(*) from public.survey_responses) || ' survey answers'")
echo "local-db: $counts"
echo "local-db: ready at $url (files in $dir)"
exit "$failed"
