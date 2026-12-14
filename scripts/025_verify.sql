-- Test for 025 (requirement S7). Changes nothing: everything runs in one transaction that is rolled back.
--
-- Inserts survey answers as the service key, each with a wrong scored_value or none at all, for a reverse and a
-- non-reverse question, then reads back what was stored. Since 027 (one-time codes, P4) a visitor who is not signed
-- in (anon) and a signed-in teacher (the first auth user, linked to the sample teacher Amelia Chen inside the
-- transaction only) can't insert answers directly at all (checked here too), so the service key is the one role
-- left that sends scored_value. Also replays the survey page's whole submission (submit_survey() with a code, no
-- scored_value) as anon, updates a raw_value, and checks that the answers already stored did not change. Needs at
-- least one row in auth.users. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/025_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Before 025 the wrong-value cases store
-- the wrong value and the no-value cases fail on NOT NULL or the insert rule; after 025 every case passes.

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;
  survey    uuid;
  school    uuid;
  rev       uuid;  -- a reverse question
  fwd       uuid;  -- a non-reverse question
  stored_before text;
  who_now   text := '';
  row_id    uuid;
  got       text;
  answers   jsonb;
  code      text;
  n         int;
  failures  int := 0;
  t         record;
begin
  if me is null then raise exception '025_verify: no auth user; sign in to the app once first'; end if;

  select id into teacher from public.profiles where email = 'amelia.chen@demo.mentorful.co' and role = 'teacher';
  select id, school_id into survey, school from public.surveys
   where public.survey_is_open(id) order by created_at limit 1;
  select id into rev from public.survey_items where active and reverse     order by position limit 1;
  select id into fwd from public.survey_items where active and not reverse order by position limit 1;
  if teacher is null or survey is null or rev is null or fwd is null then
    raise exception '025_verify: sample data not found (is the seed loaded?)';
  end if;

  -- Rows stored before this transaction began (now() is its start time; rows added here carry exactly that).
  select md5(string_agg(id || ':' || raw_value || ':' || scored_value, ',' order by id)) into stored_before
    from public.survey_responses where created_at < now();

  -- Each case: who inserts, which question, raw_value, scored_value sent (null = column left out), expected stored.
  for t in
    select * from (values
      (1,  'service_role', 'reverse question, wrong scored_value',     rev, 2, 2,    5),
      (2,  'service_role', 'reverse question, no scored_value',        rev, 6, null, 1),
      (3,  'service_role', 'plain question, wrong scored_value',       fwd, 2, 5,    2),
      (4,  'service_role', 'plain question, no scored_value',          fwd, 6, null, 6),
      (5,  'service_role', 'reverse question, low raw_value',          rev, 1, 1,    6),
      (6,  'service_role', 'plain question, high raw_value',           fwd, 6, 1,    6),
      (9,  'service_role', 'synthetic, correct scored_value kept',     rev, 4, 3,    3),
      (10, 'service_role', 'synthetic, wrong scored_value corrected',  rev, 4, 4,    3)
    ) v(ord, who, label, item, raw, sent, expected)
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

    row_id := gen_random_uuid();
    begin
      if t.sent is null then
        execute format($f$insert into public.survey_responses (id, survey_id, school_id, respondent, item_id, raw_value, synthetic)
                          values (%L, %L, %L, gen_random_uuid(), %L, %s, %L)$f$,
                       row_id, survey, school, t.item, t.raw, t.who = 'service_role');
      else
        execute format($f$insert into public.survey_responses (id, survey_id, school_id, respondent, item_id, raw_value, scored_value, synthetic)
                          values (%L, %L, %L, gen_random_uuid(), %L, %s, %s, %L)$f$,
                       row_id, survey, school, t.item, t.raw, t.sent, t.who = 'service_role');
      end if;
      -- anon may not read answers back, so look as postgres.
      execute 'reset role';
      select 'stored ' || scored_value into got from public.survey_responses where id = row_id;
      execute format('set local role %I', case t.who when 'teacher' then 'authenticated' else t.who end);
    exception
      when others then
        got := 'error ' || sqlstate || ': ' || sqlerrm;
    end;

    if got = 'stored ' || t.expected then
      raise notice 'PASS  % %: %', rpad(t.who, 12), rpad(t.label, 40), got;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected stored %)', rpad(t.who, 12), rpad(t.label, 40), got, t.expected;
    end if;
  end loop;
  execute 'reset role';
  update public.profiles set auth_user_id = null where auth_user_id = me;

  -- anon and a signed-in teacher can't insert answers directly (027).
  for t in select * from (values ('anon'), ('teacher')) v(who) loop
    if t.who = 'teacher' then
      update public.profiles set auth_user_id = me where id = teacher;
      perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
    else
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      execute 'set local role anon';
    end if;
    begin
      insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, scored_value)
      values (survey, school, gen_random_uuid(), rev, 2, 2);
      got := 'stored';
    exception
      when insufficient_privilege then got := 'denied';
      when others then got := 'error ' || sqlstate || ': ' || sqlerrm;
    end;
    execute 'reset role';
    update public.profiles set auth_user_id = null where auth_user_id = me;
    if got = 'denied' then
      raise notice 'PASS  % %: %', rpad(t.who, 12), rpad('insert an answer directly', 40), got;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected denied)', rpad(t.who, 12), rpad('insert an answer directly', 40), got;
    end if;
  end loop;

  -- The survey page's submission, as the API sends it since 027: submit_survey() with a code and an object of
  -- raw values (no scored_value), called as anon.
  select jsonb_object_agg(i.id::text, 1 + (i.position % 6)) into answers from public.survey_items i where i.active;
  code := public.demo_survey_code(survey);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin
    n := public.submit_survey(survey, code, answers);
    got := n || ' rows';
  exception
    when others then got := 'error ' || sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  if got = '26 rows' then
    select count(*) || ' of 26 correct' into got
      from public.survey_responses r
      join public.survey_items i on i.id = r.item_id
     where r.survey_id = survey and not r.synthetic and r.created_at = now()
       and r.scored_value = case when i.reverse then i.scale_min + i.scale_max - r.raw_value else r.raw_value end;
  end if;
  if got = '26 of 26 correct' then
    raise notice 'PASS  % %: %', rpad('anon', 12), rpad('the survey page''s 26-row submission', 40), got;
  else
    failures := failures + 1;
    raise notice 'FAIL  % %: % (expected 26 of 26 correct)', rpad('anon', 12), rpad('the survey page''s 26-row submission', 40), got;
  end if;

  -- An update of raw_value rescores the row.
  row_id := gen_random_uuid();
  insert into public.survey_responses (id, survey_id, school_id, respondent, item_id, raw_value, scored_value)
  values (row_id, survey, school, gen_random_uuid(), rev, 2, 5);
  update public.survey_responses set raw_value = 5, scored_value = 5 where id = row_id;
  select 'stored ' || scored_value into got from public.survey_responses where id = row_id;
  if got = 'stored 2' then
    raise notice 'PASS  % %: %', rpad('postgres', 12), rpad('update raw_value of a reverse question', 40), got;
  else
    failures := failures + 1;
    raise notice 'FAIL  % %: % (expected stored 2)', rpad('postgres', 12), rpad('update raw_value of a reverse question', 40), got;
  end if;

  -- The answers stored before this test are untouched.
  select md5(string_agg(id || ':' || raw_value || ':' || scored_value, ',' order by id)) into got
    from public.survey_responses where created_at < now();
  if got is not distinct from stored_before then
    raise notice 'PASS  % %: unchanged', rpad('postgres', 12), rpad('answers stored before the test', 40);
  else
    failures := failures + 1;
    raise notice 'FAIL  % %: changed', rpad('postgres', 12), rpad('answers stored before the test', 40);
  end if;

  if failures > 0 then raise exception '025_verify: % case(s) failed', failures; end if;
  raise notice '025_verify: all cases passed';
end $$;

rollback;
