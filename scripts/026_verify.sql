-- Test for 026 (requirement S6). Changes nothing: everything runs in one transaction that is rolled back.
--
-- Makes its own surveys inside the transaction (fixed ids 02600000-…): one open in the demo school, one closed by
-- closes_at, one closed by status, and one with no school; and a second school. Then inserts answers as a visitor who
-- is not signed in (anon), as a signed-in teacher (the first auth user, linked to the sample teacher Amelia Chen
-- inside the transaction only) and as the service key, sending a wrong school_id or none at all, and reads back what
-- was stored. Also replays the survey page's whole submission (26 rows, no school_id, no scored_value) as anon, and
-- checks that the answers already stored did not change. Needs at least one row in auth.users. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/026_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Before 026 the wrong-school cases store
-- the other school and the no-school cases fail on NOT NULL; after 026 every case passes.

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
  row_id    uuid;
  sid       uuid;
  sent      uuid;
  got       text;
  payload   json;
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

  -- Answers stored before this transaction began (now() is its start time; rows added here carry exactly that).
  select md5(string_agg(id || ':' || school_id || ':' || scored_value, ',' order by id)) into stored_before
    from public.survey_responses where created_at < now();

  insert into public.schools (id, name) values (school_x, '026_verify other school');
  insert into public.surveys (id, school_id, name, status, closes_at, wave) values
    (s_open,   school, '026_verify open',             'active', null,                     90),
    (s_date,   school, '026_verify closed by date',   'active', now() - interval '1 day', 91),
    (s_status, school, '026_verify closed by status', 'closed', null,                     92),
    (s_none,   null,   '026_verify no school',        'active', null,                     93);

  -- Each case: who inserts, label, survey, school sent ('other', 'none' = column left out), expected outcome.
  for t in
    select * from (values
      (1,  'anon',         'open survey, another school sent',     'open',   'other', 'stored demo'),
      (2,  'anon',         'open survey, no school sent',          'open',   'none',  'stored demo'),
      (3,  'anon',         'closed by closes_at',                  'date',   'none',  'refused'),
      (4,  'anon',         'closed by status',                     'status', 'other', 'refused'),
      (5,  'anon',         'survey with no school',                'noschool', 'other', '23514'),
      (6,  'anon',         'no such survey',                       'missing', 'other', 'refused'),
      (7,  'teacher',      'open survey, another school sent',     'open',   'other', 'stored demo'),
      (8,  'teacher',      'open survey, no school sent',          'open',   'none',  'stored demo'),
      (9,  'teacher',      'closed by closes_at',                  'date',   'other', 'refused'),
      (10, 'teacher',      'closed by status',                     'status', 'none',  'refused'),
      (11, 'teacher',      'survey with no school',                'noschool', 'none', '23514'),
      (12, 'service_role', 'open survey, another school sent',     'open',   'other', 'stored demo'),
      (13, 'service_role', 'survey with no school',                'noschool', 'other', '23514')
    ) v(ord, who, label, survey, school_sent, expected)
    order by ord
  loop
    if t.who <> who_now then
      execute 'reset role';
      update public.profiles set auth_user_id = null where auth_user_id = me;
      if t.who = 'teacher' then
        update public.profiles set auth_user_id = me where id = teacher;
        perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
      else
        perform set_config('request.jwt.claims', json_build_object('role', t.who)::text, true);
      end if;
      execute format('set local role %I', case t.who when 'teacher' then 'authenticated' else t.who end);
      who_now := t.who;
    end if;

    sid := case t.survey when 'open' then s_open when 'date' then s_date when 'status' then s_status
                         when 'noschool' then s_none else gen_random_uuid() end;
    sent := case t.school_sent when 'other' then school_x else null end;
    row_id := gen_random_uuid();
    begin
      if sent is null then
        insert into public.survey_responses (id, survey_id, respondent, item_id, raw_value)
        values (row_id, sid, gen_random_uuid(), item, 4);
      else
        insert into public.survey_responses (id, survey_id, school_id, respondent, item_id, raw_value)
        values (row_id, sid, sent, gen_random_uuid(), item, 4);
      end if;
      -- anon may not read answers back, so look as postgres.
      execute 'reset role';
      select 'stored ' || case school_id when school then 'demo' when school_x then 'other' else school_id::text end
        into got from public.survey_responses where id = row_id;
      execute format('set local role %I', case t.who when 'teacher' then 'authenticated' else t.who end);
    exception
      when insufficient_privilege then
        got := case when sqlerrm like '%row-level security%' then 'refused' else 'error 42501: ' || sqlerrm end;
      when others then
        got := case when sqlstate = '23514' and sqlerrm like '%has no school%' then '23514'
                    else 'error ' || sqlstate || ': ' || sqlerrm end;
    end;

    if got = t.expected then
      raise notice 'PASS  % %: %', rpad(t.who, 12), rpad(t.label, 36), got;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected %)', rpad(t.who, 12), rpad(t.label, 36), got, t.expected;
    end if;
  end loop;
  execute 'reset role';
  update public.profiles set auth_user_id = null where auth_user_id = me;

  -- The survey page's submission, as the API sends it after S6: 26 rows as JSON, survey_id from the link, no
  -- school_id and no scored_value, inserted as anon.
  select json_agg(json_build_object('survey_id', s_open, 'respondent', r.token,
                                    'item_id', i.id, 'raw_value', 1 + (i.position % 6)) order by i.position)
    into payload
    from public.survey_items i, (select gen_random_uuid() as token) r
   where i.active;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin
    insert into public.survey_responses (survey_id, respondent, item_id, raw_value)
    select survey_id, respondent, item_id, raw_value
      from json_populate_recordset(null::public.survey_responses, payload);
    get diagnostics n = row_count;
    got := n || ' rows';
  exception
    when others then got := 'error ' || sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  if got = json_array_length(payload) || ' rows' and json_array_length(payload) = 26 then
    select count(*) || ' of 26 correct' into got
      from public.survey_responses r
      join public.survey_items i on i.id = r.item_id
     where r.respondent = (payload -> 0 ->> 'respondent')::uuid
       and r.school_id = school
       and r.scored_value = case when i.reverse then i.scale_min + i.scale_max - r.raw_value else r.raw_value end;
  end if;
  if got = '26 of 26 correct' then
    raise notice 'PASS  % %: %', rpad('anon', 12), rpad('the survey page''s 26-row submission', 36), got;
  else
    failures := failures + 1;
    raise notice 'FAIL  % %: % (expected 26 of 26 correct)', rpad('anon', 12),
      rpad('the survey page''s 26-row submission', 36), got;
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
