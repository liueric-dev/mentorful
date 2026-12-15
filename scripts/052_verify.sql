-- Test for 052 (each ended cycle keeps its teacher count, D13; task 49). Changes nothing: one transaction, rolled
-- back. Runs against live (read only in effect) or scripts/local-db.sh (local). First, as service_role, it calls
-- reset_demo(), so the demo school is in its seed state with its three frozen counts. Then:
--   * as Imani Ellis (the demo lead): the demo's three cycles read teachers 57 with teachers_frozen true, and
--     taking_part 28 / 40 / 51 (Fall 2024, Spring 2025, Fall 2025);
--   * three teacher roster rows added (as add_to_roster would): an ended cycle still reads 57; a running cycle
--     (dated around current_date) reads 60 with teachers_frozen false;
--   * the job, as service_role: of six made-up cycles it freezes the two that have ended by C13 (one ending
--     yesterday; one with no end date, complete), at 60, and leaves alone one running, one upcoming, one ending
--     today and one with no end date that is active; a second call returns 0 and changes nothing;
--   * hiding uses the frozen count, however large the roster has grown: Fall 2025 frozen at 36 shows teachers 36
--     and hides hosted (32), visited (33), debrief (32) and taking_part (51) as "most", complete (14) shown;
--     Spring 2025 frozen at 43 hides taking_part (40) as "most" (with today's 60 it would show);
--   * reset_demo() deletes the made-up cycles (and their rows) and puts the three demo rows back exactly;
--   * refusals: anon, the demo teacher and the demo lead get 42501 on the table (read and insert) and on
--     freeze_cycle_teacher_counts().
--
--   psql "<connection string>" -X -f scripts/052_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

-- Runs one statement as a signed-in user (p_sub) or as anon (p_sub null) and returns its single text value, or
-- "refused" (42501 raised by a function), "denied" (no privilege, also 42501) or "error <sqlstate>".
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

-- "teachers frozen taking_part", as the given lead, for one cycle.
create function pg_temp.totals(p_sub uuid, p_cycle uuid) returns text language sql as $$
  select pg_temp.call_as(p_sub, format(
    'select format(''%%s %%s %%s'', j ->> ''teachers'', j ->> ''teachers_frozen'', '
    'coalesce(j ->> ''taking_part'', ''-'')) from (select public.completion_totals(%L) j) x', p_cycle));
$$;

-- The demo school's counts that differ from the snapshot, both ways.
create function pg_temp.baseline_diff() returns int language sql stable as $$
  select count(*)::int from (
    (select to_jsonb(f) from public.cycle_teacher_counts f join public.cycles c on c.id = f.cycle_id
      where c.school_id = 'a0000000-0000-0000-0000-000000000001'
     except select to_jsonb(b) from demo_baseline.cycle_teacher_counts b)
    union all
    (select to_jsonb(b) from demo_baseline.cycle_teacher_counts b
     except select to_jsonb(f) from public.cycle_teacher_counts f)) x;
$$;

create temp table _052_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall24    constant uuid := 'd3300000-0041-4000-8000-000000000001';
  spring25  constant uuid := 'd3300000-0041-4000-8000-000000000002';
  fall25    constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  running   constant uuid := 'd3300000-0052-4000-8000-000000000001';
  upcoming  constant uuid := 'd3300000-0052-4000-8000-000000000002';
  ends_tod  constant uuid := 'd3300000-0052-4000-8000-000000000003';
  ended_yd  constant uuid := 'd3300000-0052-4000-8000-000000000004';
  undated_c constant uuid := 'd3300000-0052-4000-8000-000000000005';
  undated_a constant uuid := 'd3300000-0052-4000-8000-000000000006';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  priya_sub uuid := (select auth_user_id from public.profiles where id = priya);
  first_run int;  second_run int;  result jsonb;  got text;
begin
  if lead_sub is null or priya_sub is null or to_regclass('public.cycle_teacher_counts') is null then
    raise exception '052_verify: demo accounts or cycle_teacher_counts not found (apply 052?)';
  end if;

  -- 0. The seed state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  insert into _052_checks (who, label, actual, expected) values
    ('postgres', 'the baseline: 3 counts, equal to the snapshot',
     (select count(*) from public.cycle_teacher_counts f join public.cycles c on c.id = f.cycle_id
       where c.school_id = demo) || ', ' || pg_temp.baseline_diff(), '3, 0'),
    ('lead', 'Fall 2024',   pg_temp.totals(lead_sub, fall24),   '57 true 28'),
    ('lead', 'Spring 2025', pg_temp.totals(lead_sub, spring25), '57 true 40'),
    ('lead', 'Fall 2025',   pg_temp.totals(lead_sub, fall25),   '57 true 51');

  -- 1. Three teachers added; a running cycle.
  insert into public.profiles (id, school_id, email, first_name, last_name, department, role, is_demo)
  select gen_random_uuid(), demo, format('added%s@052.verify', i), 'Added', 'Teacher ' || i, 'Science', 'teacher', false
    from generate_series(1, 3) i;
  insert into public.cycles (id, school_id, name, starts_at, ends_at, status) values
    (running,   demo, '052 running',           current_date - 10, current_date + 30, 'active'),
    (upcoming,  demo, '052 upcoming',          current_date + 10, current_date + 60, 'upcoming'),
    (ends_tod,  demo, '052 ends today',        current_date - 30, current_date,      'active'),
    (ended_yd,  demo, '052 ended yesterday',   current_date - 30, current_date - 1,  'active'),
    (undated_c, demo, '052 no dates, complete', null, null, 'complete'),
    (undated_a, demo, '052 no dates, active',   null, null, 'active');
  insert into _052_checks (who, label, actual, expected) values
    ('lead', 'Fall 2025 with 3 teachers added', pg_temp.totals(lead_sub, fall25), '57 true 51'),
    ('lead', 'a running cycle',                 pg_temp.totals(lead_sub, running), '60 false -');

  -- 2. The job.
  execute 'set local role service_role';
  first_run := public.freeze_cycle_teacher_counts();
  second_run := public.freeze_cycle_teacher_counts();
  execute 'reset role';
  select string_agg(format('%s %s', c.name, f.teachers), ', ' order by c.name collate "C") into got
    from public.cycle_teacher_counts f join public.cycles c on c.id = f.cycle_id
   where c.id in (running, upcoming, ends_tod, ended_yd, undated_c, undated_a);
  insert into _052_checks (who, label, actual, expected) values
    ('service', 'the job froze', first_run::text, '2'),
    ('service', 'the two ended by C13, at 60', got, '052 ended yesterday 60, 052 no dates, complete 60'),
    ('service', 'a second call', second_run::text, '0'),
    ('postgres', 'the demo''s three untouched by the job',
     (select count(*) from public.cycle_teacher_counts f join demo_baseline.cycle_teacher_counts b using (cycle_id)
       where to_jsonb(f) = to_jsonb(b))::text, '3'),
    ('lead', 'the cycle ended yesterday', pg_temp.totals(lead_sub, ended_yd), '60 true -'),
    ('lead', 'the cycle ending today (not frozen)', pg_temp.totals(lead_sub, ends_tod), '60 false -');

  -- 3. Hiding uses the frozen count.
  update public.cycle_teacher_counts set teachers = 36 where cycle_id = fall25;
  update public.cycle_teacher_counts set teachers = 43 where cycle_id = spring25;
  insert into _052_checks (who, label, actual, expected) values
    ('lead', 'Fall 2025 frozen at 36', pg_temp.call_as(lead_sub, format(
       'select format(''%%s / %%s / %%s / %%s / %%s / %%s | %%s'', j ->> ''teachers'', '
       'coalesce(j ->> ''hosted'', ''-''), coalesce(j ->> ''visited'', ''-''), coalesce(j ->> ''debrief'', ''-''), '
       'coalesce(j ->> ''complete'', ''-''), coalesce(j ->> ''taking_part'', ''-''), j -> ''hidden'') '
       'from (select public.completion_totals(%L) j) x', fall25)),
     '36 / - / - / - / 14 / - | {"hosted": "most", "debrief": "most", "visited": "most", "taking_part": "most"}'),
    ('lead', 'Spring 2025 frozen at 43', pg_temp.call_as(lead_sub, format(
       'select format(''%%s %%s %%s'', j ->> ''teachers'', coalesce(j ->> ''taking_part'', ''-''), '
       'j -> ''hidden'' ->> ''taking_part'') from (select public.completion_totals(%L) j) x', spring25)),
     '43 - most');

  -- 4. Refusals.
  insert into _052_checks (who, label, actual, expected) values
    ('anon',    'reads the table', pg_temp.call_as(null, 'select count(*)::text from public.cycle_teacher_counts'),
     'denied'),
    ('anon',    'inserts', pg_temp.call_as(null, format(
       'insert into public.cycle_teacher_counts (cycle_id, teachers) values (%L, 1) returning cycle_id::text',
       running)), 'denied'),
    ('anon',    'the job', pg_temp.call_as(null, 'select public.freeze_cycle_teacher_counts()::text'), 'denied'),
    ('teacher', 'reads the table', pg_temp.call_as(priya_sub, 'select count(*)::text from public.cycle_teacher_counts'),
     'denied'),
    ('teacher', 'the job', pg_temp.call_as(priya_sub, 'select public.freeze_cycle_teacher_counts()::text'), 'denied'),
    ('lead',    'reads the table', pg_temp.call_as(lead_sub, 'select count(*)::text from public.cycle_teacher_counts'),
     'denied'),
    ('lead',    'inserts', pg_temp.call_as(lead_sub, format(
       'insert into public.cycle_teacher_counts (cycle_id, teachers) values (%L, 1) returning cycle_id::text',
       running)), 'denied'),
    ('lead',    'updates', pg_temp.call_as(lead_sub, format(
       'update public.cycle_teacher_counts set teachers = 1 where cycle_id = %L returning cycle_id::text', fall25)),
     'denied'),
    ('lead',    'the job', pg_temp.call_as(lead_sub, 'select public.freeze_cycle_teacher_counts()::text'), 'denied');

  -- 5. The reset: the made-up cycles and their rows go, the demo's three come back exactly.
  execute 'set local role service_role';
  result := public.reset_demo();
  execute 'reset role';
  insert into _052_checks (who, label, actual, expected) values
    ('reset', 'cycles back to 3', result -> 'after' ->> 'cycles', '3'),
    ('reset', 'the made-up cycles'' rows gone',
     (select count(*) from public.cycle_teacher_counts
       where cycle_id in (running, upcoming, ends_tod, ended_yd, undated_c, undated_a))::text, '0'),
    ('reset', 'the three demo rows back exactly',
     (select count(*) from public.cycle_teacher_counts f join public.cycles c on c.id = f.cycle_id
       where c.school_id = demo) || ', ' || pg_temp.baseline_diff(), '3, 0'),
    ('lead', 'Fall 2025 after the reset', pg_temp.totals(lead_sub, fall25), '57 true 51');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _052_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 48), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 48), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '052_verify: % check(s) failed', failures;
  end if;
  raise notice '052_verify: all checks passed';
end $$;

rollback;
