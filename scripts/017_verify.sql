-- Test for 017 (requirements V8, V9). Changes nothing: everything runs in one transaction that is rolled back.
--
-- Links the first auth user, inside the transaction only, in turn to the sample teacher Amelia Chen, to her
-- partner in one of her pairings, and to the sample admin; switches to the authenticated role the API uses;
-- and tries each write. Needs at least one row in auth.users (sign in to the app once). Run as postgres:
--
--   psql "<connection string>" -X -f scripts/017_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Outcomes:
--   refused   a policy said no          denied    no privilege on that column or table
--   mismatch  the log/pairing foreign key said no
-- Before 017, cases 1, 3, 7-11 and 16 fail. After 017 every case passes, including the app's own path
-- (save a draft, edit it, submit it).

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;  partner uuid;  admin uuid;  school uuid;
  mine      record;            -- an approved pairing the teacher is in (it has a seed log)
  other     uuid;              -- a colleague the teacher is not paired with
  third     uuid;              -- another such colleague
  pend      uuid := gen_random_uuid();   -- a pending pairing: teacher with other
  cycle2    uuid := gen_random_uuid();   -- a second cycle in the same school
  new_log   uuid := gen_random_uuid();
  who_now   text := '';
  n int;  outcome text;  failures int := 0;  t record;
begin
  if me is null then raise exception '017_verify: no auth user; sign in to the app once first'; end if;

  select id, school_id into teacher, school from public.profiles where email = 'amelia.chen@demo.mentorful.co';
  select id into admin from public.profiles where email = 'admin@demo.mentorful.co';
  select * into mine from public.pairings
   where teacher in (host_id, visitor_id) and status = 'approved'
     and exists (select 1 from public.conversation_logs l where l.pairing_id = pairings.id)
   order by id limit 1;
  partner := case when mine.host_id = teacher then mine.visitor_id else mine.host_id end;
  select p.id into other from public.profiles p
   where p.school_id = school and p.role = 'teacher' and p.id not in (teacher, partner)
     and not exists (select 1 from public.pairings x where x.cycle_id = mine.cycle_id
                      and p.id in (x.host_id, x.visitor_id) and teacher in (x.host_id, x.visitor_id))
   order by p.email limit 1;
  select p.id into third from public.profiles p
   where p.school_id = school and p.role = 'teacher' and p.id not in (teacher, partner, other)
     and not exists (select 1 from public.pairings x where x.cycle_id = mine.cycle_id
                      and p.id in (x.host_id, x.visitor_id) and teacher in (x.host_id, x.visitor_id))
   order by p.email limit 1;
  if teacher is null or admin is null or mine.id is null or other is null or third is null then
    raise exception '017_verify: sample data not found (is the seed loaded?)';
  end if;

  -- Fixtures, written as postgres (rolled back with everything else).
  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, requested_by, status)
  values (pend, school, mine.cycle_id, teacher, other, teacher, 'pending');
  insert into public.cycles (id, school_id, name, status) values (cycle2, school, '017_verify cycle', 'upcoming');

  for t in
    select * from (values
      (1, 'teacher', 'log naming a colleague not in the pairing',
          format($f$insert into public.conversation_logs (school_id, cycle_id, pairing_id, host_id, visitor_id, logged_by, domain, vision, status)
                   values (%L, %L, %L, %L, %L, %L, 'CLASSROOM', 'never happened', 'draft')$f$,
                 school, mine.cycle_id, mine.id, teacher, other, teacher),
          'mismatch'),
      (2, 'teacher', 'log against a pending pairing',
          format($f$insert into public.conversation_logs (school_id, cycle_id, pairing_id, host_id, visitor_id, logged_by, domain, vision, status)
                   values (%L, %L, %L, %L, %L, %L, 'CLASSROOM', 'not approved yet', 'draft')$f$,
                 school, mine.cycle_id, pend, teacher, other, teacher),
          'refused'),
      (3, 'teacher', 'log on my pairing with another cycle',
          format($f$insert into public.conversation_logs (school_id, cycle_id, pairing_id, host_id, visitor_id, logged_by, domain, vision, status)
                   values (%L, %L, %L, %L, %L, %L, 'CLASSROOM', 'wrong cycle', 'draft')$f$,
                 school, cycle2, mine.id, mine.host_id, mine.visitor_id, teacher),
          'mismatch'),
      (4, 'teacher', 'log with no pairing',
          format($f$insert into public.conversation_logs (school_id, cycle_id, pairing_id, host_id, visitor_id, logged_by, domain, vision, status)
                   values (%L, %L, null, %L, %L, %L, 'CLASSROOM', 'no pairing', 'draft')$f$,
                 school, mine.cycle_id, mine.host_id, mine.visitor_id, teacher),
          'refused'),
      (5, 'teacher', 'app: save a draft log for my pair',
          format($f$insert into public.conversation_logs (id, school_id, cycle_id, pairing_id, host_id, visitor_id, logged_by, domain, strategic_tag, vision, status, submitted_at, is_visit_debrief)
                   values (%L, %L, %L, %L, %L, %L, %L, 'PLANNING', %L, 'test draft', 'draft', null, false)$f$,
                 new_log, school, mine.cycle_id, mine.id, mine.host_id, mine.visitor_id, teacher, mine.strategic_tag),
          '1 row'),
      (6, 'teacher', 'edit the text of my draft',
          format($f$update public.conversation_logs set vision = 'edited', resources = 'a book' where id = %L$f$, new_log),
          '1 row'),
      (7, 'teacher', 'swap the other person on my draft',
          format($f$update public.conversation_logs set %I = %L where id = %L$f$,
                 case when mine.host_id = teacher then 'visitor_id' else 'host_id' end, other, new_log),
          'denied'),
      (8, 'teacher', 'change who wrote my draft',
          format($f$update public.conversation_logs set logged_by = %L where id = %L$f$, partner, new_log),
          'denied'),
      (9, 'teacher', 'move my draft to another pairing',
          format($f$update public.conversation_logs set pairing_id = %L where id = %L$f$, pend, new_log),
          'denied'),
      (10, 'partner', 'partner edits my draft''s text',
          format($f$update public.conversation_logs set vision = 'rewritten by partner' where id = %L$f$, new_log),
          '0 rows'),
      (11, 'partner', 'partner submits my draft',
          format($f$update public.conversation_logs set status = 'submitted', submitted_at = now() where id = %L$f$, new_log),
          '0 rows'),
      (12, 'partner', 'partner reads my draft',
          format($f$select 1 from public.conversation_logs where id = %L$f$, new_log),
          '1 row'),
      (13, 'teacher', 'app: submit my draft',
          format($f$update public.conversation_logs set status = 'submitted', submitted_at = now() where id = %L$f$, new_log),
          '1 row'),
      (14, 'teacher', 'edit it after submitting',
          format($f$update public.conversation_logs set vision = 'too late' where id = %L$f$, new_log),
          '0 rows'),
      (15, 'admin',   'admin reads conversation logs',
          'select 1 from public.conversation_logs',
          '0 rows'),
      (16, 'admin',   'admin changes the people on a pairing with logs',
          format($f$update public.pairings set %I = %L where id = %L$f$,
                 case when mine.host_id = teacher then 'visitor_id' else 'host_id' end, third, mine.id),
          'mismatch')
    ) v(ord, who, label, stmt, expected)
    order by ord
  loop
    if t.who <> who_now then
      execute 'reset role';
      update public.profiles set auth_user_id = null where auth_user_id = me;
      update public.profiles set auth_user_id = me
       where id = case t.who when 'teacher' then teacher when 'partner' then partner else admin end;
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
      when foreign_key_violation then
        outcome := 'mismatch';
      when others then
        outcome := 'error ' || sqlstate || ': ' || sqlerrm;
    end;

    if outcome = t.expected then
      raise notice 'PASS  % %: %', rpad(t.who, 8), rpad(t.label, 48), outcome;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected %)', rpad(t.who, 8), rpad(t.label, 48), outcome, t.expected;
    end if;
  end loop;

  execute 'reset role';
  if failures > 0 then raise exception '017_verify: % case(s) failed', failures; end if;
  raise notice '017_verify: all cases passed';
end $$;

rollback;
