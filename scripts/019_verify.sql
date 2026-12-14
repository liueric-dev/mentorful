-- Test for 019 (the write-rule audit). Changes nothing: one transaction, rolled back.
--
-- Creates fixtures inside the transaction (a second school with a cycle and a teacher, a new cycle in the
-- sample school, a closed survey, one question set inactive), links the first auth user to the sample
-- teacher Amelia Chen and then to the sample admin, and tries each write. Needs at least one row in
-- auth.users (sign in to the app once). Run as postgres:
--
--   psql "<connection string>" -X -f scripts/019_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Before 019, cases 1, 3, 4, 7, 8,
-- 9 and 10 fail; after 019 every case passes, including the normal request, approval and survey answer.
-- Since 027 (one-time codes, P4) a signed-in user answers through submit_survey() with a code, which checks
-- the open survey and the active questions itself (cases 9-11, S9), and a direct insert is denied (12).

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;  admin uuid;  school uuid;  t2 uuid;  t3 uuid;  survey uuid;  item uuid;  dead_item uuid;
  school_x  uuid := gen_random_uuid();   -- another school
  cycle_x   uuid := gen_random_uuid();   -- its cycle
  person_x  uuid := gen_random_uuid();   -- its teacher
  cycle_new uuid := gen_random_uuid();   -- a new, empty cycle in the sample school
  closed    uuid := gen_random_uuid();   -- a closed survey in the sample school
  req       uuid := gen_random_uuid();
  all_items jsonb;  live_items jsonb;
  ap        uuid := gen_random_uuid();
  who_now   text := '';
  n int;  outcome text;  failures int := 0;  t record;
begin
  if me is null then raise exception '019_verify: no auth user; sign in to the app once first'; end if;

  select id, school_id into teacher, school from public.profiles where email = 'amelia.chen@demo.mentorful.co';
  select id into admin from public.profiles where email = 'admin@demo.mentorful.co';
  select id into t2 from public.profiles where school_id = school and role = 'teacher' and id <> teacher order by email limit 1;
  select id into t3 from public.profiles where school_id = school and role = 'teacher' and id not in (teacher, t2) order by email limit 1;
  select id into survey from public.surveys
   where school_id = school and public.survey_is_open(id) order by created_at limit 1;
  select id into item      from public.survey_items where active order by position limit 1;
  select id into dead_item from public.survey_items where active order by position desc limit 1;
  if teacher is null or admin is null or t2 is null or t3 is null or survey is null or item is null then
    raise exception '019_verify: sample data not found (is the seed loaded?)';
  end if;

  -- Fixtures, as postgres.
  insert into public.schools  (id, name) values (school_x, '019_verify other school');
  insert into public.cycles   (id, school_id, name, status) values (cycle_x, school_x, '019_verify other cycle', 'active');
  insert into public.profiles (id, school_id, email, first_name, role) values (person_x, school_x, 'x@019.verify', 'X', 'teacher');
  insert into public.cycles   (id, school_id, name, status) values (cycle_new, school, '019_verify new cycle', 'upcoming');
  insert into public.surveys  (id, school_id, name, closes_at) values (closed, school, '019_verify closed', now() - interval '1 day');
  -- Every question answered, before and after one is retired (027's submit_survey() takes exactly the active ones).
  select jsonb_object_agg(id::text, 4) into all_items from public.survey_items where active;
  update public.survey_items set active = false where id = dead_item;
  select jsonb_object_agg(id::text, 4) into live_items from public.survey_items where active;

  for t in
    select * from (values
      (1, 'teacher', 'request a pairing in another school''s cycle',
          format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                   values (%L, %L, %L, %L, %L, 'pending')$f$, school, cycle_x, teacher, t2, teacher),
          'refused'),
      (2, 'teacher', 'request a pairing for myself (C3)',
          format($f$insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, requested_by, status)
                   values (%L, %L, %L, %L, %L, %L, 'pending')$f$, req, school, cycle_new, teacher, t2, teacher),
          '1 row'),
      (3, 'admin',   'pair someone from another school',
          format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                   values (%L, %L, %L, %L, %L, 'approved')$f$, school, cycle_new, t3, person_x, admin),
          'refused'),
      (4, 'admin',   'create a pairing in another school''s cycle',
          format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                   values (%L, %L, %L, %L, %L, 'approved')$f$, school, cycle_x, t2, t3, admin),
          'refused'),
      (5, 'admin',   'create a pairing of two own teachers',
          format($f$insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, requested_by, status, approved_by, approved_at)
                   values (%L, %L, %L, %L, %L, %L, 'approved', %L, now())$f$, ap, school, cycle_new, t2, t3, admin, admin),
          '1 row'),
      (6, 'admin',   'approve the teacher''s request',
          format($f$update public.pairings set status = 'approved', approved_by = %L, approved_at = now() where id = %L$f$, admin, req),
          '1 row'),
      (7, 'admin',   'swap in someone from another school',
          format($f$update public.pairings set visitor_id = %L where id = %L$f$, person_x, ap),
          'refused'),
      (8, 'admin',   'move a pairing to another school''s cycle',
          format($f$update public.pairings set cycle_id = %L where id = %L$f$, cycle_x, ap),
          'refused'),
      (9, 'teacher', 'answer a closed survey',
          format('select public.submit_survey(%L, %L, %L)', closed, public.demo_survey_code(closed), live_items),
          'error P0001: This survey is closed.'),
      (10, 'teacher', 'answer a retired question',
          format('select public.submit_survey(%L, %L, %L)', survey, public.demo_survey_code(survey), all_items),
          'error 22023: Answer every question once, from 1 to 6.'),
      (11, 'teacher', 'answer the open survey',
          format('select public.submit_survey(%L, %L, %L)', survey, public.demo_survey_code(survey), live_items),
          '1 row'),
      (12, 'teacher', 'insert an answer directly',
          format($f$insert into public.survey_responses (survey_id, school_id, item_id, respondent, raw_value, scored_value)
                   values (%L, %L, %L, gen_random_uuid(), 4, 4)$f$, survey, school, item),
          'denied')
    ) v(ord, who, label, stmt, expected)
    order by ord
  loop
    if t.who <> who_now then
      execute 'reset role';
      update public.profiles set auth_user_id = null where auth_user_id = me;
      update public.profiles set auth_user_id = me where id = case t.who when 'teacher' then teacher else admin end;
      perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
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
      raise notice 'PASS  % %: %', rpad(t.who, 8), rpad(t.label, 44), outcome;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected %)', rpad(t.who, 8), rpad(t.label, 44), outcome, t.expected;
    end if;
  end loop;

  execute 'reset role';
  if failures > 0 then raise exception '019_verify: % case(s) failed', failures; end if;
  raise notice '019_verify: all cases passed';
end $$;

rollback;
