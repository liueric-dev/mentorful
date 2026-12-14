-- 022_culture_scan_aggregate.sql
--
-- The Culture Scan report reads totals from the database instead of every answer with the service key
-- (requirements P6, O3). Same pattern as conversation_log_count() in 014: a SECURITY DEFINER function that
-- returns an aggregate, never rows. survey_responses keeps no SELECT policy; nobody gains read access to it.
--
-- public.culture_scan_aggregate(p_survey uuid) returns jsonb:
--
--   { "n": complete respondents,
--     "dropped": respondents missing a whole dimension (listwise-dropped),
--     "synthetic_n": complete respondents whose answers are synthetic,
--     "dimensions": [ { "dimension", "items", "mean", "sd" }, ... ]   -- culture_dimension enum order
--     "covariance": 4x4 sample covariance of per-respondent dimension scores, same order }
--
-- The arithmetic is the report's (src/lib/report/stats.ts):
--   * a respondent's dimension score is the mean of scored_value over that dimension's ACTIVE items
--     (answers to inactive items are ignored, as dimensionScores ignores items it was not given);
--   * a respondent with no answer in some dimension is dropped, not imputed;
--   * SD and covariance are SAMPLE statistics (n - 1), as stats.ts's sd() is;
--   * "items" is the number of active items in the dimension, not the number answered.
-- Everything is float8, so the numbers match JavaScript's to rounding (the app's test holds them to 1e-9).
--
-- All answers to the survey count, synthetic or not (P9: only the demo sandbox holds synthetic rows);
-- synthetic_n lets the report say so.
--
-- Who may call it: a school admin (is_school_admin()), for a survey of their own school (my_school_id()).
-- Anyone else gets 42501. A survey that does not exist gets the same error as another school's, so the
-- function cannot be used to probe for surveys. anon cannot execute it at all.
--
-- No participation floor here yet: the app's MIN_RESPONDENTS gates the page (P2 and P1 are later work).
--
-- *** Adds a function. Changes no table, no policy, no row. ***

begin;

create or replace function public.culture_scan_aggregate(p_survey uuid)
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
    raise exception 'culture_scan_aggregate: admin only' using errcode = '42501';
  end if;
  if school is null or not exists (
       select 1 from public.surveys s where s.id = p_survey and s.school_id = school) then
    raise exception 'culture_scan_aggregate: not a survey of your school' using errcode = '42501';
  end if;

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

  return result;
end $$;

revoke execute on function public.culture_scan_aggregate(uuid) from public, anon;
grant   execute on function public.culture_scan_aggregate(uuid) to authenticated;

comment on function public.culture_scan_aggregate(uuid) is
  'Admin-only Culture Scan totals for one survey of the caller''s school: respondent counts, per-dimension '
  'item count, mean and SD, and the covariance of dimension scores. Returns summary numbers only, never '
  'rows; survey_responses stays unreadable (P6).';

-- Assert the end state.
do $$
declare
  fn  constant regprocedure := 'public.culture_scan_aggregate(uuid)';
  ok  boolean;
begin
  select p.prosecdef and coalesce('search_path=public, pg_temp' = any (p.proconfig), false)
    into ok from pg_proc p where p.oid = fn;
  if not ok then
    raise exception '022: culture_scan_aggregate is not SECURITY DEFINER with a fixed search_path';
  end if;

  if has_function_privilege('anon', fn, 'execute') then
    raise exception '022: anon can execute culture_scan_aggregate';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception '022: PUBLIC can execute culture_scan_aggregate';
  end if;
  if not has_function_privilege('authenticated', fn, 'execute') then
    raise exception '022: authenticated cannot execute culture_scan_aggregate';
  end if;

  -- The gate is there: with no signed-in user (as here), the call is refused.
  begin
    perform public.culture_scan_aggregate(gen_random_uuid());
    raise exception '022: culture_scan_aggregate answered a caller who is not an admin';
  exception when insufficient_privilege then
    null;
  end;

  raise notice '022: culture_scan_aggregate() is admin-only, own school only, and returns totals only';
end $$;

commit;

notify pgrst, 'reload schema';
