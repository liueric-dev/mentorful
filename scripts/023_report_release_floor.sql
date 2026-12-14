-- 023_report_release_floor.sql
--
-- The Culture Scan report's floor, small-group rule and release, enforced in the database (requirements P11,
-- P2, P1, P5). Until now culture_scan_aggregate() (022) returned means and SDs at any n, to a lead calling it
-- over the API, and the only floor was a constant in the app (MIN_RESPONDENTS = 1).
--
-- 1. public.survey_is_open(sid) is redefined as "exists and not closed", where
--
--        closed = status = 'closed' or closes_at <= now()
--
--    Before, only closes_at counted, so a survey marked closed still accepted answers. A draft survey is open
--    (the seed's wave 1 is a draft and has always accepted answers). This is the ONE definition of closed:
--    the aggregate below calls this function, and src/lib/survey-status.ts mirrors it for the app.
--    create or replace keeps the function's grants, so anon keeps EXECUTE (018); asserted below.
--
-- 2. public.culture_scan_aggregate(p_survey) is redefined. Same gate (a school admin, a survey of their own
--    school, 42501 otherwise), same arithmetic as 022, same keys, plus three:
--
--      status     'open'        the survey is not closed: counts only
--                 'below-floor' closed, n < floor: counts only
--                 'released'    closed, n >= floor: counts, dimensions and covariance, as 022 returned them
--      headcount  every profile in the survey's school, teachers and leads, signed in or not
--      floor      greatest(30, ceil(0.6 * headcount))   (P2: 30 respondents or 60% of faculty)
--
--    "Counts" are n, dropped, synthetic_n, headcount and floor. dimensions and covariance are left out of the
--    answer, not set to null, unless the survey is released. When released with n < 25, covariance is null
--    (P2: the network needs 25; unreachable while the floor is at least 30, but stated here).
--    P1: below 5 respondents nothing but the count, whatever the floor. The function checks this itself
--    before returning and raises rather than answer.
--
-- *** Redefines two functions. Changes no table, no policy, no row. Safe to re-run. ***
-- Test: scripts/023_verify.sql (rolled back; changes nothing). Needs the demo's two surveys
-- (`npm run demo:setup` on live, `scripts/local-db.sh demo-surveys <port>` locally) for the released case.

begin;

-- 1. Open means: exists and not closed.
create or replace function public.survey_is_open(sid uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.surveys s
     where s.id = sid
       and s.status is distinct from 'closed'
       and (s.closes_at is null or s.closes_at > now())
  );
$$;

comment on function public.survey_is_open(uuid) is
  'True when the survey exists and is not closed (closed = status ''closed'' or closes_at <= now()). The one '
  'definition of closed: culture_scan_aggregate() and the answer insert rules use it.';

-- 2. The aggregate, released only after close and at or above the floor.
create or replace function public.culture_scan_aggregate(p_survey uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  school    uuid := public.my_school_id();
  v_status  text;
  v_head    int;
  v_floor   int;
  v_n       int;
  result    jsonb;
begin
  if not public.is_school_admin() then
    raise exception 'culture_scan_aggregate: admin only' using errcode = '42501';
  end if;
  if school is null or not exists (
       select 1 from public.surveys s where s.id = p_survey and s.school_id = school) then
    raise exception 'culture_scan_aggregate: not a survey of your school' using errcode = '42501';
  end if;

  select count(*) into v_head from public.profiles p where p.school_id = school;
  v_floor := greatest(30, ceil(0.6 * v_head)::int);

  -- The arithmetic is 022's, unchanged.
  with dims as (
    select d as dimension, row_number() over () as ord
      from unnest(enum_range(null::public.culture_dimension)) d
  ),
  items as (
    select id, dimension from public.survey_items where active
  ),
  per as (            -- one score per (respondent, dimension)
    select r.respondent, i.dimension,
           avg(r.scored_value::float8) as score,
           bool_or(r.synthetic)        as synthetic
      from public.survey_responses r
      join items i on i.id = r.item_id
     where r.survey_id = p_survey
       and r.school_id = school
     group by r.respondent, i.dimension
  ),
  respondents as (
    select respondent,
           count(*) = (select count(*) from dims) as complete,
           bool_or(synthetic)                     as synthetic
      from per
     group by respondent
  ),
  scores as (
    select p.respondent, p.dimension, p.score
      from per p join respondents x using (respondent)
     where x.complete
  ),
  dim_stats as (
    select d.dimension, d.ord,
           (select count(*) from items i where i.dimension = d.dimension) as item_count,
           avg(s.score)          as mean,
           stddev_samp(s.score)  as sd
      from dims d
      left join scores s on s.dimension = d.dimension
     group by d.dimension, d.ord
  ),
  cov as (
    select a.ord as i, b.ord as j,
           (select covar_samp(sa.score, sb.score)
              from scores sa join scores sb using (respondent)
             where sa.dimension = a.dimension and sb.dimension = b.dimension) as c
      from dims a cross join dims b
  )
  select jsonb_build_object(
           'n',           (select count(*) from respondents where complete),
           'dropped',     (select count(*) from respondents where not complete),
           'synthetic_n', (select count(*) from respondents where complete and synthetic),
           'dimensions',  (select jsonb_agg(jsonb_build_object(
                                     'dimension', dimension::text,
                                     'items',     item_count,
                                     'mean',      mean,
                                     'sd',        sd) order by ord)
                             from dim_stats),
           'covariance',  (select jsonb_agg(row_vals order by i)
                             from (select i, jsonb_agg(c order by j) as row_vals from cov group by i) r)
         )
    into result;

  v_n := (result ->> 'n')::int;
  v_status := case
                when public.survey_is_open(p_survey) then 'open'
                when v_n < v_floor                   then 'below-floor'
                else                                      'released'
              end;

  result := result || jsonb_build_object('status', v_status, 'headcount', v_head, 'floor', v_floor);
  if v_status <> 'released' then
    result := result - 'dimensions' - 'covariance';
  elsif v_n < 25 then
    result := jsonb_set(result, '{covariance}', 'null'::jsonb);
  end if;

  -- P1: below 5 respondents, nothing but the count.
  if v_n < 5 and (result ? 'dimensions' or result ? 'covariance') then
    raise exception 'culture_scan_aggregate: would return dimension results for % respondents (P1)', v_n;
  end if;

  return result;
end $$;

revoke execute on function public.culture_scan_aggregate(uuid) from public, anon;
grant   execute on function public.culture_scan_aggregate(uuid) to authenticated;

comment on function public.culture_scan_aggregate(uuid) is
  'Admin-only Culture Scan totals for one survey of the caller''s school. status open (survey not closed) or '
  'below-floor (n < floor = greatest(30, ceil(0.6 * school headcount))): counts only. status released: also '
  'per-dimension item count, mean and SD, and the covariance of dimension scores (null below 25). Never '
  'more than the count below 5 respondents (P1). Summary numbers only, never rows (P6).';

-- 3. Assert the end state.
do $$
declare
  agg  constant regprocedure := 'public.culture_scan_aggregate(uuid)';
  is_open constant regprocedure := 'public.survey_is_open(uuid)';
  fn   regprocedure;
  got  text;
begin
  foreach fn in array array[agg, is_open] loop
    if not (select p.prosecdef and coalesce('search_path=public, pg_temp' = any (p.proconfig), false)
              from pg_proc p where p.oid = fn) then
      raise exception '023: % is not SECURITY DEFINER with a fixed search_path', fn;
    end if;
    if not has_function_privilege('authenticated', fn, 'execute') then
      raise exception '023: authenticated cannot execute %', fn;
    end if;
  end loop;

  if has_function_privilege('anon', agg, 'execute') then
    raise exception '023: anon can execute culture_scan_aggregate';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = agg and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception '023: PUBLIC can execute culture_scan_aggregate';
  end if;
  -- 018's rule: survey_is_open() is the one function anon may call, and it still may.
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE');
  if got is distinct from 'survey_is_open(uuid)' then
    raise exception '023: anon can execute [%], expected [survey_is_open(uuid)]', got;
  end if;

  -- The gate is there: with no signed-in user (as here), the call is refused.
  begin
    perform public.culture_scan_aggregate(gen_random_uuid());
    raise exception '023: culture_scan_aggregate answered a caller who is not an admin';
  exception when insufficient_privilege then
    null;
  end;

  -- survey_is_open() follows the definition of closed. The probe rows are rolled back: the block always ends
  -- by raising, which undoes everything it wrote.
  begin
    insert into public.schools (id, name) values ('00000000-0000-4000-8000-000000023000', '023 probe school');
    insert into public.surveys (id, school_id, name, status, closes_at) values
      ('00000000-0000-4000-8000-000000023001', '00000000-0000-4000-8000-000000023000', '023 probe', 'draft',  null),
      ('00000000-0000-4000-8000-000000023002', '00000000-0000-4000-8000-000000023000', '023 probe', 'active', now() + interval '1 day'),
      ('00000000-0000-4000-8000-000000023003', '00000000-0000-4000-8000-000000023000', '023 probe', 'active', now() - interval '1 day'),
      ('00000000-0000-4000-8000-000000023004', '00000000-0000-4000-8000-000000023000', '023 probe', 'closed', null),
      ('00000000-0000-4000-8000-000000023005', '00000000-0000-4000-8000-000000023000', '023 probe', 'closed', now() + interval '1 day');
    select string_agg(public.survey_is_open(id)::text, ',' order by id) into got
      from (values ('00000000-0000-4000-8000-000000023001'::uuid), ('00000000-0000-4000-8000-000000023002'),
                   ('00000000-0000-4000-8000-000000023003'), ('00000000-0000-4000-8000-000000023004'),
                   ('00000000-0000-4000-8000-000000023005'), ('00000000-0000-4000-8000-000000023009')) v(id);
    raise exception using errcode = 'P0023', message = got;
  exception when sqlstate 'P0023' then
    if sqlerrm is distinct from 'true,true,false,false,false,false' then
      raise exception '023: survey_is_open on draft, active, past closes_at, closed, closed with a future '
                      'closes_at, missing gave [%], expected [true,true,false,false,false,false]', sqlerrm;
    end if;
  end;

  raise notice '023: survey_is_open() follows the one definition of closed; culture_scan_aggregate() releases '
               'results only after close and at or above the floor, and never below 5';
end $$;

commit;

notify pgrst, 'reload schema';
