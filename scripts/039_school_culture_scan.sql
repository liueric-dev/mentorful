-- 039_school_culture_scan.sql
--
-- Teachers see their school's Culture Scan scores (requirement T2, task 33): the four dimension means of the
-- school's latest released survey, with n and the wave. Nothing while a survey is open or below the floor, no
-- standard deviations, no correlations. The report itself stays the lead's (P8): culture_scan_aggregate() is
-- still admin-only, and its answers do not change.
--
-- 1. survey_private.culture_scan_result(p_survey, p_school): the body of 023's culture_scan_aggregate() after
--    its gate, word for word (school -> p_school): the arithmetic, the status (open / below-floor / released),
--    headcount and floor, the strip of dimensions and covariance unless released, the null covariance under 25,
--    and the P1 raise. survey_private has no USAGE for any API role (027), and nobody but its owner may execute
--    the function, so it is reachable only through the two functions below. 027's end-state check, which
--    requires every survey_private function to be closed to anon, authenticated and service_role, still passes
--    when 027 is re-run after this script (the demo snapshot retake: 035, 027, 038).
--
-- 2. public.culture_scan_aggregate(p_survey) is redefined as 023's gate (a school admin, a survey of their own
--    school, 42501 otherwise) followed by the helper. Same answers as 023: 022_verify and 023_verify pass
--    unchanged. create or replace keeps its grants (authenticated only).
--
-- 3. public.school_culture_scan() (no arguments; authenticated only; 42501 when the caller has no profile or no
--    school): of the caller's school's surveys that are not open (survey_is_open(), 023's one definition of
--    closed), in the report's newest-first order (wave, then closes_at, then created_at, all descending with
--    nulls last, then id), the first whose helper status is 'released' (closed and n >= floor):
--
--        { survey_id, wave, n, synthetic_n, dimensions: [ { dimension, mean }, ... ] }   (023's dimension order)
--
--    or jsonb null when none is released. P1: a released survey has n >= floor >= 30; the function also raises
--    rather than return means for fewer than 5.
--
-- *** Adds two functions and redefines one. Changes no table, no policy, no row. Safe to re-run. ***
-- *** Do not re-run 023 after 039: it would put the aggregate's own copy of the arithmetic back (023 is already
--     not to be re-run after 027). ***
-- Test: scripts/039_verify.sql (rolled back; changes nothing).

begin;

-- 0. Preflight: what this builds on.
do $$
begin
  if to_regprocedure('public.culture_scan_aggregate(uuid)') is null
     or to_regprocedure('public.survey_is_open(uuid)') is null
     or to_regprocedure('public.my_school_id()') is null
     or to_regprocedure('public.is_school_admin()') is null then
    raise exception '039: culture_scan_aggregate(), survey_is_open(), my_school_id() or is_school_admin() is missing (apply 023 first)';
  end if;
  if to_regnamespace('survey_private') is null then
    raise exception '039: schema survey_private is missing (apply 027 first)';
  end if;
end $$;

-- 1. The shared arithmetic and release rule, 023's body after its gate.
create or replace function survey_private.culture_scan_result(p_survey uuid, p_school uuid)
  returns jsonb
  language plpgsql
  stable
  set search_path = public, pg_temp
as $$
declare
  v_status  text;
  v_head    int;
  v_floor   int;
  v_n       int;
  result    jsonb;
begin
  select count(*) into v_head from public.profiles p where p.school_id = p_school;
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
       and r.school_id = p_school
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

revoke all on function survey_private.culture_scan_result(uuid, uuid) from public, anon, authenticated, service_role;

comment on function survey_private.culture_scan_result(uuid, uuid) is
  'Culture Scan totals and release status for one survey of one school, ungated: 023''s arithmetic and release '
  'rule, shared by culture_scan_aggregate() (leads) and school_culture_scan() (teachers). Nobody but its owner '
  'may execute it (039).';

-- 2. The lead's aggregate: 023's gate, then the shared helper.
create or replace function public.culture_scan_aggregate(p_survey uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  school    uuid := public.my_school_id();
begin
  if not public.is_school_admin() then
    raise exception 'culture_scan_aggregate: admin only' using errcode = '42501';
  end if;
  if school is null or not exists (
       select 1 from public.surveys s where s.id = p_survey and s.school_id = school) then
    raise exception 'culture_scan_aggregate: not a survey of your school' using errcode = '42501';
  end if;

  return survey_private.culture_scan_result(p_survey, school);
end $$;

comment on function public.culture_scan_aggregate(uuid) is
  'Admin-only Culture Scan totals for one survey of the caller''s school. status open (survey not closed) or '
  'below-floor (n < floor = greatest(30, ceil(0.6 * school headcount))): counts only. status released: also '
  'per-dimension item count, mean and SD, and the covariance of dimension scores (null below 25). Never '
  'more than the count below 5 respondents (P1). Summary numbers only, never rows (P6). Arithmetic in '
  'survey_private.culture_scan_result() since 039.';

-- 3. The teacher's view: the latest released survey's four means.
create or replace function public.school_culture_scan()
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  v_school  uuid := public.my_school_id();
  s         record;
  r         jsonb;
begin
  if v_school is null then
    raise exception 'school_culture_scan: no profile or no school' using errcode = '42501';
  end if;

  for s in
    select sv.id, sv.wave
      from public.surveys sv
     where sv.school_id = v_school
       and not public.survey_is_open(sv.id)
     order by sv.wave desc nulls last, sv.closes_at desc nulls last, sv.created_at desc nulls last, sv.id
  loop
    r := survey_private.culture_scan_result(s.id, v_school);
    if r ->> 'status' = 'released' then
      -- P1: never means for fewer than 5 (a released survey has at least 30).
      if (r ->> 'n')::int < 5 then
        raise exception 'school_culture_scan: would return means for % respondents (P1)', r ->> 'n';
      end if;
      return jsonb_build_object(
        'survey_id',   s.id,
        'wave',        s.wave,
        'n',           (r -> 'n'),
        'synthetic_n', (r -> 'synthetic_n'),
        'dimensions',  (select jsonb_agg(jsonb_build_object('dimension', e -> 'dimension', 'mean', e -> 'mean')
                                         order by o)
                          from jsonb_array_elements(r -> 'dimensions') with ordinality x(e, o)));
    end if;
  end loop;

  return 'null'::jsonb;
end $$;

revoke all on function public.school_culture_scan() from public, anon, authenticated, service_role;
grant execute on function public.school_culture_scan() to authenticated;

comment on function public.school_culture_scan() is
  'Teachers'' view of the Culture Scan (T2): for the caller''s school, the latest released survey (closed and at '
  'or above the floor, as culture_scan_aggregate() defines it) as {survey_id, wave, n, synthetic_n, dimensions: '
  '[{dimension, mean}]}, or null when none is released. No SDs, no covariance. 42501 without a profile and school.';

-- 4. Assert the end state.
do $$
declare
  agg    constant regprocedure := 'public.culture_scan_aggregate(uuid)';
  mine   constant regprocedure := 'public.school_culture_scan()';
  helper constant regprocedure := 'survey_private.culture_scan_result(uuid, uuid)';
  fn     regprocedure;
  r      text;
  got    text;
begin
  foreach fn in array array[agg, mine] loop
    if not (select p.prosecdef and coalesce('search_path=public, pg_temp' = any (p.proconfig), false)
              from pg_proc p where p.oid = fn) then
      raise exception '039: % is not SECURITY DEFINER with a fixed search_path', fn;
    end if;
    if not has_function_privilege('authenticated', fn, 'execute') then
      raise exception '039: authenticated cannot execute %', fn;
    end if;
    if has_function_privilege('anon', fn, 'execute') then
      raise exception '039: anon can execute %', fn;
    end if;
    if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                where p.oid = fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
      raise exception '039: PUBLIC can execute %', fn;
    end if;
  end loop;
  if has_function_privilege('service_role', mine, 'execute') then
    raise exception '039: service_role can execute school_culture_scan()';
  end if;
  if (select provolatile from pg_proc where oid = mine) <> 's' then
    raise exception '039: school_culture_scan() is not stable';
  end if;

  -- The helper: fixed search_path, and nobody but its owner may execute it.
  if not (select coalesce('search_path=public, pg_temp' = any (p.proconfig), false) from pg_proc p where p.oid = helper) then
    raise exception '039: % has no fixed search_path', helper;
  end if;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(r, helper, 'execute') then
      raise exception '039: % can execute %', r, helper;
    end if;
    if has_schema_privilege(r, 'survey_private', 'USAGE') then
      raise exception '039: % has USAGE on survey_private', r;
    end if;
  end loop;
  select string_agg(coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC'), ', ') into got
    from pg_proc p, aclexplode(p.proacl) a
   where p.oid = helper and a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner;
  if got is not null then
    raise exception '039: % is executable by [%], expected its owner only', helper, got;
  end if;

  -- Both public functions go through the helper.
  foreach fn in array array[agg, mine] loop
    if (select prosrc from pg_proc where oid = fn) !~ 'survey_private\.culture_scan_result\(' then
      raise exception '039: % does not call survey_private.culture_scan_result()', fn;
    end if;
  end loop;

  -- The gates are there: with no signed-in user (as here), both refuse.
  begin
    perform public.school_culture_scan();
    raise exception '039: school_culture_scan answered a caller with no profile';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.culture_scan_aggregate(gen_random_uuid());
    raise exception '039: culture_scan_aggregate answered a caller who is not an admin';
  exception when insufficient_privilege then
    null;
  end;

  raise notice '039: school_culture_scan() returns the latest released survey''s means to the school''s members; '
               'culture_scan_aggregate() and it share survey_private.culture_scan_result()';
end $$;

commit;

notify pgrst, 'reload schema';
