-- Test for 048 (visit_pace(); completion_totals().taking_part; professional_learning_totals()'s complement rule).
-- Changes nothing: one transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids, so
-- it needs `npm run demo:setup` (live) or scripts/local-db.sh (local). First, as service_role and inside the
-- rolled-back transaction, it calls reset_demo(), so the demo school is in its seed state.
--
--   1. The demo, as the lead:
--      * visit_pace() for each cycle: pairs and visits (18/18, 26/26, 34/33), and steps equal to the same rule
--        worked out here from the records (read at run time, so it passes before and after 050 moves Fall 2025's
--        dates);
--      * taking_part 28 / 40 / 51 for Fall 2024, Spring 2025 and Fall 2025, nothing hidden;
--      * professional_learning_totals() as 043 left it, with "hidden" {}: 18 / 34.8 / 28, 26 / 49.9 / 40, 33 /
--        64.8 / 51 (records / hours / teachers).
--   2. A made-up school (the lead's profile moved there, rolled back), 9 teachers, one cycle:
--      * visit_pace() with fixed dates: 3 visits in the week of Sep 1, 3 of Sep 8 (6: step 5), 4 of Sep 22 (10:
--        step 10), 2 of Oct 6 (12: no step); one pairing with two records is dated by the earlier; one approved
--        pairing with no record counts in pairs only; a pending pairing and a draft count nowhere. So 13 pairs, 12
--        visits, steps 5 (2025-09-08) and 10 (2025-09-22).
--      * 6 of the 9 teachers took part, all with times: taking_part null, "most" (3 left out); the same for
--        professional_learning_totals().teachers ("most"; hours shown: 12 timed records of 105 teacher-minutes).
--      * a second cycle where 4 took part: taking_part "few", and teachers "few" with hours "few".
--   3. Refusals: visit_pace() as a teacher, as anon, for another school's cycle and for a missing one.
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/048_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

-- Runs one statement as a signed-in user (p_sub) or as anon (p_sub null) and returns its single text value, or
-- "refused" (42501 raised by the function), "denied" (no privilege) or the error.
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

-- "visits of pairs: n week, n week, ..." from visit_pace()'s answer.
create function pg_temp.pace_line(j jsonb) returns text language sql immutable as $$
  select format('%s of %s: ', j ->> 'visits', j ->> 'pairs')
         || coalesce((select string_agg(format('%s %s', s ->> 'visits', s ->> 'week'), ', ' order by o)
                        from jsonb_array_elements(j -> 'steps') with ordinality x(s, o)), 'none')
$$;

-- The same line worked out here from the records, as postgres (the rule in 048's header).
create function pg_temp.pace_expected(p_cycle uuid) returns text language sql stable as $$
  with pairs as (
    select id from public.pairings where cycle_id = p_cycle and status = 'approved'
  ),
  visits as (
    select p.id, min(coalesce(l.submitted_at, l.created_at)) as first_at
      from pairs p join public.conversation_logs l on l.pairing_id = p.id and l.status = 'submitted'
     group by p.id
  ),
  weekly as (
    select (date_trunc('week', first_at at time zone 'UTC'))::date as week, count(*) as n from visits group by 1
  ),
  running as (
    select week, (sum(n) over (order by week))::int / 5 * 5 as f from weekly
  ),
  steps as (
    select week, f, coalesce(lag(f) over (order by week), 0) as before from running
  )
  select format('%s of %s: ', (select count(*) from visits), (select count(*) from pairs))
         || coalesce((select string_agg(format('%s %s', f, week), ', ' order by week) from steps where f <> before),
                     'none')
$$;

-- "taking_part (reason)" and "teachers (reason) / hours (reason)".
create function pg_temp.taking(j jsonb) returns text language sql immutable as $$
  select coalesce(j ->> 'taking_part', j -> 'hidden' ->> 'taking_part', '?')
$$;
create function pg_temp.learning(j jsonb) returns text language sql immutable as $$
  select format('%s / %s / %s / %s; hidden %s', j ->> 'records', coalesce(j ->> 'hours', j -> 'hidden' ->> 'hours', '?'),
                coalesce(j ->> 'teachers', j -> 'hidden' ->> 'teachers', '?'),
                coalesce(j ->> 'with_times', j -> 'hidden' ->> 'with_times', '?'), j ->> 'hidden')
$$;

-- The helpers above format the result inside the caller's statement; new functions are closed by default (018).
grant execute on function pg_temp.pace_line(jsonb), pg_temp.taking(jsonb), pg_temp.learning(jsonb)
  to authenticated, anon;

create temp table _048_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall24    constant uuid := 'd3300000-0041-4000-8000-000000000001';
  spring25  constant uuid := 'd3300000-0041-4000-8000-000000000002';
  fall25    constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  teach_sub uuid := (select auth_user_id from public.profiles where id = priya);
  school_x  uuid := gen_random_uuid();
  cycle_x   uuid := gen_random_uuid();
  cycle_y   uuid := gen_random_uuid();
  t         uuid[];
  pace_q    constant text := 'select pg_temp.pace_line(public.visit_pace(%L))';
  take_q    constant text := 'select pg_temp.taking(public.completion_totals(%L))';
  hid_q     constant text := 'select public.completion_totals(%L) ->> ''hidden''';
  learn_q   constant text := 'select pg_temp.learning(public.professional_learning_totals(%L))';
  c         record;
  i         int;
  pr        uuid;
begin
  if lead_sub is null or teach_sub is null or to_regprocedure('public.visit_pace(uuid)') is null then
    raise exception '048_verify: demo accounts or visit_pace() not found (apply 048; is the demo set up?)';
  end if;

  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  -- 1. The demo.
  for c in select * from (values (1, 'Fall 2024', fall24, '18 of 18', '28', '18 / 34.8 / 28 / 18; hidden {}'),
                                 (2, 'Spring 2025', spring25, '26 of 26', '40', '26 / 49.9 / 40 / 26; hidden {}'),
                                 (3, 'Fall 2025', fall25, '33 of 34', '51', '33 / 64.8 / 51 / 33; hidden {}'))
                           v(ord, name, id, counts, taking, learning) order by ord loop
    insert into _048_checks (who, label, actual, expected) values
      ('lead', c.name || ': pace', pg_temp.call_as(lead_sub, format(pace_q, c.id)), pg_temp.pace_expected(c.id)),
      ('lead', c.name || ': visits of pairs', split_part(pg_temp.call_as(lead_sub, format(pace_q, c.id)), ':', 1),
       c.counts),
      ('lead', c.name || ': taking_part', pg_temp.call_as(lead_sub, format(take_q, c.id)), c.taking),
      ('lead', c.name || ': hidden', pg_temp.call_as(lead_sub, format(hid_q, c.id)), '{}'),
      ('lead', c.name || ': professional learning', pg_temp.call_as(lead_sub, format(learn_q, c.id)), c.learning);
  end loop;
  insert into _048_checks (who, label, actual, expected) values
    ('lead', 'Fall 2025: steps rise in fives',
     pg_temp.call_as(lead_sub, format('select (select bool_and((s ->> ''visits'')::int %% 5 = 0) '
                                      'from jsonb_array_elements(public.visit_pace(%L) -> ''steps'') s)::text', fall25)),
     'true');

  -- 2. A made-up school, with the lead as its admin (rolled back).
  insert into public.schools (id, name) values (school_x, '048_verify school');
  insert into public.cycles (id, school_id, name, status, starts_at, ends_at)
  values (cycle_x, school_x, '048_verify cycle', 'active', '2025-09-01', '2025-12-20'),
         (cycle_y, school_x, '048_verify second cycle', 'complete', '2025-01-06', '2025-05-30');
  update public.profiles set school_id = school_x where id = lead;
  t := array(select gen_random_uuid() from generate_series(1, 9));
  insert into public.profiles (id, school_id, email, first_name, last_name, role, department)
  select t[g], school_x, format('t%s@048.verify', g), 'T' || g, 'Teacher', 'teacher', 'Dept'
    from generate_series(1, 9) g;

  -- cycle_x: 13 approved pairings among T1-T6 (a ring of 6 and its reverse, and one more), 12 with records.
  --   k 1-3 week of Sep 1, k 4-6 Sep 8, k 7-10 Sep 22, k 11-12 Oct 6, k 13 no record.
  for i in 1 .. 13 loop
    pr := md5('048/x/' || i)::uuid;
    insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, approved_at)
    values (pr, school_x, cycle_x,
            case when i <= 6 then t[i] when i <= 12 then t[(i - 6) % 6 + 1] else t[1] end,
            case when i <= 6 then t[i % 6 + 1] when i <= 12 then t[i - 6] else t[3] end,
            'approved', now());
    if i <= 12 then
      insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                            domain, status, submitted_at)
      select md5('048/log/' || i)::uuid, school_x, pr, cycle_x, p.host_id, p.visitor_id, p.visitor_id, 'CLASSROOM',
             'submitted',
             case when i <= 3 then timestamptz '2025-09-03 16:00+00' when i <= 6 then timestamptz '2025-09-10 16:00+00'
                  when i <= 10 then timestamptz '2025-09-24 16:00+00' else timestamptz '2025-10-08 16:00+00' end
        from public.pairings p where p.id = pr;
      insert into public.activity_times (log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start,
                                         debrief_end)
      values (md5('048/log/' || i)::uuid, '2025-09-02', '09:00', '09:45', '2025-09-02', '10:00', '10:30');
    end if;
  end loop;
  -- A later second record on pairing 1 (does not move its date), a draft and a pending pairing (count nowhere).
  insert into public.conversation_logs (school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by, domain,
                                        status, submitted_at)
  select school_x, id, cycle_x, host_id, visitor_id, host_id, 'CLASSROOM', 'submitted', '2025-11-20 16:00+00'
    from public.pairings where id = md5('048/x/1')::uuid;
  insert into public.conversation_logs (school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by, domain, status)
  select school_x, id, cycle_x, host_id, visitor_id, visitor_id, 'CLASSROOM', 'draft'
    from public.pairings where id = md5('048/x/13')::uuid;
  insert into public.pairings (school_id, cycle_id, host_id, visitor_id, status)
  values (school_x, cycle_x, t[7], t[8], 'pending');

  -- cycle_y: 4 teachers take part (T1-T4: 1>2, 2>3, 3>4, 4>1, 1>3), with times: 5 records.
  for i in 1 .. 5 loop
    pr := md5('048/y/' || i)::uuid;
    insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, approved_at)
    values (pr, school_x, cycle_y, t[(array[1, 2, 3, 4, 1])[i]], t[(array[2, 3, 4, 1, 3])[i]], 'approved', now());
    insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                          domain, status, submitted_at)
    select md5('048/ylog/' || i)::uuid, school_x, pr, cycle_y, p.host_id, p.visitor_id, p.visitor_id, 'CLASSROOM',
           'submitted', timestamptz '2025-03-05 16:00+00'
      from public.pairings p where p.id = pr;
    insert into public.activity_times (log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start,
                                       debrief_end)
    values (md5('048/ylog/' || i)::uuid, '2025-03-03', '09:00', '09:45', '2025-03-03', '10:00', '10:30');
  end loop;

  insert into _048_checks (who, label, actual, expected) values
    ('lead', 'made up: pace', pg_temp.call_as(lead_sub, format(pace_q, cycle_x)),
     '12 of 13: 5 2025-09-08, 10 2025-09-22'),
    ('lead', 'made up: taking_part, 6 of 9', pg_temp.call_as(lead_sub, format(take_q, cycle_x)), 'most'),
    ('lead', 'made up: hidden', pg_temp.call_as(lead_sub, format(hid_q, cycle_x)),
     (select (jsonb_build_object('hosted', 'most', 'visited', 'most', 'debrief', 'most', 'complete', 'most',
                                 'taking_part', 'most'))::text)),
    ('lead', 'made up: professional learning, 6 of 9 credited', pg_temp.call_as(lead_sub, format(learn_q, cycle_x)),
     '13 / 21.0 / most / 12; hidden {"teachers": "most"}'),
    ('lead', 'second cycle: taking_part, 4 of 9', pg_temp.call_as(lead_sub, format(take_q, cycle_y)), 'few'),
    ('lead', 'second cycle: professional learning, 4 credited', pg_temp.call_as(lead_sub, format(learn_q, cycle_y)),
     '5 / few / few / 5; hidden {"hours": "few", "teachers": "few"}');

  -- 3. Refusals (the lead is now the made-up school's admin).
  insert into _048_checks (who, label, actual, expected) values
    ('x-admin', 'demo cycle (another school''s)', pg_temp.call_as(lead_sub, format(pace_q, fall25)), 'refused'),
    ('lead',    'a cycle that does not exist', pg_temp.call_as(lead_sub, format(pace_q, gen_random_uuid())), 'refused');
  update public.profiles set school_id = demo where id = lead;
  insert into _048_checks (who, label, actual, expected) values
    ('teacher', 'visit_pace, demo cycle', pg_temp.call_as(teach_sub, format(pace_q, fall25)), 'refused'),
    ('anon',    'visit_pace, demo cycle', pg_temp.call_as(null, format(pace_q, fall25)), 'denied');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _048_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 48), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 48), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '048_verify: % check(s) failed', failures;
  end if;
  raise notice '048_verify: all checks passed';
end $$;

rollback;
