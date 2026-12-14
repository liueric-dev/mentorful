-- Test for 040 (faculty means teachers). Changes nothing: one transaction, rolled back.
--
-- Creates fixtures inside the transaction as postgres: a new, empty cycle in the sample school (so nothing depends
-- on which cycles the demo has), a lead with no login, a pending request between a teacher and that lead (written
-- past RLS, as if made before 040 or before the person was made a lead), a pending request between two teachers,
-- and an approved pairing between two teachers. Then links the first auth user to the sample teacher Amelia Chen,
-- then to the sample admin, and tries each read and write; then tries the view as anon. Needs at least one row in
-- auth.users (sign in to the app once). Run as postgres:
--
--   psql "<connection string>" -X -f scripts/040_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Before 040 the role cases error (no such
-- column) and the cases with a lead in them are accepted; after 040 every case passes. The "reject the request
-- with a lead" case pins what 040's policies do with such a pairing (REQUIREMENTS C12): the lead can't update it.
-- Since 045, set_member_role() refuses to make a lead of someone in a pending request, so the app can't reach that
-- state; the fixture sets the role directly, below the function, so the case still holds.

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;  admin uuid;  school uuid;  t2 uuid;  t3 uuid;  t4 uuid;
  teachers  int;
  lead2     uuid := gen_random_uuid();   -- a second lead, no login
  cycle_new uuid := gen_random_uuid();   -- a new, empty cycle in the sample school
  req_lead  uuid := gen_random_uuid();   -- pending: t2 hosts lead2 (written past RLS)
  req_ok    uuid := gen_random_uuid();   -- pending: t3 hosts t4
  pair_ok   uuid := gen_random_uuid();   -- approved: t4 hosts t2
  who_now   text := '';
  n int;  outcome text;  failures int := 0;  t record;
begin
  if me is null then raise exception '040_verify: no auth user; sign in to the app once first'; end if;

  select id, school_id into teacher, school from public.profiles where email = 'amelia.chen@demo.mentorful.co';
  select id into admin from public.profiles where email = 'admin@demo.mentorful.co';
  select id into t2 from public.profiles
   where school_id = school and role = 'teacher' and id <> teacher order by email collate "C" limit 1;
  select id into t3 from public.profiles
   where school_id = school and role = 'teacher' and id not in (teacher, t2) order by email collate "C" limit 1;
  select id into t4 from public.profiles
   where school_id = school and role = 'teacher' and id not in (teacher, t2, t3) order by email collate "C" limit 1;
  if teacher is null or admin is null or t2 is null or t3 is null or t4 is null then
    raise exception '040_verify: sample data not found (is the seed loaded?)';
  end if;

  -- Fixtures, as postgres.
  insert into public.profiles (id, school_id, email, first_name, last_name, role)
  values (lead2, school, 'lead2@040.verify', 'Second', 'Lead', 'admin');
  insert into public.cycles (id, school_id, name, status) values (cycle_new, school, '040_verify cycle', 'upcoming');
  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, requested_by, status) values
    (req_lead, school, cycle_new, t2, lead2, t2, 'pending'),
    (req_ok,   school, cycle_new, t3, t4, t3, 'pending');
  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, requested_by, status, approved_by, approved_at)
  values (pair_ok, school, cycle_new, t4, t2, admin, 'approved', admin, now());
  -- Read after the fixtures: the school's teachers now, whatever demo data is loaded.
  select count(*) into teachers from public.profiles where school_id = school and role = 'teacher';

  for t in
    select * from (values
      (1,  'teacher', 'view: the lead''s role',
           format($f$select 1 from public.faculty_directory where id = %L and role = 'admin'$f$, admin),   '1 row'),
      (2,  'teacher', 'view: teachers, as profiles counts them',
           $f$select 1 from public.faculty_directory where role = 'teacher'$f$,                             teachers || ' rows'),
      (3,  'teacher', 'view: a colleague''s email',          'select email from public.faculty_directory',
           'error 42703'),
      (4,  'teacher', 'request a pairing with a teacher',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                    values (%L, %L, %L, %L, %L, 'pending')$f$, school, cycle_new, teacher, t3, teacher),         '1 row'),
      (5,  'teacher', 'request a pairing hosting the lead',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                    values (%L, %L, %L, %L, %L, 'pending')$f$, school, cycle_new, teacher, admin, teacher),      'refused'),
      (6,  'teacher', 'request a pairing visiting the lead',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                    values (%L, %L, %L, %L, %L, 'pending')$f$, school, cycle_new, admin, teacher, teacher),      'refused'),
      (7,  'admin',   'request my own pairing (a lead)',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                    values (%L, %L, %L, %L, %L, 'pending')$f$, school, cycle_new, admin, t2, admin),            'refused'),
      (8,  'admin',   'create a pairing of a teacher and a lead',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status, approved_by, approved_at)
                    values (%L, %L, %L, %L, %L, 'approved', %L, now())$f$, school, cycle_new, t3, lead2, admin, admin), 'refused'),
      (9,  'admin',   'create a pairing of two leads',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status, approved_by, approved_at)
                    values (%L, %L, %L, %L, %L, 'approved', %L, now())$f$, school, cycle_new, admin, lead2, admin, admin), 'refused'),
      (10, 'admin',   'create a pairing of two teachers',
           format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status, approved_by, approved_at)
                    values (%L, %L, %L, %L, %L, 'approved', %L, now())$f$, school, cycle_new, t2, t3, admin, admin), '1 row'),
      (11, 'admin',   'approve a request with a lead in it',
           format($f$update public.pairings set status = 'approved', approved_by = %L, approved_at = now() where id = %L$f$,
                  admin, req_lead),                                                                              'refused'),
      -- C12: the state 045's set_member_role() now prevents; reached here below the function.
      (12, 'admin',   'reject a request with a lead in it (C12)',
           format($f$update public.pairings set status = 'rejected' where id = %L$f$, req_lead),                  'refused'),
      (13, 'admin',   'approve a teachers-only request',
           format($f$update public.pairings set status = 'approved', approved_by = %L, approved_at = now() where id = %L$f$,
                  admin, req_ok),                                                                                '1 row'),
      (14, 'admin',   'swap a lead into a teachers'' pairing',
           format($f$update public.pairings set visitor_id = %L where id = %L$f$, lead2, pair_ok),                'refused'),
      (15, 'admin',   'view: teachers, as profiles counts them',
           $f$select 1 from public.faculty_directory where role = 'teacher'$f$,                             teachers || ' rows'),
      (16, 'anon',    'read the view',                       'select 1 from public.faculty_directory',     'denied')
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
         where id = case t.who when 'teacher' then teacher else admin end;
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
  if failures > 0 then raise exception '040_verify: % case(s) failed', failures; end if;
  raise notice '040_verify: all cases passed (% teachers in the sample school)', teachers;
end $$;

rollback;
