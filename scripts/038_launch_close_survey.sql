-- 038: the school lead launches and closes a Culture Scan (requirement S4, part 2; task 35). Rule 9: the nightly
-- demo reset removes surveys a visitor launched.
--
-- Before this script surveys were written only by `npm run demo:setup` and by hand: authenticated has no write
-- path to surveys. The seed's "admins can manage surveys" (ALL, through is_admin()) was dropped by 016, and no
-- later script added a write policy; "school members can read surveys" (SELECT, authenticated since 018) is the
-- only policy. Supabase's default table grants still give authenticated INSERT/UPDATE/DELETE, but with RLS on and
-- no write policy an insert is refused (42501) and an update or delete matches no row. This script changes no
-- policy or table grant on surveys (asserted); the two functions below are the only way in.
--
--   * public.launch_survey(p_closes_at timestamptz default null) returns the new survey's id. The template is the
--     instrument (S4, decided 2026-12-14): the next wave of the School Culture Scan, wave = the school's highest +
--     1 (or 1), status 'active', the optional close date, which must be in the future (22023). Launches are
--     serialised per school by a transaction-scoped advisory lock, so two can't take the same wave. Several open
--     surveys are allowed.
--   * public.close_survey(p_survey uuid) sets status 'closed' and closes_at = now() on an open survey of the
--     caller's school. A closed survey's report is released if it meets the floor (023). Refused with 42501 for
--     another school's survey (or none) and for any survey of the demo school, launched by a visitor or not
--     (decided 2026-12-14: /report and /admin show the latest closed survey, so a visitor's closed, empty wave
--     would replace the demo's report for everyone until the nightly reset); 22023 for one already closed. The
--     demo school is the school whose surveys are in demo_baseline.surveys, not an id written here.
--   Both SECURITY DEFINER with a fixed search_path, 42501 unless is_school_admin(), EXECUTE for authenticated only.
--
-- Rule 9: snapshots the demo school's surveys into demo_baseline.surveys (id, wave, status, closes_at, name) and
-- redefines public.reset_demo() as 027's exactly (asserted) plus: delete the demo school's surveys that are not in
-- the snapshot (their answers, invitations and used codes first, explicitly), put every snapshot survey's wave,
-- status, closes_at and name back, and return surveys_deleted. Refuses to snapshot unless the demo school's
-- surveys are exactly task 34's three, with only synthetic answers and no invitations or used codes (so: right
-- after a reset).
--
-- Re-running this script retakes the snapshot, so only re-run it right after a reset. To retake the whole demo
-- snapshot: re-run 035 (never 021), then 027, then this script. Re-running 027 alone after this script fails its
-- own check (reset_demo() would lose 038's lines) and changes nothing.
-- Asserts its end state; safe to re-run. Test: scripts/038_verify.sql (rolled back; changes nothing).

begin;

-- 0. Preflight, and what this script must not change.
do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  got text;
begin
  if to_regclass('public.survey_codes_used') is null or to_regclass('demo_baseline.roster') is null
     or (select prosrc from pg_proc where oid = 'public.reset_demo()'::regprocedure) !~ 'survey_codes_used_deleted' then
    raise exception '038: reset_demo() is not 027''s. Apply 035 and 027 first.';
  end if;
  if to_regprocedure('public.is_school_admin()') is null or to_regprocedure('public.my_school_id()') is null
     or to_regprocedure('public.survey_is_open(uuid)') is null then
    raise exception '038: is_school_admin(), my_school_id() or survey_is_open() is missing.';
  end if;

  -- The demo school's surveys: exactly task 34's three, by id, wave and status; the closed two closed in the past.
  select string_agg(s.id || ':' || coalesce(s.wave::text, '-') || ':' || coalesce(s.status, '-'), ', '
                    order by s.id::text collate "C")
    into got
    from public.surveys s where s.school_id = demo;
  if got is distinct from
     'd3300000-0000-4000-8000-000000000301:3:active, d3300000-0000-4000-8000-000000000302:2:closed, '
     'ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f:1:closed' then
    raise exception '038: the demo school''s surveys are [%], expected task 34''s three (wave 1 and 2 closed, '
                    'wave 3 open). Run npm run demo:setup and the follow-up seeder, then reset_demo(), first.', got;
  end if;
  if exists (select 1 from public.surveys
              where id in ('ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f', 'd3300000-0000-4000-8000-000000000302')
                and (closes_at is null or closes_at > now()))
     or exists (select 1 from public.surveys
                 where id = 'd3300000-0000-4000-8000-000000000301' and closes_at is not null and closes_at <= now()) then
    raise exception '038: waves 1 and 2 must have closed in the past and wave 3 must be open.';
  end if;

  -- Their answers: the synthetic ones only. No invitations or used codes: right after a reset.
  select format('%s / %s / %s / %s / %s',
           (select count(*) from public.survey_responses
             where survey_id = 'ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f' and synthetic),
           (select count(*) from public.survey_responses
             where survey_id = 'd3300000-0000-4000-8000-000000000302' and synthetic),
           (select count(*) from public.survey_responses where school_id = demo and not synthetic),
           (select count(*) from public.survey_invitations i join public.surveys s on s.id = i.survey_id
             where s.school_id = demo),
           (select count(*) from public.survey_codes_used u join public.surveys s on s.id = u.survey_id
             where s.school_id = demo))
    into got;
  if got is distinct from '1300 / 1196 / 0 / 0 / 0' then
    raise exception '038: synthetic answers (wave 1, wave 2) / real answers / invitations / used codes are %, '
                    'expected 1300 / 1196 / 0 / 0 / 0. Run the follow-up seeder, or call reset_demo(), first.', got;
  end if;
end $$;

create temporary table _038_before (what text primary key, val text) on commit drop;

create function pg_temp._038_fingerprint(t text) returns text language plpgsql as $f$
declare
  fp text;
begin
  execute format(
    $q$select (select string_agg(column_name, ',' order by ordinal_position)
                 from information_schema.columns
                where table_schema = 'demo_baseline' and table_name = %L)
            || ':' || count(*) || ':'
            || coalesce(md5(string_agg(to_jsonb(x)::text, ',' order by to_jsonb(x)::text collate "C")), '')
       from demo_baseline.%I x$q$, t, t) into fp;
  return fp;
end $f$;

-- Every API role's table privileges on surveys, as text.
create function pg_temp._038_survey_grants() returns text language sql as $f$
  select string_agg(r || ':' || p, ', ' order by r collate "C", p collate "C")
    from unnest(array['anon', 'authenticated', 'service_role']) r,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
   where has_table_privilege(r, 'public.surveys', p);
$f$;

create function pg_temp._038_survey_policies() returns text language sql as $f$
  select string_agg(policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                    coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by policyname collate "C")
    from pg_policies where schemaname = 'public' and tablename = 'surveys';
$f$;

do $$
declare
  t text;
begin
  for t in select table_name from information_schema.tables
            where table_schema = 'demo_baseline' and table_name <> 'surveys' order by table_name collate "C" loop
    insert into _038_before values ('snapshot ' || t, pg_temp._038_fingerprint(t));
  end loop;
  insert into _038_before values ('snapshot acl', (select nspacl::text from pg_namespace where nspname = 'demo_baseline'));
  insert into _038_before values ('survey grants', pg_temp._038_survey_grants());
  insert into _038_before values ('survey policies', pg_temp._038_survey_policies());
  insert into _038_before values ('reset_demo', (select prosrc from pg_proc where oid = 'public.reset_demo()'::regprocedure));
end $$;

-- 1. Launch.
create or replace function public.launch_survey(p_closes_at timestamptz default null)
  returns uuid
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  school    uuid;
  next_wave int;
  new_id    uuid;
begin
  if not public.is_school_admin() then
    raise exception 'Only a school lead can start a Culture Scan.' using errcode = '42501';
  end if;
  school := public.my_school_id();
  if school is null then
    raise exception 'Your profile isn''t attached to a school yet.' using errcode = '42501';
  end if;
  if p_closes_at is not null and p_closes_at <= now() then
    raise exception 'The close date must be in the future.' using errcode = '22023';
  end if;

  -- One launch at a time per school, so two can't both read the same highest wave. Each statement after the
  -- lock sees what an earlier launch committed.
  perform pg_advisory_xact_lock(hashtextextended('launch_survey:' || school, 0));

  select coalesce(max(s.wave), 0) + 1 into next_wave from public.surveys s where s.school_id = school;

  insert into public.surveys (school_id, name, wave, status, closes_at, anonymity)
  values (school, 'School Culture Scan', next_wave, 'active', p_closes_at, 'anonymous')
  returning id into new_id;

  return new_id;
end;
$$;

-- 2. Close.
create or replace function public.close_survey(p_survey uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  survey_school uuid;
begin
  if not public.is_school_admin() then
    raise exception 'Only a school lead can close a Culture Scan.' using errcode = '42501';
  end if;

  select s.school_id into survey_school from public.surveys s where s.id = p_survey for update;
  if survey_school is null or survey_school is distinct from public.my_school_id() then
    raise exception 'That survey isn''t one of your school''s.' using errcode = '42501';
  end if;

  -- The demo school: the one whose surveys the demo snapshot holds. No survey of it can be closed.
  if exists (select 1 from demo_baseline.surveys b join public.surveys s on s.id = b.id
              where s.school_id = survey_school) then
    raise exception 'Surveys can''t be closed in the demo; a school lead closes them here' using errcode = '42501';
  end if;

  if not public.survey_is_open(p_survey) then
    raise exception 'This survey is already closed.' using errcode = '22023';
  end if;

  update public.surveys set status = 'closed', closes_at = now() where id = p_survey;
end;
$$;

revoke all on function public.launch_survey(timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.close_survey(uuid)         from public, anon, authenticated, service_role;
grant execute on function public.launch_survey(timestamptz) to authenticated;
grant execute on function public.close_survey(uuid)         to authenticated;

comment on function public.launch_survey(timestamptz) is
  'A school lead starts the next wave of the School Culture Scan (S4): wave = highest + 1, active, optional future close date. Returns its id.';
comment on function public.close_survey(uuid) is
  'A school lead closes an open survey of their school now (S4); never in the demo school (42501). Releases the report if it meets the floor (023).';

-- 3. The snapshot of the demo school's surveys (rule 9). Retaken on a re-run.
drop table if exists demo_baseline.surveys;
create table demo_baseline.surveys as
  select id, wave, status, closes_at, name
    from public.surveys where school_id = 'a0000000-0000-0000-0000-000000000001';
alter table demo_baseline.surveys add primary key (id);

revoke all on demo_baseline.surveys from public, anon, authenticated;
grant select on demo_baseline.surveys to service_role;

-- 4. The nightly reset: 027's reset_demo() exactly, plus the surveys a visitor launched (rule 9).
create or replace function public.reset_demo()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  before jsonb;
  n_invites int;
  n_real int;
  n_profiles int;
  n_deleted int;
  n_invitations int;
  n_codes int;
  n_surveys int;
begin
  select jsonb_build_object(
           'cycles',   (select count(*) from public.cycles            where school_id = demo),
           'pairings', (select count(*) from public.pairings          where school_id = demo),
           'logs',     (select count(*) from public.conversation_logs where school_id = demo))
    into before;

  -- Clear the school's cycles, pairings and logs (each delete would cascade on its own; all three are listed
  -- so nothing depends on which cascades exist), and its invites, which point at profiles (invited_by).
  delete from public.conversation_logs where school_id = demo;
  delete from public.pairings          where school_id = demo;
  delete from public.cycles            where school_id = demo;
  delete from public.invites where school_id = demo;
  get diagnostics n_invites = row_count;

  -- Survey links (027): invitations and used codes of the school's surveys. Before the roster rows below, so the
  -- count includes the invitations of rows a visitor added.
  delete from public.survey_invitations i using public.surveys s where s.id = i.survey_id and s.school_id = demo;
  get diagnostics n_invitations = row_count;
  delete from public.survey_codes_used u using public.surveys s where s.id = u.survey_id and s.school_id = demo;
  get diagnostics n_codes = row_count;

  -- Roster rows a visitor added (033's add_to_roster), claimed or not. No auth user is deleted.
  delete from public.profiles p
   where p.school_id = demo
     and not exists (select 1 from demo_baseline.roster r where r.id = p.id);
  get diagnostics n_deleted = row_count;

  -- Rebuild, parents first. Column lists are explicit; 021_verify checks they cover every column.
  insert into public.cycles
    (id, school_id, name, academic_year, starts_at, ends_at, status, created_at, strategic_priority, neon_id)
  select id, school_id, name, academic_year, starts_at, ends_at, status, created_at, strategic_priority, neon_id
    from demo_baseline.cycles;

  insert into public.pairings
    (id, school_id, cycle_id, host_id, visitor_id, status, requested_by, approved_by, approved_at, created_at,
     domain, strategic_tag, neon_id)
  select id, school_id, cycle_id, host_id, visitor_id, status, requested_by, approved_by, approved_at, created_at,
         domain, strategic_tag, neon_id
    from demo_baseline.pairings;

  insert into public.conversation_logs
    (id, school_id, pairing_id, cycle_id, logged_by, domain, concern, strength_noted, more_frequently,
     less_frequently, resources, obstacles, is_visit_debrief, visit_data, created_at, vision, host_id, visitor_id,
     strategic_tag, status, submitted_at, neon_id, strength_tags)
  select id, school_id, pairing_id, cycle_id, logged_by, domain, concern, strength_noted, more_frequently,
         less_frequently, resources, obstacles, is_visit_debrief, visit_data, created_at, vision, host_id, visitor_id,
         strategic_tag, status, submitted_at, neon_id, strength_tags
    from demo_baseline.conversation_logs;

  -- Every roster row's role, names, department and email, where a visitor changed them (set_member_role).
  -- auth_user_id is never written.
  update public.profiles p
     set role = r.role, first_name = r.first_name, last_name = r.last_name, department = r.department,
         email = r.email
    from demo_baseline.roster r
   where p.id = r.id
     and (p.role, p.first_name, p.last_name, p.department, p.email)
         is distinct from (r.role, r.first_name, r.last_name, r.department, r.email);

  -- The demo accounts' own profile edits (021).
  update public.profiles p
     set first_name = b.first_name, last_name = b.last_name, department = b.department,
         years_teaching = b.years_teaching, teaching_style = b.teaching_style, inspiration = b.inspiration,
         strength_tags = b.strength_tags, personality_tags = b.personality_tags,
         onboarding_complete = b.onboarding_complete, updated_at = b.updated_at
    from demo_baseline.profiles b
   where p.id = b.id;
  get diagnostics n_profiles = row_count;

  -- The seed has no real survey answers. Synthetic answers cannot be changed by anyone.
  delete from public.survey_responses where school_id = demo and not synthetic;
  get diagnostics n_real = row_count;

  -- Surveys a visitor launched (038's launch_survey()): every survey of the school not in demo_baseline.surveys,
  -- with its answers, invitations and used codes deleted first, explicitly (the deletes above have already
  -- cleared most of them). Then every snapshot survey's wave, status, close date and name put back.
  delete from public.survey_responses r using public.surveys s
   where s.id = r.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.survey_invitations i using public.surveys s
   where s.id = i.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.survey_codes_used u using public.surveys s
   where s.id = u.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.surveys s
   where s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  get diagnostics n_surveys = row_count;
  update public.surveys s
     set wave = b.wave, status = b.status, closes_at = b.closes_at, name = b.name
    from demo_baseline.surveys b
   where s.id = b.id
     and (s.wave, s.status, s.closes_at, s.name) is distinct from (b.wave, b.status, b.closes_at, b.name);

  return jsonb_build_object(
    'before', before,
    'after', jsonb_build_object(
      'cycles',   (select count(*) from public.cycles            where school_id = demo),
      'pairings', (select count(*) from public.pairings          where school_id = demo),
      'logs',     (select count(*) from public.conversation_logs where school_id = demo)),
    'profiles_restored', n_profiles,
    'profiles_deleted', n_deleted,
    'invites_deleted', n_invites,
    'survey_invitations_deleted', n_invitations,
    'survey_codes_used_deleted', n_codes,
    'surveys_deleted', n_surveys,
    'real_survey_answers_deleted', n_real,
    'at', now());
end;
$fn$;

comment on function public.reset_demo() is
  'Puts the demo school back to its seed state from demo_baseline (M4; 021, widened by 035 to the roster and strength_tags, by 027 to survey invitations and used codes, and by 038 to surveys a visitor launched). service_role only; called nightly by /api/cron/reset-demo.';

revoke all on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;

-- The lines 038 adds to 027's reset_demo(), for the end-state check that the rest is 027's exactly. Temporary.
create function pg_temp._038_reset_additions(i int) returns text language sql immutable as $add$
  select (array[$a1$  n_surveys int;
$a1$, $a2$
  -- Surveys a visitor launched (038's launch_survey()): every survey of the school not in demo_baseline.surveys,
  -- with its answers, invitations and used codes deleted first, explicitly (the deletes above have already
  -- cleared most of them). Then every snapshot survey's wave, status, close date and name put back.
  delete from public.survey_responses r using public.surveys s
   where s.id = r.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.survey_invitations i using public.surveys s
   where s.id = i.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.survey_codes_used u using public.surveys s
   where s.id = u.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.surveys s
   where s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  get diagnostics n_surveys = row_count;
  update public.surveys s
     set wave = b.wave, status = b.status, closes_at = b.closes_at, name = b.name
    from demo_baseline.surveys b
   where s.id = b.id
     and (s.wave, s.status, s.closes_at, s.name) is distinct from (b.wave, b.status, b.closes_at, b.name);
$a2$, $a3$    'surveys_deleted', n_surveys,
$a3$])[i];
$add$;
create function pg_temp._038_strip(src text) returns text language sql immutable as $strip$
  select replace(replace(replace(src, pg_temp._038_reset_additions(1), ''), pg_temp._038_reset_additions(2), ''),
                 pg_temp._038_reset_additions(3), '');
$strip$;

-- 5. Assert the end state, or roll back.
do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  got  text;
  f    record;
  t    record;
  r    text;
begin
  -- The two functions: definer, fixed search_path, volatile; EXECUTE for authenticated only; no PUBLIC.
  for f in select * from (values ('launch_survey(timestamptz)'), ('close_survey(uuid)')) v(sig) loop
    select p.prosecdef, p.proconfig, p.provolatile into t from pg_proc p where p.oid = ('public.' || f.sig)::regprocedure;
    if not t.prosecdef or t.proconfig is distinct from array['search_path=public, pg_temp'] or t.provolatile <> 'v' then
      raise exception '038: % is not a volatile security definer with a fixed search_path', f.sig;
    end if;
    select string_agg(x.r, ',' order by x.r collate "C") into got
      from unnest(array['anon', 'authenticated', 'service_role']) x(r)
     where has_function_privilege(x.r, 'public.' || f.sig, 'EXECUTE');
    if got is distinct from 'authenticated' then
      raise exception '038: % is executable by [%], expected [authenticated]', f.sig, got;
    end if;
    if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                where p.oid = ('public.' || f.sig)::regprocedure and a.grantee = 0) then
      raise exception '038: % is executable by PUBLIC', f.sig;
    end if;
  end loop;

  -- surveys: the same policies and grants as before, and no write policy.
  if pg_temp._038_survey_policies() is distinct from (select val from _038_before where what = 'survey policies')
     or pg_temp._038_survey_grants() is distinct from (select val from _038_before where what = 'survey grants') then
    raise exception '038: the policies or grants on surveys changed';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'surveys' and cmd <> 'SELECT') then
    raise exception '038: surveys has a write policy';
  end if;

  -- The snapshot: these columns, exactly the demo school's surveys, readable by service_role only.
  select string_agg(column_name || ' ' || data_type, ', ' order by ordinal_position) into got
    from information_schema.columns where table_schema = 'demo_baseline' and table_name = 'surveys';
  if got is distinct from 'id uuid, wave integer, status text, closes_at timestamp with time zone, name text' then
    raise exception '038: demo_baseline.surveys columns are [%]', got;
  end if;
  if (select count(*) from demo_baseline.surveys) <> 3
     or exists ((select id, wave, status, closes_at, name from public.surveys where school_id = demo
                 except select id, wave, status, closes_at, name from demo_baseline.surveys)
                union all
                (select id, wave, status, closes_at, name from demo_baseline.surveys
                 except select id, wave, status, closes_at, name from public.surveys where school_id = demo)) then
    raise exception '038: demo_baseline.surveys does not match the demo school''s surveys';
  end if;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    select string_agg(p, ',' order by p collate "C") into got
      from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, 'demo_baseline.surveys', p);
    if got is distinct from (case when r = 'service_role' then 'SELECT' end) then
      raise exception '038: % holds [%] on demo_baseline.surveys', r, got;
    end if;
  end loop;

  -- The rest of demo_baseline untouched.
  for t in select what, val from _038_before where what like 'snapshot %' and what <> 'snapshot acl' loop
    if pg_temp._038_fingerprint(substr(t.what, 10)) is distinct from t.val then
      raise exception '038: demo_baseline.% changed', substr(t.what, 10);
    end if;
  end loop;
  if (select count(*) from information_schema.tables where table_schema = 'demo_baseline' and table_name <> 'surveys')
     <> (select count(*) from _038_before where what like 'snapshot %' and what <> 'snapshot acl')
     or (select nspacl::text from pg_namespace where nspname = 'demo_baseline')
        is distinct from (select val from _038_before where what = 'snapshot acl') then
    raise exception '038: the demo_baseline schema changed';
  end if;

  -- reset_demo(): 027's function exactly, plus the 038 lines (a re-run finds 038's and strips it the same way).
  select prosecdef, proconfig, prosrc into t from pg_proc where oid = 'public.reset_demo()'::regprocedure;
  if t.prosecdef or t.proconfig is distinct from array['search_path=""'] then
    raise exception '038: reset_demo() must stay SECURITY INVOKER with search_path ''''';
  end if;
  if position(pg_temp._038_reset_additions(1) in t.prosrc) = 0 or position(pg_temp._038_reset_additions(2) in t.prosrc) = 0
     or position(pg_temp._038_reset_additions(3) in t.prosrc) = 0 then
    raise exception '038: reset_demo() lacks the launched-survey deletes';
  end if;
  if pg_temp._038_strip(t.prosrc) is distinct from pg_temp._038_strip((select val from _038_before where what = 'reset_demo'))
     or pg_temp._038_strip(t.prosrc) !~ 'survey_codes_used_deleted' then
    raise exception '038: reset_demo() differs from 027''s beyond the launched-survey deletes';
  end if;
  select string_agg(q.who, ', ' order by q.who collate "C") into got
    from unnest(array['anon', 'authenticated']) q(who)
   where has_function_privilege(q.who, 'public.reset_demo()', 'execute');
  if got is not null or not has_function_privilege('service_role', 'public.reset_demo()', 'execute') then
    raise exception '038: reset_demo() must be executable by service_role only (%)', got;
  end if;

  raise notice '038: launch_survey() and close_survey() in place (authenticated only; no survey of the demo school '
               'can be closed); reset_demo() removes surveys a visitor launched';
end $$;

drop function pg_temp._038_strip(text);
drop function pg_temp._038_reset_additions(int);
drop function pg_temp._038_fingerprint(text);
drop function pg_temp._038_survey_grants();
drop function pg_temp._038_survey_policies();

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
