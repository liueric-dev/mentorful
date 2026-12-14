-- Test for 018 (requirement P7, widened to tables). Changes nothing: one transaction, rolled back.
--
-- Tries each case as a visitor who is not signed in (the anon role), then, by linking the first auth user
-- inside the transaction, as the sample teacher Amelia Chen and the sample admin. Needs at least one row in
-- auth.users (sign in to the app once). Run as postgres:
--
--   psql "<connection string>" -X -f scripts/018_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Outcomes: "denied" means no
-- privilege; "N rows" is what the statement returned or wrote. Before 018, cases 1-5 and 8-11 fail (anon
-- gets an answer or an empty result instead of a refusal) and case 15 succeeds; after 018 every case
-- passes, including the public survey (6, 7) and the signed-in reads that go through the helper functions.

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;  admin uuid;  school uuid;  cycle uuid;  survey uuid;  item uuid;
  who_now   text := '';
  n int;  outcome text;  failures int := 0;  t record;
begin
  if me is null then raise exception '018_verify: no auth user; sign in to the app once first'; end if;

  select id, school_id into teacher, school from public.profiles where email = 'amelia.chen@demo.mentorful.co';
  select id into admin from public.profiles where email = 'admin@demo.mentorful.co';
  select id into cycle from public.cycles where school_id = school order by ends_at desc nulls last limit 1;
  select id into survey from public.surveys
   where school_id = school and (closes_at is null or closes_at > now()) order by created_at limit 1;
  select id into item from public.survey_items where active order by position limit 1;
  if teacher is null or admin is null or cycle is null or survey is null or item is null then
    raise exception '018_verify: sample data not found (is the seed loaded?)';
  end if;

  for t in
    select * from (values
      (1,  'anon',    'call my_school_id()',            'select public.my_school_id()',              'denied'),
      (2,  'anon',    'call my_email()',                'select public.my_email()',                  'denied'),
      (3,  'anon',    'call is_school_admin()',         'select public.is_school_admin()',           'denied'),
      (4,  'anon',    'call conversation_log_count()',  'select public.conversation_log_count(null)', 'denied'),
      (5,  'anon',    'call concern_domain_counts()',
           format('select * from public.concern_domain_counts(%L)', cycle),                            'denied'),
      (6,  'anon',    'public survey: read the questions',
           'select 1 from public.survey_items',
           (select count(*) from public.survey_items where active) || ' rows'),
      (7,  'anon',    'public survey: submit an answer',
           format($f$insert into public.survey_responses (survey_id, school_id, item_id, respondent, raw_value, scored_value)
                    values (%L, %L, %L, gen_random_uuid(), 4, 4)$f$, survey, school, item),          '1 row'),
      (8,  'anon',    'read surveys',                   'select 1 from public.surveys',              'denied'),
      (9,  'anon',    'read schools',                   'select 1 from public.schools',              'denied'),
      (10, 'anon',    'read profiles',                  'select 1 from public.profiles',             'denied'),
      (11, 'anon',    'write a conversation log',
           format($f$insert into public.conversation_logs (school_id, vision) values (%L, 'x')$f$, school), 'denied'),
      (12, 'teacher', 'read my school',                 'select 1 from public.schools',              '1 row'),
      (13, 'teacher', 'read my school''s survey',
           format('select 1 from public.surveys where id = %L', survey),                               '1 row'),
      (14, 'teacher', 'read my pairings',
           'select 1 from public.pairings limit 1',                                                    '1 row'),
      (15, 'teacher', 'empty the conversation log table',
           'truncate public.conversation_logs',                                                        'denied'),
      (16, 'admin',   'conversation count still works',
           'select 1 where public.conversation_log_count(null) > 0',                                   '1 row'),
      (17, 'admin',   'domain counts still work',
           format('select 1 from public.concern_domain_counts(%L) limit 1', cycle),                    '1 row')
    ) v(ord, who, label, stmt, expected)
    order by ord
  loop
    if t.who <> who_now then
      execute 'reset role';
      update public.profiles set auth_user_id = null where auth_user_id = me;
      if t.who = 'anon' then
        perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
        execute 'set local role anon';
      else
        update public.profiles set auth_user_id = me where id = case t.who when 'teacher' then teacher else admin end;
        perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
        execute 'set local role authenticated';
      end if;
      who_now := t.who;
    end if;

    begin
      execute t.stmt;
      get diagnostics n = row_count;
      outcome := n || case when n = 1 then ' row' else ' rows' end;
    exception
      when insufficient_privilege then
        outcome := case when sqlerrm like 'permission denied%' then 'denied' else 'refused' end;
      when others then
        outcome := 'error ' || sqlstate || ': ' || sqlerrm;
    end;

    if outcome = t.expected then
      raise notice 'PASS  % %: %', rpad(t.who, 8), rpad(t.label, 40), outcome;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected %)', rpad(t.who, 8), rpad(t.label, 40), outcome, t.expected;
    end if;
  end loop;

  execute 'reset role';
  if failures > 0 then raise exception '018_verify: % case(s) failed', failures; end if;
  raise notice '018_verify: all cases passed';
end $$;

rollback;
