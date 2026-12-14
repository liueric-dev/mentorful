-- 035: the nightly demo reset covers Wave 2's writes (requirement M4; docs/tasks README rule 9; task 19).
--
-- Wave 2 lets a demo visitor write things 021's reset_demo() did not undo:
--   * 033 (task 14): as the school lead, add roster rows (add_to_roster) and change roles (set_member_role).
--     A promoted demo teacher would stay an admin, and every added row raises P2's headcount.
--   * 034 (task 18): conversation_logs.strength_tags, a column 021's snapshot and column lists don't know.
-- Pending and rejected pairings (task 16) and wave 2 survey answers (task 15) were already covered: the reset
-- rebuilds pairings and deletes the school's non-synthetic answers.
--
-- Also decided (Dec 2026): the demo's only cycle, Fall 2025, becomes `active`, so a teacher's pairing request
-- lands in the cycle /admin, the map and the dashboard show. scripts/setup-demo-accounts.ts and
-- scripts/local-db.sh set the same status.
--
-- This script:
--   1. checks that the demo school is in its seed state: 021's checks, plus the 53 profiles of the seed and
--      the demo setup, the two seed admins, no strength_tags, and every row equal to the current snapshot
--      (cycle status and strength_tags aside),
--   2. sets the cycle active, re-takes demo_baseline's cycles, pairings and conversation_logs wholesale from
--      the live tables (so their columns, in order, are exactly the live ones, strength_tags included), and
--      adds demo_baseline.roster: id, role, names, department and email of every profile in the school,
--   3. redefines public.reset_demo(): everything 021's does, plus strength_tags, deleting profiles of the
--      school that are not in the roster (after logs, pairings and invites, before the rebuild), and putting
--      every roster row's role, names, department and email back. auth_user_id is never written and no auth
--      user is deleted: the developer's logins sit on roster rows. A row a visitor added that someone then
--      claimed is deleted with the rest; the login stays, with no profile. updated_at is not restored
--      (set_member_role sets it).
--   4. asserts the end state and reloads PostgREST's schema cache.
--
-- Supersedes 021: do NOT re-run 021 after this script. It would drop the roster snapshot and redefine
-- reset_demo() without the roster and strength_tags. Re-running this script re-takes the snapshot, so only
-- re-run it right after a reset. Apply after 033 and 034, on the same day, right after calling reset_demo().
-- Test: scripts/035_verify.sql, then scripts/021_verify.sql (both rolled back; they change nothing).

begin;

-- 1. Preflight.
do $$
declare
  demo  constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead  constant uuid := 'd3300000-0000-4000-8000-000000000001';
  n_cycles int; n_pairings int; n_logs int; n_drafts int; n_pending int; n_invites int; n_real int; n_demo int;
  n_profiles int; n_tagged int; admins text; expected_admins text; diff int;
begin
  if to_regclass('demo_baseline.conversation_logs') is null or to_regclass('demo_baseline.profiles') is null then
    raise exception '035: demo_baseline is missing. Apply 021 first.';
  end if;
  if to_regprocedure('public.add_to_roster(text,text,text,text,text)') is null then
    raise exception '035: add_to_roster() is missing. Apply 033 first.';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'conversation_logs' and column_name = 'strength_tags') then
    raise exception '035: conversation_logs.strength_tags is missing. Apply 034 first.';
  end if;

  select count(*) into n_cycles   from public.cycles            where school_id = demo;
  select count(*) into n_pairings from public.pairings          where school_id = demo;
  select count(*) into n_logs     from public.conversation_logs where school_id = demo;
  select count(*) into n_drafts   from public.conversation_logs where school_id = demo and status <> 'submitted';
  select count(*) into n_pending  from public.pairings          where school_id = demo and status <> 'approved';
  select count(*) into n_invites  from public.invites           where school_id = demo;
  select count(*) into n_real     from public.survey_responses  where school_id = demo and not synthetic;
  select count(*) into n_demo     from public.profiles          where id in (lead, 'd3300000-0000-4000-8000-000000000002');
  select count(*) into n_profiles from public.profiles          where school_id = demo;
  select count(*) into n_tagged   from public.conversation_logs where school_id = demo and strength_tags is not null;

  if (n_cycles, n_pairings, n_logs, n_drafts, n_pending, n_invites, n_real, n_demo, n_profiles, n_tagged)
     is distinct from (1, 34, 33, 0, 0, 0, 0, 2, 53, 0) then
    raise exception '035: the demo school is not in its seed state (cycles %, pairings %, logs %, drafts %, '
                    'non-approved pairings %, invites %, real survey answers %, demo profiles %, profiles %, '
                    'tagged logs %). Expected 1, 34, 33, 0, 0, 0, 0, 2, 53, 0. Call reset_demo() and remove any '
                    'roster rows added since, then re-run.',
      n_cycles, n_pairings, n_logs, n_drafts, n_pending, n_invites, n_real, n_demo, n_profiles, n_tagged;
  end if;

  -- The seed's admins: the sample admin Morgan Reyes and the demo lead. Nobody promoted or demoted.
  select string_agg(id::text, ',' order by id) into admins
    from public.profiles where school_id = demo and role = 'admin';
  select string_agg(id::text, ',' order by id) into expected_admins
    from public.profiles where id = lead or (email = 'admin@demo.mentorful.co' and school_id = demo);
  if admins is distinct from expected_admins then
    raise exception '035: the demo school''s admins are [%], expected Morgan Reyes and Imani Ellis [%]. '
                    'Put the roles back first.', admins, expected_admins;
  end if;

  -- Every row equal to the current snapshot, compared as jsonb so column order doesn't matter. The cycle's
  -- status and the logs' strength_tags are left out: this script sets the first and 034 added the second.
  select count(*) into diff from (
    (select to_jsonb(c) - 'status' from public.cycles c where school_id = demo
     except select to_jsonb(b) - 'status' from demo_baseline.cycles b)
    union all
    (select to_jsonb(b) - 'status' from demo_baseline.cycles b
     except select to_jsonb(c) - 'status' from public.cycles c where school_id = demo)) x;
  if diff > 0 then raise exception '035: cycles differ from the snapshot (% rows). Call reset_demo() first.', diff; end if;

  select count(*) into diff from (
    (select to_jsonb(p) from public.pairings p where school_id = demo
     except select to_jsonb(b) from demo_baseline.pairings b)
    union all
    (select to_jsonb(b) from demo_baseline.pairings b
     except select to_jsonb(p) from public.pairings p where school_id = demo)) x;
  if diff > 0 then raise exception '035: pairings differ from the snapshot (% rows). Call reset_demo() first.', diff; end if;

  select count(*) into diff from (
    (select to_jsonb(l) - 'strength_tags' from public.conversation_logs l where school_id = demo
     except select to_jsonb(b) - 'strength_tags' from demo_baseline.conversation_logs b)
    union all
    (select to_jsonb(b) - 'strength_tags' from demo_baseline.conversation_logs b
     except select to_jsonb(l) - 'strength_tags' from public.conversation_logs l where school_id = demo)) x;
  if diff > 0 then raise exception '035: logs differ from the snapshot (% rows). Call reset_demo() first.', diff; end if;

  select count(*) into diff
    from public.profiles p join demo_baseline.profiles b using (id)
   where (p.first_name, p.last_name, p.department, p.years_teaching, p.teaching_style, p.inspiration,
          p.strength_tags, p.personality_tags, p.onboarding_complete, p.updated_at)
         is distinct from
         (b.first_name, b.last_name, b.department, b.years_teaching, b.teaching_style, b.inspiration,
          b.strength_tags, b.personality_tags, b.onboarding_complete, b.updated_at);
  if diff > 0 then
    raise exception '035: the demo accounts'' profiles differ from the snapshot. Call reset_demo() first.';
  end if;

  -- On a re-run, the roster must match the roster snapshot too.
  if to_regclass('demo_baseline.roster') is not null then
    execute $q$
      select count(*) from (
        (select id, role, first_name, last_name, department, email from public.profiles
          where school_id = 'a0000000-0000-0000-0000-000000000001'
         except select id, role, first_name, last_name, department, email from demo_baseline.roster)
        union all
        (select id, role, first_name, last_name, department, email from demo_baseline.roster
         except select id, role, first_name, last_name, department, email from public.profiles
          where school_id = 'a0000000-0000-0000-0000-000000000001')) x
    $q$ into diff;
    if diff > 0 then
      raise exception '035: the roster differs from demo_baseline.roster (% rows). Call reset_demo() first.', diff;
    end if;
  end if;
end $$;

-- 2. The cycle becomes active, and the snapshot is re-taken.
update public.cycles set status = 'active' where school_id = 'a0000000-0000-0000-0000-000000000001';

drop table demo_baseline.cycles;
drop table demo_baseline.pairings;
drop table demo_baseline.conversation_logs;
drop table if exists demo_baseline.roster;

create table demo_baseline.cycles as
  select * from public.cycles where school_id = 'a0000000-0000-0000-0000-000000000001';
create table demo_baseline.pairings as
  select * from public.pairings where school_id = 'a0000000-0000-0000-0000-000000000001';
create table demo_baseline.conversation_logs as
  select * from public.conversation_logs where school_id = 'a0000000-0000-0000-0000-000000000001';
-- Every profile of the school, and only what a visitor can change about someone else's row (033's functions:
-- a new row, a role) plus the names, department and email such a row carries. demo_baseline.profiles (021)
-- still holds the demo accounts' own editable columns.
create table demo_baseline.roster as
  select id, role, first_name, last_name, department, email
    from public.profiles where school_id = 'a0000000-0000-0000-0000-000000000001';
alter table demo_baseline.roster add primary key (id);

revoke all on schema demo_baseline from public, anon, authenticated;
revoke all on all tables in schema demo_baseline from public, anon, authenticated;
grant usage on schema demo_baseline to service_role;
grant select on all tables in schema demo_baseline to service_role;

-- 3. The reset. SECURITY INVOKER, as 021's: it runs as its caller, service_role, which bypasses RLS.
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

  return jsonb_build_object(
    'before', before,
    'after', jsonb_build_object(
      'cycles',   (select count(*) from public.cycles            where school_id = demo),
      'pairings', (select count(*) from public.pairings          where school_id = demo),
      'logs',     (select count(*) from public.conversation_logs where school_id = demo)),
    'profiles_restored', n_profiles,
    'profiles_deleted', n_deleted,
    'invites_deleted', n_invites,
    'real_survey_answers_deleted', n_real,
    'at', now());
end;
$fn$;

comment on function public.reset_demo() is
  'Puts the demo school back to its seed state from demo_baseline (M4; 021, widened by 035 to the roster and strength_tags). service_role only; called nightly by /api/cron/reset-demo.';

revoke all on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;

-- 4. Assert the end state.
do $$
declare
  got text;  t text;  live text;  snap text;
begin
  if (select count(*) from demo_baseline.cycles) <> 1
     or (select count(*) from demo_baseline.pairings) <> 34
     or (select count(*) from demo_baseline.conversation_logs) <> 33
     or (select count(*) from demo_baseline.profiles) <> 2
     or (select count(*) from demo_baseline.roster) <> 53 then
    raise exception '035: snapshot counts are wrong (cycles %, pairings %, logs %, profiles %, roster %)',
      (select count(*) from demo_baseline.cycles), (select count(*) from demo_baseline.pairings),
      (select count(*) from demo_baseline.conversation_logs), (select count(*) from demo_baseline.profiles),
      (select count(*) from demo_baseline.roster);
  end if;

  if (select status from demo_baseline.cycles) is distinct from 'active'
     or (select status from public.cycles where school_id = 'a0000000-0000-0000-0000-000000000001') is distinct from 'active' then
    raise exception '035: the demo cycle is not active in the snapshot and the live table';
  end if;

  -- The snapshot's columns are the live tables' columns, in the same order (021_verify compares rows with
  -- select *), strength_tags included.
  foreach t in array array['cycles', 'pairings', 'conversation_logs'] loop
    select string_agg(column_name, ',' order by ordinal_position) into live
      from information_schema.columns where table_schema = 'public' and table_name = t;
    select string_agg(column_name, ',' order by ordinal_position) into snap
      from information_schema.columns where table_schema = 'demo_baseline' and table_name = t;
    if live is distinct from snap then
      raise exception '035: demo_baseline.% columns [%] differ from public.% [%]', t, snap, t, live;
    end if;
  end loop;
  if snap not like '%strength_tags%' then
    raise exception '035: demo_baseline.conversation_logs has no strength_tags';
  end if;

  -- Nobody but service_role reaches the snapshot or the function.
  select string_agg(r || ':' || what, ', ') into got from (
    select r, 'execute reset_demo' as what from unnest(array['anon', 'authenticated']) r
     where has_function_privilege(r, 'public.reset_demo()', 'execute')
    union all
    select r, 'usage demo_baseline' from unnest(array['anon', 'authenticated']) r
     where has_schema_privilege(r, 'demo_baseline', 'usage')
    union all
    select r, 'select demo_baseline.' || tb.table_name
      from unnest(array['anon', 'authenticated']) r
      cross join information_schema.tables tb
     where tb.table_schema = 'demo_baseline'
       and has_table_privilege(r, format('demo_baseline.%I', tb.table_name), 'select')
  ) x;
  if got is not null then raise exception '035: too much access: %', got; end if;

  if not has_function_privilege('service_role', 'public.reset_demo()', 'execute')
     or not has_table_privilege('service_role', 'demo_baseline.roster', 'select') then
    raise exception '035: service_role cannot execute reset_demo() or read demo_baseline.roster';
  end if;

  raise notice '035: demo baseline re-taken (1 active cycle, 34 pairings, 33 logs, 53 roster rows); reset_demo() covers the roster and strength_tags';
end $$;

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
