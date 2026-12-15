-- Test for 049 (surveys.headcount: a released Culture Scan wave stays released, S14). Changes nothing: one
-- transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids, so
-- it needs `npm run demo:setup` and the follow-up wave (live) or scripts/local-db.sh (local). First, as
-- service_role and inside the rolled-back transaction, it calls reset_demo(). The demo's headcount is read at run
-- time (59 since 046).
--
--   1. The demo's waves 1 and 2 keep the headcount they closed with (53, floor 32) and stay released after 31
--      roster rows are added (today's headcount 90 would make the floor 54, above both waves' n); the teacher's
--      school_culture_scan() still shows wave 2. The open wave 3 has no stored headcount and uses today's count.
--   2. With wave 1's headcount cleared, its floor comes from today's count again: below-floor (the fallback).
--   3. launch_survey() stores the school's headcount at launch (the demo school: today's count; a made-up school:
--      its 6 profiles), and close_survey() stores it again at closing (8 after two more roster rows), in a
--      made-up school (the lead's profile moved there, rolled back). That survey's floor then ignores later
--      roster rows.
--   4. close_survey() still refuses any survey of the demo school; a negative headcount is refused (23514).
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/049_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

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

-- "status n / headcount / floor" from culture_scan_aggregate()'s answer.
create function pg_temp.agg_line(j jsonb) returns text language sql immutable as $$
  select format('%s %s / %s / %s', j ->> 'status', j ->> 'n', j ->> 'headcount', j ->> 'floor')
$$;
grant execute on function pg_temp.agg_line(jsonb) to authenticated, anon;

create temp table _049_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  wave1     constant uuid := 'ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f';
  wave2     constant uuid := 'd3300000-0000-4000-8000-000000000302';
  wave3     constant uuid := 'd3300000-0000-4000-8000-000000000301';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  teach_sub uuid := (select auth_user_id from public.profiles where id = priya);
  school_x  uuid := gen_random_uuid();
  agg_q     constant text := 'select pg_temp.agg_line(public.culture_scan_aggregate(%L))';
  head      int;
  launched  text;
  x_survey  text;
begin
  if lead_sub is null or teach_sub is null or to_regclass('demo_baseline.surveys') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'surveys' and column_name = 'headcount') then
    raise exception '049_verify: demo accounts, the demo surveys or surveys.headcount not found (apply 049)';
  end if;

  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';
  delete from public.survey_responses where survey_id in (wave1, wave2) and not synthetic;
  head := (select count(*) from public.profiles where school_id = demo);

  -- 1. Released waves keep their headcount; the open one uses today's.
  insert into _049_checks (who, label, actual, expected) values
    ('postgres', 'stored headcounts (waves 1, 2, 3)',
     (select string_agg(coalesce(headcount::text, 'null'), ', ' order by wave) from public.surveys
       where id in (wave1, wave2, wave3)), '53, 53, null'),
    ('lead', 'wave 1', pg_temp.call_as(lead_sub, format(agg_q, wave1)), 'released 50 / 53 / 32'),
    ('lead', 'wave 2', pg_temp.call_as(lead_sub, format(agg_q, wave2)), 'released 46 / 53 / 32'),
    ('lead', 'wave 3 (open): today''s headcount', pg_temp.call_as(lead_sub, format(agg_q, wave3)),
     format('open 0 / %s / %s', head, greatest(30, ceil(0.6 * head)::int)));

  insert into public.profiles (id, school_id, email, first_name, last_name, role, is_demo)
  select gen_random_uuid(), demo, '049verify' || g || '@roster.test', 'Roster', g::text, 'teacher', false
    from generate_series(1, 31) g;

  insert into _049_checks (who, label, actual, expected) values
    ('lead', '31 rows later: wave 1 still released', pg_temp.call_as(lead_sub, format(agg_q, wave1)),
     'released 50 / 53 / 32'),
    ('lead', '31 rows later: wave 2 still released', pg_temp.call_as(lead_sub, format(agg_q, wave2)),
     'released 46 / 53 / 32'),
    ('lead', '31 rows later: wave 3 (open) uses today''s', pg_temp.call_as(lead_sub, format(agg_q, wave3)),
     format('open 0 / %s / %s', head + 31, greatest(30, ceil(0.6 * (head + 31))::int))),
    ('teacher', '31 rows later: school_culture_scan()',
     pg_temp.call_as(teach_sub, $q$select format('wave %s n %s', j ->> 'wave', j ->> 'n')
                                    from public.school_culture_scan() j$q$), 'wave 2 n 46');

  -- 2. The fallback: no stored headcount, today's count.
  update public.surveys set headcount = null where id = wave1;
  insert into _049_checks (who, label, actual, expected) values
    ('lead', 'wave 1 without a headcount: today''s', pg_temp.call_as(lead_sub, format(agg_q, wave1)),
     format('below-floor 50 / %s / %s', head + 31, greatest(30, ceil(0.6 * (head + 31))::int)));
  update public.surveys set headcount = 53 where id = wave1;

  -- 3. Launch and close.
  launched := pg_temp.call_as(lead_sub, 'select public.launch_survey()::text');
  insert into _049_checks (who, label, actual, expected) values
    ('lead', 'launched in the demo: headcount at launch',
     (select headcount::text from public.surveys where id::text = launched), (head + 31)::text);

  insert into public.schools (id, name) values (school_x, '049_verify school');
  update public.profiles set school_id = school_x where id = lead;
  insert into public.profiles (id, school_id, email, first_name, last_name, role)
  select gen_random_uuid(), school_x, format('t%s@049.verify', g), 'T' || g, 'Teacher', 'teacher'
    from generate_series(1, 5) g;
  x_survey := pg_temp.call_as(lead_sub, 'select public.launch_survey()::text');
  insert into _049_checks (who, label, actual, expected) values
    ('x-lead', 'launched: headcount 6 (5 teachers and the lead)',
     (select headcount::text from public.surveys where id::text = x_survey), '6');
  insert into public.profiles (id, school_id, email, first_name, last_name, role)
  select gen_random_uuid(), school_x, format('u%s@049.verify', g), 'U' || g, 'Teacher', 'teacher'
    from generate_series(1, 2) g;
  insert into _049_checks (who, label, actual, expected) values
    ('x-lead', 'close_survey', pg_temp.call_as(lead_sub, format('select public.close_survey(%L)::text', x_survey)), '');
  insert into _049_checks (who, label, actual, expected) values
    ('x-lead', 'closed: headcount 8, status closed',
     (select headcount || ' ' || status from public.surveys where id::text = x_survey), '8 closed');
  insert into public.profiles (id, school_id, email, first_name, last_name, role)
  select gen_random_uuid(), school_x, format('v%s@049.verify', g), 'V' || g, 'Teacher', 'teacher'
    from generate_series(1, 40) g;
  insert into _049_checks (who, label, actual, expected) values
    ('x-lead', 'closed, 40 rows later: still 8 (floor 30)', pg_temp.call_as(lead_sub, format(agg_q, x_survey)),
     'below-floor 0 / 8 / 30');
  update public.profiles set school_id = demo where id = lead;

  -- 4. Refusals.
  insert into _049_checks (who, label, actual, expected) values
    ('lead', 'close a demo survey', pg_temp.call_as(lead_sub, format('select public.close_survey(%L)::text', wave3)),
     'refused');
end $$;

-- The negative headcount, as postgres.
do $$
declare
  got text;
begin
  begin
    update public.surveys set headcount = -1 where id = 'd3300000-0000-4000-8000-000000000301';
    got := 'accepted';
  exception when check_violation then
    got := 'refused 23514';
  end;
  insert into _049_checks (who, label, actual, expected) values ('postgres', 'a negative headcount', got, 'refused 23514');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _049_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 48), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 48), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '049_verify: % check(s) failed', failures;
  end if;
  raise notice '049_verify: all checks passed';
end $$;

rollback;
