-- 037_completion_complement.sql
--
-- Completion totals don't give one person away by subtraction (requirement P14, with P1; task 29). Redefines
-- public.completion_totals(p_cycle uuid) from script 029. The gate, the counting rules (C5), SECURITY DEFINER,
-- stable and the grants are 029's; only what is hidden changes.
--
-- 029 hid a count under 5. Two ways remained to work out who didn't take part:
--   * the complement: in a department of 6 where 5 hosted, the lead knows the sixth didn't;
--   * subtraction: the department counts add up to the school's, so one hidden department cell is the school
--     total minus the others.
-- School data reporting handles both the same way, and so does this:
--   * "few":       a count under 5 (zero included) is null, as in 029;
--   * "most":      a count whose complement (teachers - count) is under 5 is null too. Where both hold (a group of
--                  under 10), the reason is "few";
--   * "secondary": for each measure, if exactly one department cell is hidden while the school-wide count is
--                  shown, the shown department cell with the smallest count is hidden too (ties: department name,
--                  collate "C"). Whenever a department cell is shown, so is the school's (the school's complement
--                  is at least the department's), so the condition is checked but rarely bites.
-- School-wide counts follow the same two bands. "teachers" (headcounts) and "visits" (a pairing count) stay shown,
-- as in 029: roster and pairing counts are not private (P1).
--
-- public.completion_totals(p_cycle uuid) returns jsonb:
--
--   { "teachers", "hosted", "visited", "debrief", "complete", "visits",
--     "hidden": { <measure>: "few" | "most" | "secondary", ... },
--     "departments": [ { "department", "teachers", "hosted", "visited", "debrief", "complete", "hidden" }, ... ] }
--
-- Each of hosted, visited, debrief and complete is a number or null; "hidden" names why for each null and has no
-- key for a shown measure ({} when nothing is hidden). Departments are sorted by name (collate "C") with
-- "Unassigned" last. Not covered: inference across measures (for example, "complete" can't exceed "hosted"); with
-- counts this coarse that narrows a range, it doesn't single out a person (P14's note).
--
-- Who may call it: a school admin (is_school_admin()), for a cycle of their own school (my_school_id()). Anyone
-- else gets 42501; a cycle that does not exist gets the same error as another school's. anon cannot execute it.
--
-- *** Redefines a function. Changes no table, no policy, no row. *** Safe to re-run. Do not re-run 029 after it.
-- Test: scripts/037_verify.sql (rolled back; changes nothing); scripts/029_verify.sql still passes.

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
  cells as (          -- one row per (department or school, measure)
    select c.department, c.school_wide, c.teachers, m.measure, m.ord, m.value
      from counts c
     cross join lateral (values ('hosted', 1, c.hosted), ('visited', 2, c.visited),
                                ('debrief', 3, c.debrief), ('complete', 4, c.complete)) m(measure, ord, value)
  ),
  banded as (         -- P1: under 5 (zero included); P14: fewer than 5 left out
    select *,
           case when value < 5 then 'few'
                when teachers - value < 5 then 'most' end as band
      from cells
  ),
  secondary as (      -- P14: never exactly one hidden department cell per measure while the school's is shown
    select distinct on (b.measure) b.measure, b.department
      from banded b
     where not b.school_wide and b.band is null
       and exists (select 1 from banded s where s.school_wide and s.measure = b.measure and s.band is null)
       and (select count(*) from banded h
             where not h.school_wide and h.measure = b.measure and h.band is not null) = 1
     order by b.measure, b.value, b.department collate "C"
  ),
  final as (
    select b.department, b.school_wide, b.teachers, b.measure, b.ord,
           coalesce(b.band, case when s.measure is not null then 'secondary' end) as reason,
           b.value
      from banded b
      left join secondary s on not b.school_wide and s.measure = b.measure and s.department = b.department
  ),
  shown as (          -- back to one row per department (or school), as jsonb
    select department, school_wide, teachers,
           jsonb_object_agg(measure, case when reason is null then value end order by ord) as measures,
           coalesce(jsonb_object_agg(measure, reason order by ord) filter (where reason is not null),
                    '{}'::jsonb) as hidden
      from final
     group by department, school_wide, teachers
  )
  select jsonb_build_object(
           'teachers', coalesce((select teachers from shown where school_wide), 0),
           'hosted',   (select measures -> 'hosted'   from shown where school_wide),
           'visited',  (select measures -> 'visited'  from shown where school_wide),
           'debrief',  (select measures -> 'debrief'  from shown where school_wide),
           'complete', (select measures -> 'complete' from shown where school_wide),
           'hidden',   coalesce((select hidden from shown where school_wide), '{}'::jsonb),
           'visits',   (select count(*)::int from visits),
           'departments', coalesce(
             (select jsonb_agg(jsonb_build_object(
                        'department', department, 'teachers', teachers,
                        'hosted', measures -> 'hosted', 'visited', measures -> 'visited',
                        'debrief', measures -> 'debrief', 'complete', measures -> 'complete',
                        'hidden', hidden)
                      order by department = 'Unassigned', department collate "C")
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
  'pairings with a submitted record. A count under 5 or with fewer than 5 left out is null, and a second '
  'department cell is hidden where only one would be (P1, P14); "hidden" says why. Teachers and visits are '
  'always shown. Totals only.';

-- Assert the end state.
do $$
declare
  fn regprocedure;
  ok boolean;
begin
  if (select count(*) from pg_proc
       where proname = 'completion_totals' and pronamespace = 'public'::regnamespace) <> 1 then
    raise exception '037: expected exactly one public.completion_totals';
  end if;
  fn := 'public.completion_totals(uuid)'::regprocedure;

  select p.prosecdef and p.provolatile = 's' and p.prorettype = 'jsonb'::regtype
         and coalesce('search_path=public, pg_temp' = any (p.proconfig), false)
    into ok from pg_proc p where p.oid = fn;
  if not ok then
    raise exception '037: completion_totals is not a stable SECURITY DEFINER returning jsonb with a fixed search_path';
  end if;
  if has_function_privilege('anon', fn, 'execute') then
    raise exception '037: anon can execute completion_totals';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception '037: PUBLIC can execute completion_totals';
  end if;
  if not has_function_privilege('authenticated', fn, 'execute') then
    raise exception '037: authenticated cannot execute completion_totals';
  end if;
  if position('''secondary''' in (select prosrc from pg_proc where oid = fn)) = 0 then
    raise exception '037: completion_totals is not 037''s (no secondary suppression)';
  end if;

  -- The gate is there: with no signed-in user (as here), the call is refused.
  begin
    perform public.completion_totals(gen_random_uuid());
    raise exception '037: completion_totals answered a caller who is not an admin';
  exception when insufficient_privilege then
    null;
  end;

  raise notice '037: completion_totals() is admin-only, own school only, totals only; small counts and small '
               'complements hidden, with secondary suppression';
end $$;

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
