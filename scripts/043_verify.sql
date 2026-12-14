-- Test for 043 (activity times and the lead's professional learning totals). Changes nothing: one transaction,
-- rolled back.
--
-- Signs in as the demo lead (Imani Ellis), the demo teacher (Priya Shah) and a second login (the one linked to
-- Amelia Chen, relinked to Jack Martin inside the transaction), so it needs `npm run demo:setup` (live) or
-- scripts/local-db.sh (local). First, as service_role, it calls reset_demo(), so the demo school is in its seed
-- state. Then:
--   * the demo's 77 times are in public, equal to the snapshot;
--   * the author writes and changes times on her own draft, and not on a submitted record (an update matches
--     nothing; an insert is refused);
--   * the partner reads the draft's times but can't write them; another teacher sees nothing of them; the lead
--     reads no times at all; anon gets nothing (table or function);
--   * the checks refuse a half-filled part, an end at or before the start, a part over 4 hours and a debrief
--     dated before its visit; exactly 4 hours, and clearing all six, are accepted;
--   * the totals, as the lead: the three demo cycles as 043's header lists them (a draft with times changes
--     nothing; a record submitted without times counts in records only); test cycles for H5's rule (the visitor
--     gets the visit and the debrief, the host the debrief only), an all-null row not counted, and P1 (4 records
--     with times hidden, 5 shown; 5 records among 4 people: hours and teachers hidden; an empty cycle);
--   * refusals: a teacher, another school's cycle, a missing cycle;
--   * a bad night (a demo time changed, one deleted, a visitor's draft with times) undone by reset_demo().
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/043_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

-- Runs one statement as a signed-in user (p_sub) or as anon (p_sub null) and returns its single text value, or
-- "refused" (42501 from a policy or the function), "denied" (no privilege) or "error <sqlstate>".
create function pg_temp.call_as(p_sub uuid, p_stmt text) returns text language plpgsql as $$
declare
  got text;
begin
  if p_sub is null then
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
  begin
    execute p_stmt into got;
  exception
    when insufficient_privilege then
      got := case when sqlerrm like 'permission denied%' then 'denied' else 'refused' end;
    when others then
      got := 'error ' || sqlstate;
  end;
  execute 'reset role';
  return got;
end $$;

-- "records / with times / hours / teachers" for a cycle, a dash for null.
create function pg_temp.totals_q(p_cycle uuid) returns text language sql immutable as $$
  select format('select format(''%%s / %%s / %%s / %%s'', j ->> ''records'', coalesce(j ->> ''with_times'', ''-''), '
                'coalesce(j ->> ''hours'', ''-''), coalesce(j ->> ''teachers'', ''-'')) '
                'from (select public.professional_learning_totals(%L) j) x', p_cycle);
$$;

-- Rows changed by an update or insert, as text.
create function pg_temp.dml(p_stmt text) returns text language sql immutable as $$
  select format('with x as (%s returning 1) select count(*)::text from x', p_stmt);
$$;

create temp table _043_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall24    constant uuid := 'd3300000-0041-4000-8000-000000000001';
  spring25  constant uuid := 'd3300000-0041-4000-8000-000000000002';
  fall25    constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  pair0101  constant uuid := 'd3300000-0000-4000-8000-000000000101';   -- Priya hosts Jack, Fall 2025, no record
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  jack      constant uuid := 'efbda83e-cb1c-5732-812a-c20bf863e375';
  amelia    constant uuid := '8e59691b-4042-584f-becc-e04ed37574bd';
  priya_rec constant uuid := 'd3300000-0041-4000-8000-000000011002';   -- Priya's own submitted record, Fall 2024
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  priya_sub uuid := (select auth_user_id from public.profiles where id = priya);
  other_sub uuid := (select auth_user_id from public.profiles where id = amelia);
  draft_a   uuid := gen_random_uuid();   -- Priya's draft, given times
  draft_b   uuid := gen_random_uuid();   -- Priya's record, submitted without times
  draft_c   uuid := gen_random_uuid();   -- Priya's draft, no times
  school_x  uuid := gen_random_uuid();
  cycle_x   uuid := gen_random_uuid();
  fx        uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  tch       uuid[];
  before    text;
  times     constant text := '(%L, ''2025-10-20'', ''09:00'', ''09:50'', ''2025-10-21'', ''15:00'', ''15:30'')';
  cols      constant text := '(log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end)';

begin
  if lead_sub is null or priya_sub is null or other_sub is null
     or not exists (select 1 from public.pairings where id = pair0101 and host_id = priya and visitor_id = jack) then
    raise exception '043_verify: demo accounts, the second login or pairing ...0101 not found (is the demo set up?)';
  end if;

  -- 0. The seed state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  insert into _043_checks (who, label, actual, expected) values
    ('postgres', 'the demo''s times: count, differing from the snapshot',
     (select count(*) from public.activity_times t join public.conversation_logs l on l.id = t.log_id
       where l.school_id = demo) || ', ' ||
     (select count(*) from ((select to_jsonb(t) from public.activity_times t
                               join public.conversation_logs l on l.id = t.log_id where l.school_id = demo
                             except select to_jsonb(b) from demo_baseline.activity_times b)
                            union all
                            (select to_jsonb(b) from demo_baseline.activity_times b
                             except select to_jsonb(t) from public.activity_times t)) x),
     '77, 0');

  -- Fixtures, as postgres: two drafts and a record submitted without times, all Priya's, on ...0101.
  insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                        domain, strategic_tag, vision, status, submitted_at)
  values (draft_a, demo, pair0101, fall25, priya, jack, priya, 'CLASSROOM', 'AI Adoption', '043_verify', 'draft', null),
         (draft_b, demo, pair0101, fall25, priya, jack, priya, 'CLASSROOM', 'AI Adoption', '043_verify', 'submitted', now()),
         (draft_c, demo, pair0101, fall25, priya, jack, priya, 'CLASSROOM', 'AI Adoption', '043_verify', 'draft', null);

  -- 1. The author, on her own draft and on submitted records.
  select to_jsonb(t)::text into before from public.activity_times t where log_id = priya_rec;
  insert into _043_checks (who, label, actual, expected) values
    ('priya', 'insert times on her draft',
     pg_temp.call_as(priya_sub, pg_temp.dml(format('insert into public.activity_times ' || cols || ' values ' || times, draft_a))), '1'),
    ('priya', 'change them',
     pg_temp.call_as(priya_sub, pg_temp.dml(format('update public.activity_times set visit_end = ''09:55'' where log_id = %L', draft_a))), '1'),
    ('priya', 'read them',
     pg_temp.call_as(priya_sub, format('select visit_end::text from public.activity_times where log_id = %L', draft_a)), '09:55:00'),
    ('priya', 'update a submitted record''s times',
     pg_temp.call_as(priya_sub, pg_temp.dml(format('update public.activity_times set visit_end = visit_start + interval ''1 hour'' where log_id = %L', priya_rec))), '0'),
    ('priya', 'insert times on a submitted record',
     pg_temp.call_as(priya_sub, pg_temp.dml(format('insert into public.activity_times ' || cols || ' values ' || times, draft_b))), 'refused');
  insert into _043_checks (who, label, actual, expected) values
    ('postgres', 'the submitted record''s times unchanged',
     ((select to_jsonb(t)::text from public.activity_times t where log_id = priya_rec) = before)::text, 'true');

  -- 2. The checks, as the author on her draft.
  insert into _043_checks (who, label, actual, expected)
  select 'priya', x.label,
         pg_temp.call_as(priya_sub, pg_temp.dml(format('update public.activity_times set %s where log_id = %L', x.assignment, draft_a))),
         x.expected
    from (values
      (1, 'a visit with no date',              'visit_date = null',                                    'error 23514'),
      (2, 'a visit with no start',             'visit_start = null',                                   'error 23514'),
      (3, 'a visit ending at its start',       'visit_end = visit_start',                              'error 23514'),
      (4, 'a visit ending before its start',   'visit_end = ''08:59''',                                'error 23514'),
      (5, 'a visit of 4 hours 1 minute',       'visit_start = ''08:00'', visit_end = ''12:01''',       'error 23514'),
      (6, 'a debrief with no end',             'debrief_end = null',                                   'error 23514'),
      (7, 'a debrief ending before its start', 'debrief_end = ''14:00''',                              'error 23514'),
      (8, 'a debrief of 4 hours 1 minute',     'debrief_start = ''08:00'', debrief_end = ''12:01''',   'error 23514'),
      (9, 'a debrief dated before its visit',  'debrief_date = ''2025-10-17''',                        'error 23514'),
      (10, 'a visit and a debrief of exactly 4 hours',
           'visit_start = ''08:00'', visit_end = ''12:00'', debrief_start = ''12:00'', debrief_end = ''16:00''', '1'),
      (11, 'a debrief on the visit''s day',    'debrief_date = visit_date',                            '1'),
      (12, 'only the visit (no debrief)',      'debrief_date = null, debrief_start = null, debrief_end = null', '1'),
      (13, 'clearing all six',                 'visit_date = null, visit_start = null, visit_end = null', '1'),
      (14, 'times again',
           'visit_date = ''2025-10-20'', visit_start = ''09:00'', visit_end = ''09:50'', '
           'debrief_date = ''2025-10-21'', debrief_start = ''15:00'', debrief_end = ''15:30''', '1')
    ) x(o, label, assignment, expected)
   order by x.o;

  -- 3. Another teacher (the second login, Amelia Chen, not in the pair), then the partner (the same login
  --    relinked to Jack), the lead and anon.
  insert into _043_checks (who, label, actual, expected) values
    ('amelia', 'read the draft''s times',
     pg_temp.call_as(other_sub, format('select count(*)::text from public.activity_times where log_id = %L', draft_a)), '0'),
    ('amelia', 'insert times on the other draft',
     pg_temp.call_as(other_sub, pg_temp.dml(format('insert into public.activity_times ' || cols || ' values ' || times, draft_c))), 'refused'),
    ('amelia', 'all times she can read (her one record''s)',
     pg_temp.call_as(other_sub, 'select count(*)::text from public.activity_times'), '1');
  update public.profiles set auth_user_id = null where id = amelia;
  update public.profiles set auth_user_id = other_sub where id = jack;
  insert into _043_checks (who, label, actual, expected) values
    ('jack', 'read the draft''s times (partner)',
     pg_temp.call_as(other_sub, format('select visit_end::text from public.activity_times where log_id = %L', draft_a)), '09:50:00'),
    ('jack', 'change them',
     pg_temp.call_as(other_sub, pg_temp.dml(format('update public.activity_times set visit_end = ''10:00'' where log_id = %L', draft_a))), '0'),
    ('jack', 'insert times on the other draft',
     pg_temp.call_as(other_sub, pg_temp.dml(format('insert into public.activity_times ' || cols || ' values ' || times, draft_c))), 'refused'),
    ('lead', 'all times she can read',
     pg_temp.call_as(lead_sub, 'select count(*)::text from public.activity_times'), '0'),
    ('anon', 'read times',
     pg_temp.call_as(null, 'select count(*)::text from public.activity_times'), 'denied'),
    ('anon', 'insert times',
     pg_temp.call_as(null, pg_temp.dml(format('insert into public.activity_times ' || cols || ' values ' || times, draft_c))), 'denied'),
    ('anon', 'the totals',
     pg_temp.call_as(null, pg_temp.totals_q(fall25)), 'denied');
  update public.profiles set auth_user_id = null where id = jack;
  update public.profiles set auth_user_id = other_sub where id = amelia;

  -- 4. The totals, as the lead. Fall 2025 has Priya's draft with times (not counted) and her record submitted
  --    without times (in records only).
  insert into _043_checks (who, label, actual, expected) values
    ('lead', 'Fall 2024',   pg_temp.call_as(lead_sub, pg_temp.totals_q(fall24)),   '18 / 18 / 34.8 / 28'),
    ('lead', 'Spring 2025', pg_temp.call_as(lead_sub, pg_temp.totals_q(spring25)), '26 / 26 / 49.9 / 40'),
    ('lead', 'Fall 2025, with a draft and a record without times',
     pg_temp.call_as(lead_sub, pg_temp.totals_q(fall25)), '34 / 33 / 64.8 / 51');

  -- Test cycles in the demo school (gone with the reset below), between ten of its teachers.
  select array_agg(id order by id::text collate "C") into tch
    from (select id from public.profiles where school_id = demo and role = 'teacher'
           order by id::text collate "C" limit 10) t;
  insert into public.cycles (id, school_id, name, status)
  select fx[k], demo, '043_verify cycle ' || k, 'complete' from generate_series(1, 4) k;

  -- fx[1]: records host -> visitor, each a 60-minute visit and a 30-minute debrief (the visitor 90, the host 30).
  --   T1->T2, T3->T4, T5->T6, T2->T3 first (4 records: hidden), then T4->T5 (5: 6 people, 600 minutes = 10.0),
  --   then T6->T1 with an all-null row (not "with times").
  -- fx[2]: 5 records among 4 people (T1->T2, T2->T3, T3->T4, T4->T1, T1->T3): teachers 4, so hours and teachers
  --   hidden.
  -- fx[3]: 5 records with the visit only (50 minutes): only the visitors are credited, 250 minutes = 4.2 hours.
  --   T1->T2, T3->T4, T5->T6, T7->T8, T9->T10.
  -- fx[4]: no records.
  create temp table _043_fx (cyc int, k int, host int, visitor int, part text) on commit drop;
  insert into _043_fx values
    (1, 1, 1, 2, 'both'), (1, 2, 3, 4, 'both'), (1, 3, 5, 6, 'both'), (1, 4, 2, 3, 'both'),
    (2, 1, 1, 2, 'both'), (2, 2, 2, 3, 'both'), (2, 3, 3, 4, 'both'), (2, 4, 4, 1, 'both'), (2, 5, 1, 3, 'both'),
    (3, 1, 1, 2, 'visit'), (3, 2, 3, 4, 'visit'), (3, 3, 5, 6, 'visit'), (3, 4, 7, 8, 'visit'), (3, 5, 9, 10, 'visit');

  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, domain)
  select md5(f.cyc || '/' || f.k || '/1')::uuid, demo, fx[f.cyc], tch[f.host], tch[f.visitor], 'approved', 'CLASSROOM'
    from _043_fx f;
  insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                        domain, status, submitted_at)
  select md5('log/' || f.cyc || '/' || f.k)::uuid, demo, md5(f.cyc || '/' || f.k || '/1')::uuid, fx[f.cyc],
         tch[f.host], tch[f.visitor], tch[f.visitor], 'CLASSROOM', 'submitted', now()
    from _043_fx f;
  insert into public.activity_times (log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end)
  select md5('log/' || f.cyc || '/' || f.k)::uuid, '2025-10-06',
         '09:00', case when f.part = 'both' then time '10:00' else time '09:50' end,
         case when f.part = 'both' then date '2025-10-07' end,
         case when f.part = 'both' then time '15:00' end, case when f.part = 'both' then time '15:30' end
    from _043_fx f;

  insert into _043_checks (who, label, actual, expected) values
    ('lead', '4 records with times: hidden',  pg_temp.call_as(lead_sub, pg_temp.totals_q(fx[1])), '4 / - / - / -'),
    ('lead', '5 records among 4 people',      pg_temp.call_as(lead_sub, pg_temp.totals_q(fx[2])), '5 / 5 / - / -'),
    ('lead', 'the visit only: visitors only', pg_temp.call_as(lead_sub, pg_temp.totals_q(fx[3])), '5 / 5 / 4.2 / 5'),
    ('lead', 'no records',                    pg_temp.call_as(lead_sub, pg_temp.totals_q(fx[4])), '0 / - / - / -');

  insert into _043_fx values (1, 5, 4, 5, 'both'), (1, 6, 6, 1, 'none');
  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, domain)
  select md5(f.cyc || '/' || f.k || '/1')::uuid, demo, fx[f.cyc], tch[f.host], tch[f.visitor], 'approved', 'CLASSROOM'
    from _043_fx f where f.cyc = 1 and f.k in (5, 6);
  insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                        domain, status, submitted_at)
  select md5('log/' || f.cyc || '/' || f.k)::uuid, demo, md5(f.cyc || '/' || f.k || '/1')::uuid, fx[f.cyc],
         tch[f.host], tch[f.visitor], tch[f.visitor], 'CLASSROOM', 'submitted', now()
    from _043_fx f where f.cyc = 1 and f.k in (5, 6);
  insert into public.activity_times (log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end)
  values (md5('log/1/5')::uuid, '2025-10-06', '09:00', '10:00', '2025-10-07', '15:00', '15:30'),
         (md5('log/1/6')::uuid, null, null, null, null, null, null);
  insert into _043_checks (who, label, actual, expected) values
    ('lead', '5 with times (H5: 600 minutes), 1 all-null row',
     pg_temp.call_as(lead_sub, pg_temp.totals_q(fx[1])), '6 / 5 / 10.0 / 6');

  -- 5. Refusals.
  insert into public.schools (id, name) values (school_x, '043_verify other school');
  insert into public.cycles (id, school_id, name, status) values (cycle_x, school_x, '043_verify other cycle', 'active');
  insert into _043_checks (who, label, actual, expected) values
    ('priya', 'the totals (a teacher)',      pg_temp.call_as(priya_sub, pg_temp.totals_q(fall25)), 'refused'),
    ('lead',  'another school''s cycle',     pg_temp.call_as(lead_sub, pg_temp.totals_q(cycle_x)), 'refused'),
    ('lead',  'a cycle that does not exist', pg_temp.call_as(lead_sub, pg_temp.totals_q(gen_random_uuid())), 'refused');

  -- 6. A bad night: a demo time changed and one deleted (as postgres; nobody else can), and Priya's draft with
  --    times. reset_demo() puts the snapshot's times back and the draft goes with its times.
  update public.activity_times set visit_end = visit_end + interval '5 minutes'
   where log_id = (select log_id from demo_baseline.activity_times order by log_id::text collate "C" limit 1);
  delete from public.activity_times
   where log_id = (select log_id from demo_baseline.activity_times order by log_id::text collate "C" desc limit 1);
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';
  insert into _043_checks (who, label, actual, expected) values
    ('reset', 'the demo''s times: count, differing from the snapshot',
     (select count(*) from public.activity_times t join public.conversation_logs l on l.id = t.log_id
       where l.school_id = demo) || ', ' ||
     (select count(*) from ((select to_jsonb(t) from public.activity_times t
                               join public.conversation_logs l on l.id = t.log_id where l.school_id = demo
                             except select to_jsonb(b) from demo_baseline.activity_times b)
                            union all
                            (select to_jsonb(b) from demo_baseline.activity_times b
                             except select to_jsonb(t) from public.activity_times t)) x),
     '77, 0'),
    ('reset', 'Priya''s draft and its times gone',
     (select count(*) from public.conversation_logs where id = draft_a) || ', ' ||
     (select count(*) from public.activity_times where log_id = draft_a), '0, 0'),
    ('reset', 'the totals as listed again',
     pg_temp.call_as(lead_sub, pg_temp.totals_q(fall24)) || ' | ' || pg_temp.call_as(lead_sub, pg_temp.totals_q(spring25))
       || ' | ' || pg_temp.call_as(lead_sub, pg_temp.totals_q(fall25)),
     '18 / 18 / 34.8 / 28 | 26 / 26 / 49.9 / 40 | 33 / 33 / 64.8 / 51');
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';
  insert into _043_checks (who, label, actual, expected) values
    ('reset', 'a second run: still the snapshot''s',
     (select count(*) from ((select to_jsonb(t) from public.activity_times t
                               join public.conversation_logs l on l.id = t.log_id where l.school_id = demo
                             except select to_jsonb(b) from demo_baseline.activity_times b)
                            union all
                            (select to_jsonb(b) from demo_baseline.activity_times b
                             except select to_jsonb(t) from public.activity_times t)) x)::text,
     '0');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _043_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 52), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 52), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '043_verify: % check(s) failed', failures;
  end if;
  raise notice '043_verify: all checks passed';
end $$;

rollback;
