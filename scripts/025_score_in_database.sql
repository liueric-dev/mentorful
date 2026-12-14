-- 025: reverse scoring happens in the database (requirement S7).
--
-- The hole: the survey page computed scored_value = reverse ? 7 - raw : raw in the browser, and the database stored
-- whatever it was sent. Anyone posting to the API could store any scored_value from 1 to 6 for any question,
-- whichever way the question points, and the report trusts scored_value.
--
-- The fix: a BEFORE INSERT OR UPDATE trigger on survey_responses that reads the question by item_id and overwrites
-- scored_value with scale_min + scale_max - raw_value for a reverse question, raw_value otherwise (7 - raw on the
-- current 1-6 items, as before). Whatever the client sent is ignored, and a client may send nothing.
--
-- Order on insert, which the app relies on: BEFORE ROW triggers run first, then the row-level security WITH CHECK
-- (the signed-in rule requires scored_value between 1 and 6), then NOT NULL and CHECK constraints, then foreign keys.
-- So a row sent without scored_value is filled in before any of them looks at it. 025_verify proves it.
--
-- The function is SECURITY DEFINER with a fixed search_path, so it reads the question whatever the inserting role
-- may see of survey_items (anon sees active rows only). Nobody can call it directly: a trigger fires without the
-- inserting role holding EXECUTE, so EXECUTE is revoked from everyone. Callers gain no privilege.
--
-- An item_id with no question leaves the row as sent: the insert rules (API roles) or the item foreign key
-- (everyone) then refuse it exactly as before, so no stored row can have escaped the rule.
--
-- Before creating the trigger, every stored row is checked against the rule. If any differ, the script stops and
-- lists them; it never rewrites stored answers.
--
-- Enumerate, replace, assert. Safe to re-run. Test: scripts/025_verify.sql (rolled back; changes nothing).

begin;

-- What else this script must not change, recorded before it runs.
create temporary table _025_before on commit drop as
select
  (select string_agg(p.oid::regprocedure::text, ', ' order by 1)
     from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE'))
    as anon_functions,
  (select string_agg(policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                     coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by policyname)
     from pg_policies where schemaname = 'public' and tablename = 'survey_responses')
    as policies;

-- 1. Every stored answer must already follow the rule.
do $$
declare
  n int;
  listing text;
begin
  select count(*) into n
    from public.survey_responses r
    join public.survey_items i on i.id = r.item_id
   where r.scored_value is distinct from
         case when i.reverse then i.scale_min + i.scale_max - r.raw_value else r.raw_value end;

  if n > 0 then
    select string_agg(format('id %s (position %s, reverse %s): raw %s, scored %s',
                             r.id, i.position, i.reverse, r.raw_value, r.scored_value), E'\n')
      into listing
      from (select r.* from public.survey_responses r
              join public.survey_items i on i.id = r.item_id
             where r.scored_value is distinct from
                   case when i.reverse then i.scale_min + i.scale_max - r.raw_value else r.raw_value end
             order by r.created_at, r.id
             limit 10) r
      join public.survey_items i on i.id = r.item_id;
    raise exception E'025: % stored answer(s) do not follow the scoring rule; nothing changed. First ones:\n%',
      n, listing;
  end if;

  raise notice '025: all % stored answers follow the scoring rule', (select count(*) from public.survey_responses);
end $$;

-- 2. The function and the trigger.
create or replace function public.score_survey_response()
  returns trigger
  language plpgsql
  security definer
  set search_path = public, pg_temp
as $$
declare
  item record;
begin
  select i.reverse, i.scale_min, i.scale_max into item
    from public.survey_items i
   where i.id = new.item_id;

  if found then
    new.scored_value := case when item.reverse then item.scale_min + item.scale_max - new.raw_value
                             else new.raw_value end;
  end if;
  return new;
end;
$$;

revoke all on function public.score_survey_response() from public, anon, authenticated, service_role;

do $$
declare t record;
begin
  for t in
    select tgname from pg_trigger
     where tgrelid = 'public.survey_responses'::regclass and not tgisinternal
       and tgfoid = 'public.score_survey_response()'::regprocedure
  loop
    raise notice '025: replacing trigger "%"', t.tgname;
    execute format('drop trigger %I on public.survey_responses', t.tgname);
  end loop;
end $$;

create trigger survey_responses_score
  before insert or update on public.survey_responses
  for each row execute function public.score_survey_response();

-- 3. Assert the end state, or roll back.
do $$
declare
  got text;
  f record;
  b record;
  survey uuid;
  school uuid;
  rev uuid;
  fwd uuid;
  v1 int;
  v2 int;
begin
  -- The trigger: exactly one of ours, enabled, BEFORE, row level, on INSERT and UPDATE.
  select string_agg(format('%s enabled=%s before=%s row=%s insert=%s update=%s',
                           tgname, tgenabled, (tgtype & 2) <> 0, (tgtype & 1) <> 0,
                           (tgtype & 4) <> 0, (tgtype & 16) <> 0), ', ')
    into got
    from pg_trigger
   where tgrelid = 'public.survey_responses'::regclass and not tgisinternal
     and tgfoid = 'public.score_survey_response()'::regprocedure;
  if got is distinct from 'survey_responses_score enabled=O before=t row=t insert=t update=t' then
    raise exception '025: scoring trigger is [%]', got;
  end if;

  select p.prosecdef, p.proconfig into f from pg_proc p where p.oid = 'public.score_survey_response()'::regprocedure;
  if not f.prosecdef or f.proconfig is distinct from array['search_path=public, pg_temp'] then
    raise exception '025: score_survey_response() is not security definer with a fixed search_path (%)', f.proconfig;
  end if;

  if has_function_privilege('anon', 'public.score_survey_response()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.score_survey_response()', 'EXECUTE') then
    raise exception '025: score_survey_response() is executable by anon or authenticated';
  end if;

  select * into b from _025_before;
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'EXECUTE');
  if got is distinct from b.anon_functions then
    raise exception '025: anon''s executable functions changed from [%] to [%]', b.anon_functions, got;
  end if;

  select string_agg(policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                    coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'survey_responses';
  if got is distinct from b.policies then
    raise exception '025: survey_responses policies changed';
  end if;

  -- A probe: wrong values in, right values stored. Undone by raising inside a sub-block.
  select id, school_id into survey, school from public.surveys order by created_at limit 1;
  select id into rev from public.survey_items where reverse order by position limit 1;
  select id into fwd from public.survey_items where not reverse order by position limit 1;
  if survey is not null and rev is not null and fwd is not null then
    begin
      insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, scored_value)
      values (survey, school, gen_random_uuid(), rev, 2, 2)
      returning scored_value into v1;
      insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, scored_value)
      values (survey, school, gen_random_uuid(), fwd, 2, 5)
      returning scored_value into v2;
      raise exception using errcode = 'P0001', message = '_025_probe', detail = v1 || ',' || v2;
    exception
      when sqlstate 'P0001' then
        get stacked diagnostics got = pg_exception_detail;
        if sqlerrm <> '_025_probe' then raise; end if;
    end;
    -- 1 + 6 - 2 = 5 for the reverse question; 2 for the other.
    if got is distinct from '5,2' then
      raise exception '025: probe stored [%], expected [5,2]', got;
    end if;
  else
    raise notice '025: no survey or no questions; probe skipped';
  end if;

  select count(*) into v1
    from public.survey_responses r
    join public.survey_items i on i.id = r.item_id
   where r.scored_value is distinct from
         case when i.reverse then i.scale_min + i.scale_max - r.raw_value else r.raw_value end;
  if v1 <> 0 then
    raise exception '025: % stored answers do not follow the rule after the script', v1;
  end if;

  raise notice '025: scored_value is now set by the database from the question, whatever the client sends';
end $$;

commit;
