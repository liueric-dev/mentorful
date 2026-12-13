-- Test for 016. Changes nothing: everything runs in one transaction that is rolled back.
--
-- Links the first auth user to the sample teacher Amelia Chen, then to the sample admin Morgan Reyes
-- (inside the transaction only), switches to the authenticated role the API uses, and tries each write.
-- Needs at least one row in auth.users (sign in to the app once). Run as the postgres user:
--
--   psql "<connection string>" -X -f scripts/016_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Before 016 the forged-log
-- and forged-pairing cases fail; after 016 every case passes. The app's own writes (a draft log, then
-- submitting it) and the admin's approval must pass both before and after.

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;  admin uuid;  school uuid;  cycle uuid;
  mine      record;            -- a pairing the teacher is in
  theirs    record;            -- a pairing the teacher is not in
  partner   uuid;              -- a colleague the teacher is not yet paired with
  stranger  uuid;              -- another colleague, for a pairing between two other people
  new_log   uuid := gen_random_uuid();
  new_pair  uuid := gen_random_uuid();
  who_now   text := '';
  n int;  outcome text;  failures int := 0;  t record;
begin
  if me is null then raise exception '016_verify: no auth user; sign in to the app once first'; end if;

  select id, school_id into teacher, school from public.profiles where email = 'amelia.chen@demo.mentorful.co';
  select id into admin from public.profiles where email = 'admin@demo.mentorful.co';
  select * into mine   from public.pairings where teacher in (host_id, visitor_id) limit 1;
  select * into theirs from public.pairings where teacher not in (host_id, visitor_id) limit 1;
  cycle := mine.cycle_id;
  select p.id into partner from public.profiles p
   where p.school_id = school and p.role = 'teacher' and p.id <> teacher
     and not exists (select 1 from public.pairings x where x.cycle_id = cycle and p.id in (x.host_id, x.visitor_id) and teacher in (x.host_id, x.visitor_id))
   order by p.email limit 1;
  select p.id into stranger from public.profiles p
   where p.school_id = school and p.role = 'teacher' and p.id not in (teacher, partner)
     and not exists (select 1 from public.pairings x where x.cycle_id = cycle and x.host_id = partner and x.visitor_id = p.id)
   order by p.email limit 1;
  if teacher is null or admin is null or mine.id is null or theirs.id is null or partner is null or stranger is null then
    raise exception '016_verify: sample data not found (is the seed loaded?)';
  end if;

  for t in
    select * from (values
      (1, 'teacher', 'forge a submitted log for another pair',
          format($f$insert into public.conversation_logs (school_id, cycle_id, pairing_id, host_id, visitor_id, logged_by, domain, vision, status, submitted_at)
                   values (%L, %L, %L, %L, %L, %L, 'CLASSROOM', 'forged', 'submitted', now())$f$,
                 school, theirs.cycle_id, theirs.id, theirs.host_id, theirs.visitor_id, theirs.host_id),
          'refused'),
      (2, 'teacher', 'insert my own log already submitted',
          format($f$insert into public.conversation_logs (school_id, cycle_id, pairing_id, host_id, visitor_id, logged_by, domain, vision, status, submitted_at)
                   values (%L, %L, %L, %L, %L, %L, 'CLASSROOM', 'skip the draft', 'submitted', now())$f$,
                 school, mine.cycle_id, mine.id, mine.host_id, mine.visitor_id, teacher),
          'refused'),
      (3, 'teacher', 'app: save a draft log for my pair',
          format($f$insert into public.conversation_logs (id, school_id, cycle_id, pairing_id, host_id, visitor_id, logged_by, domain, vision, status, submitted_at, is_visit_debrief)
                   values (%L, %L, %L, %L, %L, %L, %L, 'PLANNING', 'test draft', 'draft', null, false)$f$,
                 new_log, school, mine.cycle_id, mine.id, mine.host_id, mine.visitor_id, teacher),
          '1 row'),
      (4, 'teacher', 'app: submit that draft',
          format($f$update public.conversation_logs set status = 'submitted', submitted_at = now() where id = %L$f$, new_log),
          '1 row'),
      (5, 'teacher', 'forge an approved pairing of two others',
          format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                   values (%L, %L, %L, %L, %L, 'approved')$f$, school, cycle, partner, stranger, teacher),
          'refused'),
      (6, 'teacher', 'insert my own pairing pre-approved',
          format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id, requested_by, status)
                   values (%L, %L, %L, %L, %L, 'approved')$f$, school, cycle, partner, teacher, teacher),
          'refused'),
      (7, 'teacher', 'request a pairing for myself (C3)',
          format($f$insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, requested_by, status)
                   values (%L, %L, %L, %L, %L, %L, 'pending')$f$, new_pair, school, cycle, teacher, partner, teacher),
          '1 row'),
      (8, 'teacher', 'approve my own request',
          format($f$update public.pairings set status = 'approved' where id = %L$f$, new_pair),
          '0 rows'),
      (9, 'admin',   'admin approves the request',
          format($f$update public.pairings set status = 'approved', approved_by = %L, approved_at = now() where id = %L$f$, admin, new_pair),
          '1 row'),
      (10, 'admin',  'admin reads conversation logs',
          'select 1 from public.conversation_logs',
          '0 rows')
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
      raise notice 'PASS  % %: %', rpad(t.who, 8), rpad(t.label, 40), outcome;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected %)', rpad(t.who, 8), rpad(t.label, 40), outcome, t.expected;
    end if;
  end loop;

  execute 'reset role';
  if failures > 0 then raise exception '016_verify: % case(s) failed', failures; end if;
  raise notice '016_verify: all cases passed';
end $$;

rollback;
