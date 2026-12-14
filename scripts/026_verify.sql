-- Test for 026 (requirement S6). Changes nothing: everything runs in one transaction that is rolled back.
--
-- Makes its own surveys inside the transaction (fixed ids 02600000-…): one open in the demo school, one closed by
-- closes_at, one closed by status, and one with no school; and a second school. Then answers as a visitor who is not
-- signed in (anon) and as a signed-in teacher (the first auth user, linked to the sample teacher Amelia Chen inside
-- the transaction only) through submit_survey() with a code (since 027, P4; it sends no school_id), tries a direct
-- insert as both (denied since 027), inserts as the service key sending a wrong school_id, and reads back what was
-- stored. Also replays the survey page's whole submission as anon, and checks that the answers already stored did
-- not change. Needs at least one row in auth.users. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/026_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Before 026 the wrong-school case stores
-- the other school and the no-school cases fail on NOT NULL; after 026 (and 027) every case passes.

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;
  school    uuid := 'a0000000-0000-0000-0000-000000000001';
  school_x  uuid := '02600000-0000-4000-8000-000000000009';
  s_open    uuid := '02600000-0000-4000-8000-000000000001';
  s_date    uuid := '02600000-0000-4000-8000-000000000002';  -- closed by closes_at
  s_status  uuid := '02600000-0000-4000-8000-000000000003';  -- closed by status
  s_none    uuid := '02600000-0000-4000-8000-000000000004';  -- no school
  item      uuid;
  stored_before text;
  who_now   text := '';
  sid       uuid;
  code      text;
  answers   jsonb;
  before_ids uuid[];
  got       text;
  n         int;
  failures  int := 0;
  t         record;
begin
  if me is null then raise exception '026_verify: no auth user; sign in to the app once first'; end if;
  select id into teacher from public.profiles where email = 'amelia.chen@demo.mentorful.co' and role = 'teacher';
  select id into item from public.survey_items where active order by position limit 1;
  if teacher is null or item is null or not exists (select 1 from public.schools where id = school) then
    raise exception '026_verify: sample data not found (is the seed loaded?)';
  end if;
  select jsonb_object_agg(id::text, 1 + (position % 6)) into answers from public.survey_items where active;

  -- Answers stored before this transaction began (now() is its start time; rows added here carry exactly that).
  select md5(string_agg(id || ':' || school_id || ':' || scored_value, ',' order by id)) into stored_before
    from public.survey_responses where created_at < now();

  insert into public.schools (id, name) values (school_x, '026_verify other school');
  insert into public.surveys (id, school_id, name, status, closes_at, wave) values
    (s_open,   school, '026_verify open',             'active', null,                     90),
    (s_date,   school, '026_verify closed by date',   'active', now() - interval '1 day', 91),
    (s_status, school, '026_verify closed by status', 'closed', null,                     92),
    (s_none,   null,   '026_verify no school',        'active', null,                     93);

  -- Each case: who, label, survey, how ('submit' = submit_survey() with a code for that survey, as the survey page
  -- has sent answers since 027; 'insert' = a direct insert sending another school's id), expected outcome.
  for t in
    select * from (values
      (1,  'anon',         'open survey, through submit_survey',  'open',     'submit', 'stored demo'),
      (2,  'anon',         'closed by closes_at',                 'date',     'submit', 'closed'),
      (3,  'anon',         'closed by status',                    'status',   'submit', 'closed'),
      (4,  'anon',         'survey with no school',               'noschool', 'submit', '23514'),
      (5,  'anon',         'no such survey',                      'missing',  'submit', 'closed'),
      (6,  'anon',         'insert directly, another school',     'open',     'insert', 'denied'),
      (7,  'teacher',      'open survey, through submit_survey',  'open',     'submit', 'stored demo'),
      (8,  'teacher',      'closed by closes_at',                 'date',     'submit', 'closed'),
      (9,  'teacher',      'closed by status',                    'status',   'submit', 'closed'),
      (10, 'teacher',      'survey with no school',               'noschool', 'submit', '23514'),
      (11, 'teacher',      'insert directly, another school',     'open',     'insert', 'denied'),
      (12, 'service_role', 'open survey, another school sent',    'open',     'insert', 'stored demo'),
      (13, 'service_role', 'survey with no school',               'noschool', 'insert', '23514')
    ) v(ord, who, label, survey, how, expected)
    order by ord
  loop
    sid := case t.survey when 'open' then s_open when 'date' then s_date when 'status' then s_status
                         when 'noschool' then s_none else gen_random_uuid() end;
    code := public.demo_survey_code(sid);                    -- as postgres; valid for that survey
    select coalesce(array_agg(id), '{}') into before_ids from public.survey_responses where survey_id = sid;

    if t.who <> who_now then
      execute 'reset role';
      update public.profiles set auth_user_id = null where auth_user_id = me;
      if t.who = 'teacher' then
        update public.profiles set auth_user_id = me where id = teacher;
        perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
      else
        perform set_config('request.jwt.claims', json_build_object('role', t.who)::text, true);
      end if;
      who_now := t.who;
    end if;
    execute format('set local role %I', case t.who when 'teacher' then 'authenticated' else t.who end);

    begin
      if t.how = 'submit' then
        perform public.submit_survey(sid, code, answers);
      else
        insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value)
        values (sid, school_x, gen_random_uuid(), item, 4);
      end if;
      -- anon may not read answers back, so look as postgres.
      execute 'reset role';
      select 'stored ' || string_agg(distinct case school_id when school then 'demo' when school_x then 'other'
                                                             else school_id::text end, ',')
        into got from public.survey_responses where survey_id = sid and id <> all (before_ids);
    exception
      when insufficient_privilege then
        got := case when sqlerrm like 'permission denied%' then 'denied' else 'error 42501: ' || sqlerrm end;
      when sqlstate 'P0001' then
        got := case when sqlerrm = 'This survey is closed.' then 'closed' else 'error P0001: ' || sqlerrm end;
      when others then
        got := case when sqlstate = '23514' and sqlerrm like '%has no school%' then '23514'
                    else 'error ' || sqlstate || ': ' || sqlerrm end;
    end;
    execute 'reset role';

    if got = t.expected then
      raise notice 'PASS  % %: %', rpad(t.who, 12), rpad(t.label, 36), got;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected %)', rpad(t.who, 12), rpad(t.label, 36), got, t.expected;
    end if;
  end loop;
  execute 'reset role';
  update public.profiles set auth_user_id = null where auth_user_id = me;

  -- The survey page's submission, as the API sends it since 027: submit_survey() with the link's survey and a code,
  -- an object of raw values, no school_id and no scored_value, called as anon.
  code := public.demo_survey_code(s_open);
  select coalesce(array_agg(id), '{}') into before_ids from public.survey_responses where survey_id = s_open;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin
    n := public.submit_survey(s_open, code, answers);
    got := n || ' rows';
  exception
    when others then got := 'error ' || sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  if got = '26 rows' then
    select count(*) || ' of 26 correct' into got
      from public.survey_responses r
      join public.survey_items i on i.id = r.item_id
     where r.survey_id = s_open and r.id <> all (before_ids)
       and r.school_id = school
       and r.scored_value = case when i.reverse then i.scale_min + i.scale_max - r.raw_value else r.raw_value end;
  end if;
  if got = '26 of 26 correct' then
    raise notice 'PASS  % %: %', rpad('anon', 12), rpad('the survey page''s submission', 36), got;
  else
    failures := failures + 1;
    raise notice 'FAIL  % %: % (expected 26 of 26 correct)', rpad('anon', 12),
      rpad('the survey page''s submission', 36), got;
  end if;

  -- The answers stored before this test are untouched.
  select md5(string_agg(id || ':' || school_id || ':' || scored_value, ',' order by id)) into got
    from public.survey_responses where created_at < now();
  if got is not distinct from stored_before then
    raise notice 'PASS  % %: unchanged', rpad('postgres', 12), rpad('answers stored before the test', 36);
  else
    failures := failures + 1;
    raise notice 'FAIL  % %: changed', rpad('postgres', 12), rpad('answers stored before the test', 36);
  end if;

  if failures > 0 then raise exception '026_verify: % case(s) failed', failures; end if;
  raise notice '026_verify: all cases passed';
end $$;

rollback;
