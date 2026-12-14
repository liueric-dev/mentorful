-- 029_completion_totals.sql
--
-- The school lead sees how the school is doing on the cycle's practice (requirements C5, D1; task 23): each
-- teacher, each cycle, hosts once, visits once and writes one debrief. Worked out from submitted records;
-- nothing new is stored. Same pattern as conversation_log_count() (014): a SECURITY DEFINER function that
-- returns totals, never rows. conversation_logs stays pair-private (011).
--
-- public.completion_totals(p_cycle uuid) returns jsonb:
--
--   { "teachers": the school's profiles with role 'teacher', signed in or not,
--     "hosted":   teachers who host an approved pairing of the cycle that has a submitted record,
--     "visited":  teachers who visit such a pairing,
--     "debrief":  teachers who wrote a submitted record in the cycle (logged_by),
--     "complete": teachers with all three,
--     "visits":   approved pairings of the cycle with a submitted record,
--     "departments": [ { "department", "teachers", "hosted", "visited", "debrief", "complete" }, ... ] }
--
-- Drafts never count (one can be started before the visit). A department is profiles.department, null being
-- "Unassigned"; departments are sorted by name with "Unassigned" last.
--
-- P1: every count except "teachers" (school-wide and per department: roster information) and "visits" (a
-- pairing count, which the faculty map already shows) is null under 5, zero included. Totals only: no
-- per-teacher view (D4 waits on the client). Complement disclosure (P14) is a question for the client.
--
-- Who may call it: a school admin (is_school_admin()), for a cycle of their own school (my_school_id()).
-- Anyone else gets 42501; a cycle that does not exist gets the same error as another school's. anon cannot
-- execute it at all.
--
-- *** Adds a function. Changes no table, no policy, no row. *** Safe to re-run.
-- Test: scripts/029_verify.sql (rolled back; changes nothing).

begin;

create or replace function public.completion_totals(p_cycle uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  school uuid := public.my_school_id();
  result jsonb;
begin
  if not public.is_school_admin() then
    raise exception 'completion_totals: admin only' using errcode = '42501';
  end if;
  if school is null or not exists (
       select 1 from public.cycles c where c.id = p_cycle and c.school_id = school) then
    raise exception 'completion_totals: not a cycle of your school' using errcode = '42501';
  end if;

  with teachers as (
    select p.id, coalesce(p.department, 'Unassigned') as department
      from public.profiles p
     where p.school_id = school and p.role = 'teacher'
  ),
  visits as (         -- approved pairings of the cycle with a submitted record
    select pr.id, pr.host_id, pr.visitor_id
      from public.pairings pr
     where pr.cycle_id = p_cycle and pr.school_id = school and pr.status = 'approved'
       and exists (select 1 from public.conversation_logs l
                    where l.pairing_id = pr.id and l.status = 'submitted')
  ),
  flags as (
    select t.id, t.department,
           exists (select 1 from visits v where v.host_id = t.id)    as hosted,
           exists (select 1 from visits v where v.visitor_id = t.id) as visited,
           exists (select 1 from public.conversation_logs l
                    where l.cycle_id = p_cycle and l.school_id = school
                      and l.status = 'submitted' and l.logged_by = t.id) as debrief
      from teachers t
  ),
  counts as (         -- one row per department, plus the school (grouping set ())
    select department,
           grouping(department) = 1                                     as school_wide,
           count(*)::int                                                as teachers,
           (count(*) filter (where hosted))::int                        as hosted,
           (count(*) filter (where visited))::int                       as visited,
           (count(*) filter (where debrief))::int                       as debrief,
           (count(*) filter (where hosted and visited and debrief))::int as complete
      from flags
     group by grouping sets ((department), ())
  ),
  shown as (          -- P1: under 5, zero included, is null
    select department, school_wide, teachers,
           case when hosted   < 5 then null else hosted   end as hosted,
           case when visited  < 5 then null else visited  end as visited,
           case when debrief  < 5 then null else debrief  end as debrief,
           case when complete < 5 then null else complete end as complete
      from counts
  )
  select jsonb_build_object(
           'teachers', coalesce((select teachers from shown where school_wide), 0),
           'hosted',   (select hosted   from shown where school_wide),
           'visited',  (select visited  from shown where school_wide),
           'debrief',  (select debrief  from shown where school_wide),
           'complete', (select complete from shown where school_wide),
           'visits',   (select count(*)::int from visits),
           'departments', coalesce(
             (select jsonb_agg(jsonb_build_object(
                        'department', department, 'teachers', teachers, 'hosted', hosted,
                        'visited', visited, 'debrief', debrief, 'complete', complete)
                      order by department = 'Unassigned', department)
                from shown where not school_wide),
             '[]'::jsonb))
    into result;

  return result;
end $$;

revoke execute on function public.completion_totals(uuid) from public, anon;
grant   execute on function public.completion_totals(uuid) to authenticated;

comment on function public.completion_totals(uuid) is
  'Admin-only completion totals for one cycle of the caller''s school (C5, D1): teachers who hosted, visited, '
  'wrote a debrief and did all three, school-wide and by department, from submitted records; visits = approved '
  'pairings with a submitted record. Counts under 5 are null (P1), except teachers and visits. Totals only.';

-- Assert the end state.
do $$
declare
  fn constant regprocedure := 'public.completion_totals(uuid)';
  ok boolean;
begin
  select p.prosecdef and p.provolatile = 's'
         and coalesce('search_path=public, pg_temp' = any (p.proconfig), false)
    into ok from pg_proc p where p.oid = fn;
  if not ok then
    raise exception '029: completion_totals is not a stable SECURITY DEFINER with a fixed search_path';
  end if;
  if has_function_privilege('anon', fn, 'execute') then
    raise exception '029: anon can execute completion_totals';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception '029: PUBLIC can execute completion_totals';
  end if;
  if not has_function_privilege('authenticated', fn, 'execute') then
    raise exception '029: authenticated cannot execute completion_totals';
  end if;

  -- The gate is there: with no signed-in user (as here), the call is refused.
  begin
    perform public.completion_totals(gen_random_uuid());
    raise exception '029: completion_totals answered a caller who is not an admin';
  exception when insufficient_privilege then
    null;
  end;

  raise notice '029: completion_totals() is admin-only, own school only, totals only, counts under 5 hidden';
end $$;

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
