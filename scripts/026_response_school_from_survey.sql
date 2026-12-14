-- 026: an answer's school comes from its survey, never from the client (requirement S6).
--
-- The hole: survey_responses.school_id was whatever the browser sent. The survey page sent
-- NEXT_PUBLIC_CULTURE_SCAN_SCHOOL_ID, and anyone posting to the API could file an answer under any school, for
-- example to keep it out of the nightly reset, which deletes the demo school's non-synthetic answers by school_id.
-- Now the survey is chosen by the link (/survey/<id>) and the database derives the school from it.
--
-- The fix: a BEFORE INSERT trigger on survey_responses (survey_responses_school, function
-- response_school_from_survey()) that sets school_id = surveys.school_id for the row's survey_id, overwriting
-- whatever the client sent; a client may leave the column out. The same pattern as 025's scoring trigger:
--   * A survey with no school is refused (23514): there is no school to file the answer under.
--   * A survey_id with no survey leaves the row as sent, so the insert rules (survey_is_open() is false for API
--     roles) or the survey foreign key (everyone) refuse it exactly as before.
--   * SECURITY DEFINER with a fixed search_path, since anon cannot read surveys; nobody may call it directly (a
--     trigger fires without the inserting role holding EXECUTE).
--
-- Order: Postgres fires BEFORE ROW triggers of one event in name order, so survey_responses_school runs before 025's
-- survey_responses_score. Neither reads the column the other sets, so the order changes nothing; it is asserted so a
-- later rename can't change it unnoticed. Both run before the insert rules and NOT NULL.
--
-- INSERT only, as the spec says: no API role can update survey_responses (no update policy), and the service key
-- writes only synthetic rows with the right school.
--
-- Before creating the trigger, every stored answer is checked against the rule (school_id = its survey's school).
-- If any differ, the script stops and lists them; it never rewrites stored answers.
--
-- Enumerate, replace, assert. Safe to re-run. Test: scripts/026_verify.sql (rolled back; changes nothing).

begin;

-- What else this script must not change, recorded before it runs.
create temporary table _026_before on commit drop as
select
  (select string_agg(p.oid::regprocedure::text, ', ' order by 1)
     from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE'))
    as anon_functions,
  (select string_agg(policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                     coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by policyname)
     from pg_policies where schemaname = 'public' and tablename = 'survey_responses')
    as policies;

-- 1. Every stored answer must already carry its survey's school.
do $$
declare
  n int;
  listing text;
begin
  select count(*) into n
    from public.survey_responses r
    join public.surveys s on s.id = r.survey_id
   where r.school_id is distinct from s.school_id;

  if n > 0 then
    select string_agg(format('survey %s: %s answer(s) filed under school %s, survey''s school %s',
                             survey_id, cnt, school_id, survey_school), E'\n')
      into listing
      from (select r.survey_id, r.school_id, s.school_id as survey_school, count(*) as cnt
              from public.survey_responses r
              join public.surveys s on s.id = r.survey_id
             where r.school_id is distinct from s.school_id
             group by 1, 2, 3
             order by 1, 2
             limit 10) x;
    raise exception E'026: % stored answer(s) are not filed under their survey''s school; nothing changed:\n%',
      n, listing;
  end if;

  raise notice '026: all % stored answers carry their survey''s school', (select count(*) from public.survey_responses);
end $$;

-- 2. The function and the trigger.
create or replace function public.response_school_from_survey()
  returns trigger
  language plpgsql
  security definer
  set search_path = public, pg_temp
as $$
declare
  sch uuid;
begin
  select s.school_id into sch
    from public.surveys s
   where s.id = new.survey_id;

  if not found then
    return new;
  end if;
  if sch is null then
    raise exception 'survey % has no school, so it cannot take answers', new.survey_id
      using errcode = '23514';
  end if;

  new.school_id := sch;
  return new;
end;
$$;

revoke all on function public.response_school_from_survey() from public, anon, authenticated, service_role;

do $$
declare t record;
begin
  for t in
    select tgname from pg_trigger
     where tgrelid = 'public.survey_responses'::regclass and not tgisinternal
       and tgfoid = 'public.response_school_from_survey()'::regprocedure
  loop
    raise notice '026: replacing trigger "%"', t.tgname;
    execute format('drop trigger %I on public.survey_responses', t.tgname);
  end loop;
end $$;

create trigger survey_responses_school
  before insert on public.survey_responses
  for each row execute function public.response_school_from_survey();

-- 3. Assert the end state, or roll back.
do $$
declare
  got text;
  f record;
  b record;
  survey uuid;
  school uuid;
  school_x uuid := gen_random_uuid();
  no_school uuid := gen_random_uuid();
  item uuid;
  v1 uuid;
  v2 uuid;
begin
  -- The trigger: exactly one of ours, enabled, BEFORE, row level, on INSERT only.
  select string_agg(format('%s enabled=%s before=%s row=%s insert=%s update=%s',
                           tgname, tgenabled, (tgtype & 2) <> 0, (tgtype & 1) <> 0,
                           (tgtype & 4) <> 0, (tgtype & 16) <> 0), ', ')
    into got
    from pg_trigger
   where tgrelid = 'public.survey_responses'::regclass and not tgisinternal
     and tgfoid = 'public.response_school_from_survey()'::regprocedure;
  if got is distinct from 'survey_responses_school enabled=O before=t row=t insert=t update=f' then
    raise exception '026: school trigger is [%]', got;
  end if;

  -- The order of the BEFORE INSERT row triggers: the school first, then 025's scoring.
  select string_agg(tgname, ', ' order by tgname) into got
    from pg_trigger
   where tgrelid = 'public.survey_responses'::regclass and not tgisinternal
     and (tgtype & 2) <> 0 and (tgtype & 1) <> 0 and (tgtype & 4) <> 0;
  if got is distinct from 'survey_responses_school, survey_responses_score' then
    raise exception '026: BEFORE INSERT row triggers on survey_responses fire as [%]', got;
  end if;

  select p.prosecdef, p.proconfig into f from pg_proc p
   where p.oid = 'public.response_school_from_survey()'::regprocedure;
  if not f.prosecdef or f.proconfig is distinct from array['search_path=public, pg_temp'] then
    raise exception '026: response_school_from_survey() is not security definer with a fixed search_path (%)',
      f.proconfig;
  end if;

  if has_function_privilege('anon', 'public.response_school_from_survey()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.response_school_from_survey()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.response_school_from_survey()', 'EXECUTE') then
    raise exception '026: response_school_from_survey() is executable by an API role';
  end if;

  select * into b from _026_before;
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE');
  if got is distinct from b.anon_functions then
    raise exception '026: anon''s executable functions changed from [%] to [%]', b.anon_functions, got;
  end if;

  select string_agg(policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                    coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'survey_responses';
  if got is distinct from b.policies then
    raise exception '026: survey_responses policies changed';
  end if;

  -- A probe: a wrong school and no school in, the survey's school stored; a survey with no school refused.
  -- Undone by raising inside a sub-block.
  select id, school_id into survey, school from public.surveys where school_id is not null order by created_at limit 1;
  select id into item from public.survey_items where active order by position limit 1;
  if survey is not null and item is not null then
    begin
      insert into public.schools (id, name) values (school_x, '026 probe');
      insert into public.surveys (id, school_id, name) values (no_school, null, '026 probe');
      insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value)
      values (survey, school_x, gen_random_uuid(), item, 3)
      returning school_id into v1;
      insert into public.survey_responses (survey_id, respondent, item_id, raw_value)
      values (survey, gen_random_uuid(), item, 3)
      returning school_id into v2;
      begin
        insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value)
        values (no_school, school, gen_random_uuid(), item, 3);
        got := 'stored';
      exception when check_violation then
        got := 'refused';
      end;
      raise exception using errcode = 'P0001', message = '_026_probe',
        detail = (v1 = school)::text || ',' || (v2 = school)::text || ',' || got;
    exception
      when sqlstate 'P0001' then
        get stacked diagnostics got = pg_exception_detail;
        if sqlerrm <> '_026_probe' then raise; end if;
    end;
    if got is distinct from 'true,true,refused' then
      raise exception '026: probe gave [%], expected [true,true,refused]', got;
    end if;
  else
    raise notice '026: no survey with a school or no questions; probe skipped';
  end if;

  raise notice '026: an answer''s school_id is now set by the database from its survey';
end $$;

commit;
