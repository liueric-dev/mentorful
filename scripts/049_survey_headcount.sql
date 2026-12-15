-- 049_survey_headcount.sql
--
-- A released Culture Scan wave stays released (requirement S14; task 47). The floor of a survey is
-- greatest(30, ceil(0.6 × headcount)), headcount = every profile of the survey's school (023). 039's
-- survey_private.culture_scan_result() counted today's profiles, so adding people to the roster pushed an old
-- wave's floor up and could hide a result that had been released (the demo's wave 2 was released at 46 answers
-- with 53 profiles; at 77 profiles its floor would be 47). Now a closed survey keeps the headcount it closed with.
--
--   * public.surveys.headcount integer, null allowed, CHECK (headcount is null or headcount >= 0) (the CHECK is
--     found by its definition, not its name).
--   * public.launch_survey(p_closes_at) (038's body): the new survey's headcount is the school's headcount then.
--   * public.close_survey(p_survey) (038's body): sets it again at closing, with status and closes_at. (A survey
--     that closes by its closes_at passing keeps the launch's headcount.)
--   * survey_private.culture_scan_result(p_survey, p_school) (039's body): for a survey that is not open and has a
--     headcount, that headcount; otherwise today's count, as before. The headcount and floor it returns are the
--     ones it used. culture_scan_aggregate() and school_culture_scan() get the fix through it, with their answers
--     otherwise unchanged. Everything else in the three bodies is word for word.
--   * Backfill, only where headcount is null: the demo school's waves 1 and 2 get 53, the roster when they were
--     released (CLAUDE.md, task 34; 046 added six teachers later); every other closed survey (survey_is_open()
--     false) gets its school's headcount today; open surveys stay null (launch and close set them from now on).
--
-- Preflight: the three functions' bodies are 038's and 039's (md5 pinned below, as on live; or this script's own,
-- on a re-run). Rule 9: a visitor can't change a demo survey's headcount (closing is refused in the demo school; a
-- launched wave is deleted by the reset), so reset_demo() and demo_baseline.surveys are unchanged.
--
-- *** Adds a column; redefines three functions. Changes no policy or grant. *** Safe to re-run. Do not re-run 038
-- or 039 after it (038 can't be re-run since 043 anyway). After it, re-running 046 fails its end-state check
-- (it expects waves 1 and 2 at headcount 59) and changes nothing. Ends with a schema cache reload.
-- Test: scripts/049_verify.sql (rolled back; changes nothing). 023_verify and 046_verify read the stored headcount.

begin;

-- md5 of each function's body: as 038 and 039 left it, and as this script leaves it.
create function pg_temp._049_known() returns table (fn text, before_md5 text, after_md5 text)
  language sql immutable as $f$
  values ('public.launch_survey(timestamp with time zone)', '2e5c527eda97e51844ce4d55db3d2f30', '4c47d6930ab1ff617fd88f7e8ed347fd'),
         ('public.close_survey(uuid)',                      '3bac2b6ecdfac02afcc1d72c5b5912f3', '4e52ca575c2c2c6cdad812e700d511fb'),
         ('survey_private.culture_scan_result(uuid,uuid)',  '8467992b9f2f1d9ea427096087d30f4d', '5364ef55445e0a0f41537b546caba0dc');
$f$;

-- 0. Preflight: echo and check the bodies being replaced.
do $$
declare
  k record;
  d text;
begin
  for k in select * from pg_temp._049_known() loop
    if to_regprocedure(k.fn) is null then
      raise exception '049: % is missing (apply 038 and 039 first)', k.fn;
    end if;
    select md5(prosrc) into d from pg_proc where oid = to_regprocedure(k.fn);
    raise notice '049: before: % body md5 %', k.fn, d;
    if d is distinct from k.before_md5 and d is distinct from k.after_md5 then
      raise exception '049: % is neither 038''s/039''s (%) nor this script''s (%): compare it with those scripts',
                      k.fn, k.before_md5, k.after_md5;
    end if;
  end loop;
  if to_regprocedure('public.survey_is_open(uuid)') is null then
    raise exception '049: survey_is_open() is missing (apply 023 first)';
  end if;
end $$;

-- 1. The column and its CHECK.
alter table public.surveys add column if not exists headcount integer;

do $$
declare
  n int;
begin
  select count(*) into n from pg_constraint
   where conrelid = 'public.surveys'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) = 'CHECK (((headcount IS NULL) OR (headcount >= 0)))';
  if n = 0 then
    if exists (select 1 from pg_constraint where conrelid = 'public.surveys'::regclass
                and conname = 'surveys_headcount_check') then
      raise exception '049: surveys_headcount_check exists with another definition: %',
        (select pg_get_constraintdef(oid) from pg_constraint
          where conrelid = 'public.surveys'::regclass and conname = 'surveys_headcount_check');
    end if;
    alter table public.surveys add constraint surveys_headcount_check check (headcount is null or headcount >= 0);
  end if;
end $$;

comment on column public.surveys.headcount is
  'The school''s headcount (every profile) when the survey was launched, and again when it was closed (049, S14). '
  'A closed survey''s floor uses it, so a growing roster can''t hide a released result. Null: not recorded.';

-- 2. Launch: 038's, plus the headcount.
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

  -- 049 (S14): the school's headcount now, every profile, as 023 counts it.
  insert into public.surveys (school_id, name, wave, status, closes_at, anonymity, headcount)
  values (school, 'School Culture Scan', next_wave, 'active', p_closes_at, 'anonymous',
          (select count(*)::int from public.profiles p where p.school_id = school))
  returning id into new_id;

  return new_id;
end;
$$;

-- 3. Close: 038's, plus the headcount.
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

  -- 049 (S14): the headcount it closed with.
  update public.surveys
     set status = 'closed', closes_at = now(),
         headcount = (select count(*)::int from public.profiles p where p.school_id = survey_school)
   where id = p_survey;
end;
$$;

-- 038's grants, unchanged (create or replace keeps them; restated so a re-run converges).
revoke all on function public.launch_survey(timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.close_survey(uuid)         from public, anon, authenticated, service_role;
grant execute on function public.launch_survey(timestamptz) to authenticated;
grant execute on function public.close_survey(uuid)         to authenticated;

-- 4. The shared arithmetic: 039's, with the stored headcount for a survey that is not open.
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
  -- 049 (S14): a survey that is not open keeps the headcount it closed with; otherwise today's.
  select s.headcount into v_head from public.surveys s where s.id = p_survey;
  if v_head is null or public.survey_is_open(p_survey) then
    select count(*) into v_head from public.profiles p where p.school_id = p_school;
  end if;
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
  'rule, shared by culture_scan_aggregate() (leads) and school_culture_scan() (teachers). A survey that is not '
  'open uses its stored headcount when it has one (049, S14). Nobody but its owner may execute it (039).';

-- 5. Backfill, only where none is stored.
update public.surveys set headcount = 53
 where id in ('ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f', 'd3300000-0000-4000-8000-000000000302')
   and school_id = 'a0000000-0000-0000-0000-000000000001' and headcount is null;

update public.surveys s
   set headcount = (select count(*)::int from public.profiles p where p.school_id = s.school_id)
 where s.headcount is null and not public.survey_is_open(s.id);

-- 6. Assert the end state.
do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  k    record;
  d    text;
  got  text;
  r    text;
begin
  -- The column and its CHECK, by behaviour as well as definition.
  if (select format_type(atttypid, atttypmod) || ' ' || attnotnull from pg_attribute
       where attrelid = 'public.surveys'::regclass and attname = 'headcount' and not attisdropped)
     is distinct from 'integer false' then
    raise exception '049: surveys.headcount is not a nullable integer';
  end if;
  begin
    update public.surveys set headcount = -1 where id = (select id from public.surveys limit 1);
    raise exception '049: a negative headcount was accepted';
  exception when check_violation then
    null;
  end;

  -- The bodies are this script's.
  for k in select * from pg_temp._049_known() loop
    select md5(prosrc) into d from pg_proc where oid = to_regprocedure(k.fn);
    if d is distinct from k.after_md5 then
      raise exception '049: % body md5 is %, expected this script''s %', k.fn, d, k.after_md5;
    end if;
  end loop;

  -- Privileges: launch and close for authenticated only; the helper for its owner only.
  foreach r in array array['public.launch_survey(timestamptz)', 'public.close_survey(uuid)'] loop
    select string_agg(x.role, ',' order by x.role collate "C") into got
      from unnest(array['anon', 'authenticated', 'service_role']) x(role)
     where has_function_privilege(x.role, r, 'EXECUTE');
    if got is distinct from 'authenticated'
       or not (select prosecdef and provolatile = 'v' and proconfig = array['search_path=public, pg_temp']
                 from pg_proc where oid = r::regprocedure) then
      raise exception '049: % is executable by [%] or is not a volatile security definer with its search_path', r, got;
    end if;
  end loop;
  select string_agg(coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC'), ', ') into got
    from pg_proc p, aclexplode(p.proacl) a
   where p.oid = 'survey_private.culture_scan_result(uuid, uuid)'::regprocedure
     and a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner;
  if got is not null then
    raise exception '049: culture_scan_result is executable by [%], expected its owner only', got;
  end if;

  -- The backfill: no closed survey without a headcount; the demo's waves 1 and 2 at 53 and still released.
  if exists (select 1 from public.surveys s where s.headcount is null and not public.survey_is_open(s.id)) then
    raise exception '049: a closed survey has no headcount';
  end if;
  if exists (select 1 from public.surveys where id = 'ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f' and school_id = demo) then
    select string_agg(format('wave %s %s n %s headcount %s floor %s', s.wave, x ->> 'status', x ->> 'n',
                             x ->> 'headcount', x ->> 'floor'), '; ' order by s.wave)
      into got
      from public.surveys s, survey_private.culture_scan_result(s.id, demo) x
     where s.school_id = demo and s.wave in (1, 2);
    if got is distinct from 'wave 1 released n 50 headcount 53 floor 32; wave 2 released n 46 headcount 53 floor 32' then
      raise exception '049: the demo''s waves read [%], expected both released at headcount 53, floor 32', got;
    end if;
  end if;

  raise notice '049: surveys.headcount set at launch and close; closed surveys keep theirs (S14); % closed '
               'surveys have one', (select count(*) from public.surveys where headcount is not null);
end $$;

drop function pg_temp._049_known();

commit;

-- PostgREST serves functions and tables from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
