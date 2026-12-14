-- 021: the nightly demo reset (requirement M4; also keeps the free project awake, O6).
--
-- Every demo visitor writes to this database through two shared accounts (M1). What they can write, read
-- off the policies after 015-019:
--   demo teacher   own profile (015's columns), logs on her pairings (draft, then submit), pending pairing
--                  requests for herself, survey answers
--   demo lead      own profile; INSERT, UPDATE and DELETE on cycles, pairings and invites in the school;
--                  survey answers
--   anyone         survey answers from the public /survey (synthetic = false)
-- Deletes cascade (cycle -> pairings -> conversation_logs), so a visitor as the school lead can remove the
-- whole cycle with its 34 pairings and 33 logs. The reset therefore rebuilds those three tables from a
-- snapshot instead of only removing what was added. The survey row has cycle_id null, so it and its
-- synthetic answers are not in that cascade, and no visitor can write surveys, survey_items or schools.
--
-- This script:
--   1. checks that the demo school is in its seed state (seed + scripts/setup-demo-accounts.ts),
--   2. snapshots it into schema demo_baseline (not exposed by the API; service_role may read it),
--   3. creates public.reset_demo(), executable by service_role only, which puts the school back,
--   4. asserts the end state, and reloads PostgREST's schema cache so the app can call the function.
--
-- Re-running it re-takes the snapshot, so only re-run after a reset, and update the counts in step 1 if
-- the seed or the demo setup changed on purpose. Called nightly by src/app/api/cron/reset-demo/route.ts.
--
-- SUPERSEDED BY 035 (task 19): do NOT re-run this script after 035. It would drop demo_baseline.roster and
-- redefine reset_demo() without the roster and conversation_logs.strength_tags. To retake the snapshot,
-- re-run 035 instead (right after a reset).
-- Test: scripts/021_verify.sql (rolled back; changes nothing).

begin;

-- 1. Preflight: the demo school must be in its seed state, or the snapshot would keep a visitor's edits.
do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  n_cycles int; n_pairings int; n_logs int; n_drafts int; n_pending int; n_invites int; n_real int; n_demo int;
begin
  select count(*) into n_cycles   from public.cycles            where school_id = demo;
  select count(*) into n_pairings from public.pairings          where school_id = demo;
  select count(*) into n_logs     from public.conversation_logs where school_id = demo;
  select count(*) into n_drafts   from public.conversation_logs where school_id = demo and status <> 'submitted';
  select count(*) into n_pending  from public.pairings          where school_id = demo and status <> 'approved';
  select count(*) into n_invites  from public.invites           where school_id = demo;
  select count(*) into n_real     from public.survey_responses  where school_id = demo and not synthetic;
  select count(*) into n_demo     from public.profiles
   where id in ('d3300000-0000-4000-8000-000000000001', 'd3300000-0000-4000-8000-000000000002');

  if (n_cycles, n_pairings, n_logs, n_drafts, n_pending, n_invites, n_real, n_demo)
     is distinct from (1, 34, 33, 0, 0, 0, 0, 2) then
    raise exception '021: the demo school is not in its seed state (cycles %, pairings %, logs %, drafts %, '
                    'non-approved pairings %, invites %, real survey answers %, demo profiles %). Expected '
                    '1, 34, 33, 0, 0, 0, 0, 2. Reset or clean it first.',
      n_cycles, n_pairings, n_logs, n_drafts, n_pending, n_invites, n_real, n_demo;
  end if;
end $$;

-- 2. The snapshot. Dropped and re-taken on every run of this script.
drop schema if exists demo_baseline cascade;
create schema demo_baseline;
comment on schema demo_baseline is
  'Seed state of the demo school, restored nightly by public.reset_demo() (M4). Not exposed by the API; service_role only. See scripts/021_demo_reset.sql.';

create table demo_baseline.cycles as
  select * from public.cycles where school_id = 'a0000000-0000-0000-0000-000000000001';
create table demo_baseline.pairings as
  select * from public.pairings where school_id = 'a0000000-0000-0000-0000-000000000001';
create table demo_baseline.conversation_logs as
  select * from public.conversation_logs where school_id = 'a0000000-0000-0000-0000-000000000001';
-- Only the two demo accounts' profiles, and only what a user may change on their own row (015's grant).
create table demo_baseline.profiles as
  select id, first_name, last_name, department, years_teaching, teaching_style, inspiration,
         strength_tags, personality_tags, onboarding_complete, updated_at
    from public.profiles
   where id in ('d3300000-0000-4000-8000-000000000001', 'd3300000-0000-4000-8000-000000000002');

revoke all on schema demo_baseline from public, anon, authenticated;
revoke all on all tables in schema demo_baseline from public, anon, authenticated;
grant usage on schema demo_baseline to service_role;
grant select on all tables in schema demo_baseline to service_role;

-- 3. The reset. SECURITY INVOKER: it runs as its caller, service_role, which bypasses RLS (including the
--    forced RLS on conversation_logs). One call is one transaction, so a visitor never sees it half done.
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
begin
  select jsonb_build_object(
           'cycles',   (select count(*) from public.cycles            where school_id = demo),
           'pairings', (select count(*) from public.pairings          where school_id = demo),
           'logs',     (select count(*) from public.conversation_logs where school_id = demo))
    into before;

  -- Clear the school's cycles, pairings and logs. Each delete would cascade on its own; all three are
  -- listed so nothing depends on which cascades exist.
  delete from public.conversation_logs where school_id = demo;
  delete from public.pairings          where school_id = demo;
  delete from public.cycles            where school_id = demo;

  -- Rebuild them, parents first. Column lists are explicit; 021_verify checks they cover every column.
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
     strategic_tag, status, submitted_at, neon_id)
  select id, school_id, pairing_id, cycle_id, logged_by, domain, concern, strength_noted, more_frequently,
         less_frequently, resources, obstacles, is_visit_debrief, visit_data, created_at, vision, host_id, visitor_id,
         strategic_tag, status, submitted_at, neon_id
    from demo_baseline.conversation_logs;

  -- The demo accounts' own profile edits. Nothing else on profiles is visitor-writable, and the
  -- developer's own logins (auth_user_id) are never touched.
  update public.profiles p
     set first_name = b.first_name, last_name = b.last_name, department = b.department,
         years_teaching = b.years_teaching, teaching_style = b.teaching_style, inspiration = b.inspiration,
         strength_tags = b.strength_tags, personality_tags = b.personality_tags,
         onboarding_complete = b.onboarding_complete, updated_at = b.updated_at
    from demo_baseline.profiles b
   where p.id = b.id;
  get diagnostics n_profiles = row_count;

  -- The seed has no invites and no real survey answers. Synthetic answers cannot be changed by anyone.
  delete from public.invites where school_id = demo;
  get diagnostics n_invites = row_count;
  delete from public.survey_responses where school_id = demo and not synthetic;
  get diagnostics n_real = row_count;

  return jsonb_build_object(
    'before', before,
    'after', jsonb_build_object(
      'cycles',   (select count(*) from public.cycles            where school_id = demo),
      'pairings', (select count(*) from public.pairings          where school_id = demo),
      'logs',     (select count(*) from public.conversation_logs where school_id = demo)),
    'profiles_restored', n_profiles,
    'invites_deleted', n_invites,
    'real_survey_answers_deleted', n_real,
    'at', now());
end;
$fn$;

comment on function public.reset_demo() is
  'Puts the demo school back to its seed state from demo_baseline (M4). service_role only; called nightly by /api/cron/reset-demo.';

revoke all on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;

-- 4. Assert the end state.
do $$
declare
  got text;
begin
  if (select count(*) from demo_baseline.cycles) <> 1
     or (select count(*) from demo_baseline.pairings) <> 34
     or (select count(*) from demo_baseline.conversation_logs) <> 33
     or (select count(*) from demo_baseline.profiles) <> 2 then
    raise exception '021: snapshot counts are wrong (cycles %, pairings %, logs %, profiles %)',
      (select count(*) from demo_baseline.cycles), (select count(*) from demo_baseline.pairings),
      (select count(*) from demo_baseline.conversation_logs), (select count(*) from demo_baseline.profiles);
  end if;

  -- Nobody but service_role reaches the snapshot or the function.
  select string_agg(r || ':' || what, ', ') into got from (
    select r, 'execute reset_demo' as what from unnest(array['anon', 'authenticated']) r
     where has_function_privilege(r, 'public.reset_demo()', 'execute')
    union all
    select r, 'usage demo_baseline' from unnest(array['anon', 'authenticated']) r
     where has_schema_privilege(r, 'demo_baseline', 'usage')
    union all
    select r, 'select demo_baseline.' || t.table_name
      from unnest(array['anon', 'authenticated']) r
      cross join information_schema.tables t
     where t.table_schema = 'demo_baseline'
       and has_table_privilege(r, format('demo_baseline.%I', t.table_name), 'select')
  ) x;
  if got is not null then raise exception '021: too much access: %', got; end if;

  if not has_function_privilege('service_role', 'public.reset_demo()', 'execute') then
    raise exception '021: service_role cannot execute reset_demo()';
  end if;

  raise notice '021: demo baseline taken (1 cycle, 34 pairings, 33 logs, 2 profiles); reset_demo() is service_role only';
end $$;

commit;

-- PostgREST serves functions from a cached schema; without this the app gets PGRST202 (see CLAUDE.md).
notify pgrst, 'reload schema';
