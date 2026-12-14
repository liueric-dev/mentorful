-- Test for 030 (requirements V4, V14). Changes nothing: everything runs in one transaction that is rolled back.
--
-- Links the first auth user, inside the transaction only, in turn to the sample teacher Amelia Chen, to her
-- partner in one of her pairings, and to the sample admin; switches to the authenticated role the API uses;
-- and tries each write. Needs at least one row in auth.users. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/030_verify.sql
--
-- Prints PASS or FAIL per case and ends with an error if any case failed. Outcomes:
--   refused   a policy said no          denied    no privilege on that column or table
-- Before 030, every case that sets strategic_tag is denied (it is not in 017's column grant), so 1-4, 9 and
-- 11-13 fail. After 030 every case passes, including the app's own path (fix a draft saved without a tag, then submit it).

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  teacher   uuid;  partner uuid;  admin uuid;  school uuid;
  mine      record;            -- an approved pairing the teacher is in
  pend      uuid := gen_random_uuid();   -- a pending pairing, for the move case
  other     uuid;
  draft     uuid := gen_random_uuid();   -- the teacher's draft, saved with no tag
  done      uuid := gen_random_uuid();   -- the teacher's submitted log
  who_now   text := '';
  n int;  outcome text;  failures int := 0;  t record;
begin
  if me is null then raise exception '030_verify: no auth user; sign in to the app once first'; end if;

  select id, school_id into teacher, school from public.profiles where email = 'amelia.chen@demo.mentorful.co';
  select id into admin from public.profiles where email = 'admin@demo.mentorful.co';
  select * into mine from public.pairings
   where teacher in (host_id, visitor_id) and status = 'approved'
   order by id limit 1;
  partner := case when mine.host_id = teacher then mine.visitor_id else mine.host_id end;
  select p.id into other from public.profiles p
   where p.school_id = school and p.role = 'teacher' and p.id not in (teacher, partner)
     and not exists (select 1 from public.pairings x where x.cycle_id = mine.cycle_id
                      and p.id in (x.host_id, x.visitor_id) and teacher in (x.host_id, x.visitor_id))
   order by p.email limit 1;
  if teacher is null or admin is null or mine.id is null or other is null then
    raise exception '030_verify: sample data not found (is the seed loaded?)';
  end if;

  -- Fixtures, written as postgres (rolled back with everything else).
  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, requested_by, status)
  values (pend, school, mine.cycle_id, teacher, other, teacher, 'pending');
  insert into public.conversation_logs
    (id, school_id, cycle_id, pairing_id, host_id, visitor_id, logged_by, domain, strategic_tag, vision, status, submitted_at)
  values
    (draft, school, mine.cycle_id, mine.id, mine.host_id, mine.visitor_id, teacher, null, null, 'saved before V2', 'draft', null),
    (done,  school, mine.cycle_id, mine.id, mine.host_id, mine.visitor_id, teacher, 'CLASSROOM', 'AI Adoption', 'submitted', 'submitted', now());

  for t in
    select * from (values
      (1, 'teacher', 'give my tagless draft a tag',
          format($f$update public.conversation_logs set strategic_tag = 'Student voice' where id = %L$f$, draft),
          '1 row'),
      (2, 'teacher', 'app: edit my draft (domain, tag, text)',
          format($f$update public.conversation_logs set domain = 'PLANNING', strategic_tag = 'Feedback loops',
                      vision = 'edited', strength_noted = 's', more_frequently = 'm', less_frequently = 'l',
                      resources = 'r' where id = %L$f$, draft),
          '1 row'),
      (3, 'teacher', 'read the edited tag back',
          format($f$select 1 from public.conversation_logs where id = %L and strategic_tag = 'Feedback loops'
                      and domain = 'PLANNING'$f$, draft),
          '1 row'),
      (4, 'teacher', 'change the tag on my submitted log',
          format($f$update public.conversation_logs set strategic_tag = 'too late' where id = %L$f$, done),
          '0 rows'),
      (5, 'teacher', 'change who wrote my draft',
          format($f$update public.conversation_logs set logged_by = %L where id = %L$f$, partner, draft),
          'denied'),
      (6, 'teacher', 'change the host on my draft',
          format($f$update public.conversation_logs set host_id = %L where id = %L$f$, other, draft),
          'denied'),
      (7, 'teacher', 'move my draft to another pairing',
          format($f$update public.conversation_logs set pairing_id = %L where id = %L$f$, pend, draft),
          'denied'),
      (8, 'teacher', 'move my draft to another school',
          format($f$update public.conversation_logs set school_id = %L where id = %L$f$, school, draft),
          'denied'),
      (9, 'partner', 'partner changes my draft''s tag',
          format($f$update public.conversation_logs set strategic_tag = 'by partner' where id = %L$f$, draft),
          '0 rows'),
      (10, 'partner', 'partner still reads my draft',
          format($f$select 1 from public.conversation_logs where id = %L$f$, draft),
          '1 row'),
      (11, 'admin',   'admin changes my draft''s tag',
          format($f$update public.conversation_logs set strategic_tag = 'by admin' where id = %L$f$, draft),
          '0 rows'),
      (12, 'teacher', 'app: submit the fixed draft',
          format($f$update public.conversation_logs set status = 'submitted', submitted_at = now()
                      where id = %L and strategic_tag = 'Feedback loops'$f$, draft),
          '1 row'),
      (13, 'teacher', 'change its tag after submitting',
          format($f$update public.conversation_logs set strategic_tag = 'too late' where id = %L$f$, draft),
          '0 rows')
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
  if failures > 0 then raise exception '030_verify: % case(s) failed', failures; end if;
  raise notice '030_verify: all cases passed';
end $$;

rollback;
