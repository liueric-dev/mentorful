-- Test for 031 (colleagues read faculty_directory). Changes nothing: one transaction, rolled back.
--
-- Creates fixtures inside the transaction (a second school with a teacher, a new cycle in the sample school, a
-- profile with no school), links the first auth user to the sample teacher Amelia Chen, then to the sample admin,
-- then to the school-less profile, and tries each read and write; then tries the same as anon. Needs at least one
-- row in auth.users (sign in to the app once). Run as postgres:
--
--   psql "<connection string>" -X -f scripts/031_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Before 031, the "table: a colleague"
-- cases return a row and the view cases error (no such view); after 031 every case passes, including the normal
-- pairing request and the admin's pairing write, which count people through the view. Passes after 040 too (040
-- adds `role` to the view; 040_verify tests it).

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;  admin uuid;  school uuid;  colleague uuid;  t2 uuid;  t3 uuid;
  headcount int;
  school_x  uuid := gen_random_uuid();   -- another school
  person_x  uuid := gen_random_uuid();   -- its teacher
  loner     uuid := gen_random_uuid();   -- a profile with no school
  cycle_new uuid := gen_random_uuid();   -- a new, empty cycle in the sample school
  who_now   text := '';
  n int;  outcome text;  failures int := 0;  t record;
begin
  if me is null then raise exception '031_verify: no auth user; sign in to the app once first'; end if;

  select id, school_id into teacher, school from public.profiles where email = 'amelia.chen@demo.mentorful.co';
  select id into admin from public.profiles where email = 'admin@demo.mentorful.co';
  select id into colleague from public.profiles where school_id = school and id not in (teacher, admin) order by email limit 1;
  select id into t2 from public.profiles where school_id = school and role = 'teacher' and id <> teacher order by email limit 1;
  select id into t3 from public.profiles where school_id = school and role = 'teacher' and id not in (teacher, t2) order by email limit 1;
  select count(*) into headcount from public.profiles where school_id = school;
  if teacher is null or admin is null or colleague is null or t2 is null or t3 is null then
    raise exception '031_verify: sample data not found (is the seed loaded?)';
  end if;

  -- Fixtures, as postgres.
  insert into public.schools  (id, name) values (school_x, '031_verify other school');
  insert into public.profiles (id, school_id, email, first_name, role) values (person_x, school_x, 'x@031.verify', 'X', 'teacher');
  insert into public.profiles (id, school_id, email, first_name, role) values (loner, null, 'loner@031.verify', 'Loner', 'teacher');
  insert into public.cycles   (id, school_id, name, status) values (cycle_new, school, '031_verify new cycle', 'upcoming');

  for t in
    select * from (values
      (1,  'teacher', 'view: my school''s faculty',          'select 1 from public.faculty_directory',
           headcount || ' rows'),
      (2,  'teacher', 'view: a colleague by id',
           format('select first_name, department, teaching_style, archetype_id, strength_tags from public.faculty_directory where id = %L', colleague),
           '1 row'),
      (3,  'teacher', 'view: another school''s teacher',
           format('select 1 from public.faculty_directory where id = %L', person_x),                      '0 rows'),
      (4,  'teacher', 'view: a colleague''s email',          'select email from public.faculty_directory',
           'error 42703'),
      (5,  'teacher', 'view: a colleague''s inspiration',    'select inspiration from public.faculty_directory',
           'error 42703'),
      (6,  'teacher', 'view: a colleague''s years teaching', 'select years_teaching from public.faculty_directory',
           'error 42703'),
      (7,  'teacher', 'table: every row I can read',         'select 1 from public.profiles',              '1 row'),
      (8,  'teacher', 'table: my own row, every column',
           format('select email, inspiration, role from public.profiles where id = %L', teacher),        '1 row'),
      (9,  'teacher', 'table: a colleague',
           format('select email from public.profiles where id = %L', colleague),                         '0 rows'),
      (10, 'teacher', 'table: another school''s teacher',
           format('select 1 from public.profiles where id = %L', person_x),                              '0 rows'),
      (11, 'teacher', 'rename a colleague through the view',
           format('update public.faculty_directory set first_name = %L where id = %L', 'Hacked', colleague), 'denied'),
      (12, 'teacher', 'add a row through the view',
           format($f$insert into public.faculty_directory (id, school_id, first_name) values (gen_random_uuid(), %L, 'X')$f$, school),
           'denied'),
      (13, 'teacher', 'delete a colleague through the view',
           format('delete from public.faculty_directory where id = %L', colleague),                       'denied'),
      (14, 'teacher', 'request a pairing for myself (C3)',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                    values (%L, %L, %L, %L, %L, 'pending')$f$, school, cycle_new, teacher, t2, teacher),        '1 row'),
      (15, 'teacher', 'request a pairing with another school',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                    values (%L, %L, %L, %L, %L, 'pending')$f$, school, cycle_new, teacher, person_x, teacher),  'refused'),
      (16, 'admin',   'view: my school''s faculty',          'select 1 from public.faculty_directory',
           headcount || ' rows'),
      (17, 'admin',   'view: another school''s teacher',
           format('select 1 from public.faculty_directory where id = %L', person_x),                      '0 rows'),
      (18, 'admin',   'table: every row I can read',         'select 1 from public.profiles',              '1 row'),
      (19, 'admin',   'table: a colleague',
           format('select email from public.profiles where id = %L', colleague),                         '0 rows'),
      (20, 'admin',   'create a pairing of two own teachers',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status, approved_by, approved_at)
                    values (%L, %L, %L, %L, %L, 'approved', %L, now())$f$, school, cycle_new, t3, t2, admin, admin), '1 row'),
      (21, 'admin',   'pair someone from another school',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                    values (%L, %L, %L, %L, %L, 'approved')$f$, school, cycle_new, t3, person_x, admin),        'refused'),
      (22, 'admin',   'approve a teacher''s request',
           format($f$update public.pairings set status = 'approved', approved_by = %L, approved_at = now()
                    where cycle_id = %L and requested_by = %L$f$, admin, cycle_new, teacher),                    '1 row'),
      (23, 'loner',   'view: no school, nobody',             'select 1 from public.faculty_directory',     '0 rows'),
      (24, 'loner',   'table: my own row still',             'select 1 from public.profiles',              '1 row'),
      (25, 'anon',    'read the view',                       'select 1 from public.faculty_directory',     'denied'),
      (26, 'anon',    'read profiles',                       'select 1 from public.profiles',              'denied')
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
        update public.profiles set auth_user_id = me
         where id = case t.who when 'teacher' then teacher when 'admin' then admin else loner end;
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
      when undefined_column then
        outcome := 'error 42703';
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
  if failures > 0 then raise exception '031_verify: % case(s) failed', failures; end if;
  raise notice '031_verify: all cases passed (% colleagues visible in the sample school)', headcount;
end $$;

rollback;
