-- 048_lead_tile_totals.sql
--
-- The leadership page's tiles (task 47; requirements D10, C5, P18, P14, P1). Functions only: one added, two
-- redefined. The gates, SECURITY DEFINER, stable and the grants of the two redefined functions are unchanged.
--
-- 1. public.visit_pace(p_cycle uuid) -> jsonb (new; D10), tile 2's line, "are we on pace?":
--
--      { "pairs":  the cycle's approved pairings,
--        "visits": those with a submitted record (as completion_totals().visits),
--        "steps":  [ { "week": Monday as a date, "visits": n }, ... ] }
--
--    A visit is dated by its pairing's earliest submitted record (submitted_at, UTC; created_at if unset): the visit's own date is the
--    pair's (H1), so it is not used. Visits are counted per week (Monday, UTC), cumulatively, and the running count
--    is floored to a multiple of 5; "steps" lists the weeks where that floored count changes, each with the floored
--    count. A step of 5 can't be tied to one pair. "visits" is exact, as /admin's visits figure has always been.
--    SECURITY DEFINER, stable, search_path '' (every name qualified), authenticated only; 42501 unless
--    is_school_admin() and the cycle is in my_school_id() (a missing cycle gets the same error).
--
-- 2. public.completion_totals(p_cycle) (037's body, otherwise word for word): adds "taking_part", the school's
--    teachers who hosted or visited (037's flags: host or visitor of an approved pairing of the cycle with a
--    submitted record), school-wide only. Hidden by 037's bands: "few" under 5 (zero included), "most" when fewer
--    than 5 of the school's teachers are left out ("few" where both hold), with its reason in the school-level
--    "hidden" under the key "taking_part". Teachers only, so the count and its complement use the same headcount.
--    Nothing else changes: asserted below against 037's answer for every demo cycle, when the demo school is here.
--
-- 3. public.professional_learning_totals(p_cycle) (043's body, otherwise word for word; P18): "teachers" is also
--    null when fewer than 5 of the school's teachers (role = 'teacher') are left out ("most"), and a new "hidden"
--    object names each null's reason: with_times "few"; hours "few" (043's rule: with_times or teachers under 5);
--    teachers "few" or "most" ("few" where both hold). {} when nothing is hidden. "hours" keeps 043's rule.
--
-- Before replacing, it prints each redefined function's body digest (md5 and length), as 044 does, so the apply log
-- shows what it replaced: 037's completion_totals() and 043's professional_learning_totals() (the coordinator
-- compares live's prosrc with those scripts first).
--
-- *** Adds one function and redefines two. Changes no table, no policy, no row. *** Safe to re-run. Do not re-run
-- 037 or 043 after it (043 can't be re-run since 046 anyway). Ends with a schema cache reload.
-- Test: scripts/048_verify.sql (rolled back; changes nothing). 037_verify.sql allows the new "taking_part" key.

begin;

-- 0. Echo what is being replaced.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure::text as fn, md5(p.prosrc) as digest, length(p.prosrc) as len
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('completion_totals', 'professional_learning_totals', 'visit_pace')
     order by 1
  loop
    raise notice '048: before: % body md5 % (% characters)', f.fn, f.digest, f.len;
  end loop;
  if to_regprocedure('public.completion_totals(uuid)') is null
     or to_regprocedure('public.professional_learning_totals(uuid)') is null
     or to_regprocedure('public.is_school_admin()') is null or to_regprocedure('public.my_school_id()') is null then
    raise exception '048: completion_totals(), professional_learning_totals(), is_school_admin() or my_school_id() '
                    'is missing (apply 037 and 043 first)';
  end if;
end $$;

-- What the two redefined functions answer now, for every demo cycle, as the demo lead (when the demo is here).
create temporary table _048_before (cycle_id uuid, fn text, result jsonb, primary key (cycle_id, fn)) on commit drop;

create function pg_temp._048_answers() returns table (cycle_id uuid, fn text, result jsonb)
  language plpgsql as $f$
declare
  lead_sub uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  c uuid;
  a jsonb;
  b jsonb;
begin
  if lead_sub is null then
    return;
  end if;
  for c in select id from public.cycles where school_id = 'a0000000-0000-0000-0000-000000000001'
            order by id::text collate "C" loop
    perform set_config('request.jwt.claims', json_build_object('sub', lead_sub, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    a := public.completion_totals(c);
    b := public.professional_learning_totals(c);
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    cycle_id := c; fn := 'completion_totals'; result := a; return next;
    cycle_id := c; fn := 'professional_learning_totals'; result := b; return next;
  end loop;
end $f$;

insert into _048_before select * from pg_temp._048_answers();

-- 1. The pace line.
create or replace function public.visit_pace(p_cycle uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  school uuid := public.my_school_id();
  result jsonb;
begin
  if not public.is_school_admin() then
    raise exception 'visit_pace: admin only' using errcode = '42501';
  end if;
  if school is null or not exists (
       select 1 from public.cycles c where c.id = p_cycle and c.school_id = school) then
    raise exception 'visit_pace: not a cycle of your school' using errcode = '42501';
  end if;

  with pairs as (     -- the cycle's approved pairings
    select pr.id
      from public.pairings pr
     where pr.cycle_id = p_cycle and pr.school_id = school and pr.status = 'approved'
  ),
  visits as (         -- those with a submitted record, dated by the earliest one (UTC)
    select p.id, min(coalesce(l.submitted_at, l.created_at)) as first_at
      from pairs p
      join public.conversation_logs l on l.pairing_id = p.id and l.status = 'submitted'
     group by p.id
  ),
  weekly as (
    select (pg_catalog.date_trunc('week', v.first_at at time zone 'UTC'))::date as week,
           count(*)::int as n
      from visits v
     group by 1
  ),
  running as (
    select week, (sum(n) over (order by week) / 5 * 5)::int as floored
      from weekly
  ),
  changed as (
    select week, floored, coalesce(lag(floored) over (order by week), 0) as before
      from running
  )
  select jsonb_build_object(
           'pairs',  (select count(*)::int from pairs),
           'visits', (select count(*)::int from visits),
           'steps',  coalesce((select jsonb_agg(jsonb_build_object('week', week, 'visits', floored) order by week)
                                 from changed where floored <> before), '[]'::jsonb))
    into result;

  return result;
end $$;

revoke all on function public.visit_pace(uuid) from public, anon, authenticated, service_role;
grant execute on function public.visit_pace(uuid) to authenticated;

comment on function public.visit_pace(uuid) is
  'Admin-only pace of one cycle of the caller''s school (D10; 048): approved pairs, visits (pairs with a submitted '
  'record, exact) and the weeks (Monday, UTC, by each visit''s earliest submission) where the cumulative visits, '
  'floored to a multiple of 5, change. Totals only.';

-- 2. Completion totals: 037's, plus taking_part.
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
  ),
  taking as (         -- 048: teachers who hosted or visited, school-wide, with 037's two bands
    select count(*)::int as teachers,
           (count(*) filter (where hosted or visited))::int as value
      from flags
  ),
  taking_band as (
    select value,
           case when value < 5 then 'few'
                when teachers - value < 5 then 'most' end as band
      from taking
  )
  select jsonb_build_object(
           'teachers', coalesce((select teachers from shown where school_wide), 0),
           'hosted',   (select measures -> 'hosted'   from shown where school_wide),
           'visited',  (select measures -> 'visited'  from shown where school_wide),
           'debrief',  (select measures -> 'debrief'  from shown where school_wide),
           'complete', (select measures -> 'complete' from shown where school_wide),
           'taking_part', (select case when band is null then to_jsonb(value) else 'null'::jsonb end
                             from taking_band),
           'hidden',   coalesce((select hidden from shown where school_wide), '{}'::jsonb)
                       || coalesce((select jsonb_build_object('taking_part', band) from taking_band
                                     where band is not null), '{}'::jsonb),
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
  'pairings with a submitted record; taking_part (048) = teachers who hosted or visited, school-wide. A count under '
  '5 or with fewer than 5 left out is null, and a second department cell is hidden where only one would be (P1, '
  'P14); "hidden" says why. Teachers and visits are always shown. Totals only.';

-- 3. Professional learning totals: 043's, plus the complement rule (P18) and "hidden".
create or replace function public.professional_learning_totals(p_cycle uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  school     uuid := public.my_school_id();
  n_records  int;
  n_with     int;
  n_teachers int;
  n_school   int;
  total      numeric;
  t_band     text;
  hidden     jsonb := '{}'::jsonb;
begin
  if not public.is_school_admin() then
    raise exception 'professional_learning_totals: admin only' using errcode = '42501';
  end if;
  if school is null or not exists (
       select 1 from public.cycles c where c.id = p_cycle and c.school_id = school) then
    raise exception 'professional_learning_totals: not a cycle of your school' using errcode = '42501';
  end if;

  select count(*) into n_records
    from public.conversation_logs l
   where l.cycle_id = p_cycle and l.school_id = school and l.status = 'submitted';

  -- H5: the visitor gets the visit and the debrief, the host the debrief only. No rounding but the total's.
  with timed as (
    select l.host_id, l.visitor_id,
           coalesce(extract(epoch from t.visit_end - t.visit_start) / 60, 0)     as visit_min,
           coalesce(extract(epoch from t.debrief_end - t.debrief_start) / 60, 0) as debrief_min
      from public.conversation_logs l
      join public.activity_times t on t.log_id = l.id
     where l.cycle_id = p_cycle and l.school_id = school and l.status = 'submitted'
       and (t.visit_date is not null or t.debrief_date is not null)
  ),
  credit as (
    select visitor_id as who, visit_min + debrief_min as m from timed
    union all
    select host_id, debrief_min from timed
  ),
  people as (
    select who, sum(m) as m from credit where who is not null group by who having sum(m) > 0
  )
  select (select count(*) from timed), (select count(*) from people), (select coalesce(sum(m), 0) from people)
    into n_with, n_teachers, total;

  -- P18: the complement of "teachers" is the school's teachers not credited.
  select count(*) into n_school from public.profiles p where p.school_id = school and p.role = 'teacher';

  -- P1: under 5 is hidden, zero included. P14/P18: fewer than 5 left out is hidden too.
  t_band := case when n_with < 5 or n_teachers < 5 then 'few'
                 when n_school - n_teachers < 5 then 'most' end;
  if n_with < 5 then hidden := hidden || '{"with_times": "few"}'; end if;
  if n_with < 5 or n_teachers < 5 then hidden := hidden || '{"hours": "few"}'; end if;
  if t_band is not null then hidden := hidden || jsonb_build_object('teachers', t_band); end if;

  return jsonb_build_object(
    'records',    n_records,
    'with_times', case when n_with < 5 then null else n_with end,
    'hours',      case when n_with < 5 or n_teachers < 5 then null else round(total / 60.0, 1) end,
    'teachers',   case when t_band is null then n_teachers end,
    'hidden',     hidden);
end;
$$;

revoke all on function public.professional_learning_totals(uuid) from public, anon, authenticated, service_role;
grant execute on function public.professional_learning_totals(uuid) to authenticated;

comment on function public.professional_learning_totals(uuid) is
  'Admin-only professional learning totals for one cycle of the caller''s school (H3; 043, 048): submitted records, '
  'those with times, teacher-hours (visitor: visit and debrief; host: debrief) and teachers credited. '
  'with_times under 5 is null; hours and teachers are null when with_times or teachers is under 5 (P1); teachers '
  'is also null when fewer than 5 of the school''s teachers are left out (P18). "hidden" names each null''s reason.';

-- 4. Assert the end state.
do $$
declare
  f    regprocedure;
  ok   boolean;
  got  text;
  diff int;
begin
  -- One of each, the expected result type, stable SECURITY DEFINER with a fixed search_path.
  select string_agg(p.oid::regprocedure::text || ' ' || p.prorettype::regtype::text, ', '
                    order by p.oid::regprocedure::text collate "C")
    into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('completion_totals', 'professional_learning_totals', 'visit_pace');
  if got is distinct from 'completion_totals(uuid) jsonb, professional_learning_totals(uuid) jsonb, visit_pace(uuid) jsonb' then
    raise exception '048: unexpected functions, overloads or result types [%]', got;
  end if;

  foreach f in array array['public.completion_totals(uuid)', 'public.professional_learning_totals(uuid)',
                            'public.visit_pace(uuid)']::regprocedure[] loop
    select p.prosecdef and p.provolatile = 's'
           and coalesce((case when f = 'public.visit_pace(uuid)'::regprocedure
                              then 'search_path=""' else 'search_path=public, pg_temp' end) = any (p.proconfig), false)
      into ok from pg_proc p where p.oid = f;
    if not ok then
      raise exception '048: % is not a stable SECURITY DEFINER with its fixed search_path', f;
    end if;
    select string_agg(coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC'), ', '
                      order by coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC') collate "C")
      into got
      from pg_proc p, aclexplode(p.proacl) a
     where p.oid = f and a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner;
    -- 037 left completion_totals()'s service_role grant as it found it; the other two are authenticated only.
    if got is distinct from 'authenticated'
       and not (f = 'public.completion_totals(uuid)'::regprocedure and got = 'authenticated, service_role') then
      raise exception '048: % is executable by [%], expected [authenticated]', f, got;
    end if;
    if has_function_privilege('anon', f, 'execute') then
      raise exception '048: anon can execute %', f;
    end if;
    -- The gate: with no signed-in user (as here), the call is refused.
    begin
      execute format('select %s(gen_random_uuid())', regexp_replace(f::text, '\(uuid\)$', ''));
      raise exception '048: % answered a caller who is not an admin', f;
    exception when insufficient_privilege then
      null;
    end;
  end loop;

  if (select prosrc from pg_proc where oid = 'public.completion_totals(uuid)'::regprocedure) !~ 'taking_part'
     or (select prosrc from pg_proc where oid = 'public.completion_totals(uuid)'::regprocedure) !~ '''secondary''' then
    raise exception '048: completion_totals() is not 048''s';
  end if;
  if (select prosrc from pg_proc where oid = 'public.professional_learning_totals(uuid)'::regprocedure)
       !~ 'n_school - n_teachers < 5' then
    raise exception '048: professional_learning_totals() has no complement rule';
  end if;

  -- Nothing else changes: for every demo cycle, the new answers without the new keys equal the old ones.
  create temporary table _048_after on commit drop as select * from pg_temp._048_answers();
  -- Both sides without the new keys, so a re-run (048's answers before) compares the same way as a first run.
  select count(*) into diff
    from _048_before b
    full join _048_after a using (cycle_id, fn)
   where (case when fn = 'completion_totals'
               then jsonb_set(a.result - 'taking_part', '{hidden}', (a.result -> 'hidden') - 'taking_part')
               else (a.result - 'hidden') || jsonb_build_object('teachers',
                      case when a.result -> 'hidden' ->> 'teachers' = 'most'
                           then b.result -> 'teachers' else a.result -> 'teachers' end) end)
         is distinct from
         (case when fn = 'completion_totals'
               then jsonb_set(b.result - 'taking_part', '{hidden}', (b.result -> 'hidden') - 'taking_part')
               else b.result - 'hidden' end);
  if diff > 0 then
    raise exception '048: % demo cycle answers changed beyond the new keys', diff;
  end if;
  raise notice '048: % demo cycle answers compared, unchanged beyond taking_part and hidden',
               (select count(*) from _048_before);
end $$;

drop function pg_temp._048_answers();

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
