-- Test for 046 (six more teachers in the demo school). Changes nothing: one transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) by her fixed profile id, so it needs `npm run demo:setup` (live) or
-- scripts/local-db.sh (local). First, as service_role and inside the rolled-back transaction, it calls reset_demo().
-- Then checks:
--   * 59 profiles, 57 teachers; English, Math and Science 10 teachers each; the six in demo_baseline.roster; none
--     of them in a pairing or a record
--   * as the lead, completion_totals() per cycle: 57 teachers school-wide, and these department cells shown (a
--     count of 5 of 10), every other cell hidden:
--       Fall 2025    English hosted, visited, debrief; Math visited, debrief; Science hosted, debrief
--       Spring 2025  Math hosted, visited, debrief; Science hosted
--       Fall 2024    none
--   * the Culture Scan: waves 1 and 2 released with headcount 59, floor 36 (53 and 32 since 049, which keeps the
--     headcount they closed with)
--   * one of the six promoted to lead (as set_member_role would) and renamed and moved is put back by
--     reset_demo(), which keeps all six
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/046_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

create function pg_temp.call_as(p_sub uuid, p_stmt text) returns text language plpgsql as $$
declare
  got text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute p_stmt into got;
  exception
    when insufficient_privilege then got := 'refused';
    when others then got := 'error ' || sqlstate;
  end;
  execute 'reset role';
  return got;
end $$;

create temporary table _046_checks (ord serial, label text, actual text, expected text);

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall24    constant uuid := 'd3300000-0041-4000-8000-000000000001';
  spring25  constant uuid := 'd3300000-0041-4000-8000-000000000002';
  fall25    constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  maya      constant uuid := 'd3300000-0046-4000-8000-000000000001';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  -- Departments with any cell shown, as "Dept hosted/visited/debrief/complete" with "-" for hidden.
  shown_q   constant text :=
    'select coalesce(string_agg(format(''%%s %%s/%%s/%%s/%%s'', d ->> ''department'', '
    'coalesce(d ->> ''hosted'', ''-''), coalesce(d ->> ''visited'', ''-''), coalesce(d ->> ''debrief'', ''-''), '
    'coalesce(d ->> ''complete'', ''-'')), ''; '' order by o), ''none'') '
    'from jsonb_array_elements(public.completion_totals(%L) -> ''departments'') with ordinality x(d, o) '
    'where d ->> ''hosted'' is not null or d ->> ''visited'' is not null or d ->> ''debrief'' is not null '
    'or d ->> ''complete'' is not null';
  teachers_q constant text := 'select public.completion_totals(%L) ->> ''teachers''';
  six        constant text := 'Maya Okafor English teacher, Ben Sullivan English teacher, Diego Ramos Math teacher, '
                              'Hana Sato Math teacher, Kofi Mensah Science teacher, Laura Bennett Science teacher';
  failures int := 0;  c record;
begin
  if lead_sub is null or not exists (select 1 from public.profiles where id = maya) then
    raise exception '046_verify: the demo lead or the six teachers not found (is 046 applied?)';
  end if;

  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  insert into _046_checks (label, actual, expected) values
    ('profiles / teachers in the demo school',
     (select count(*) from public.profiles where school_id = demo) || ' / ' ||
     (select count(*) from public.profiles where school_id = demo and role = 'teacher'), '59 / 57'),
    ('English, Math, Science teachers',
     (select string_agg(department || ' ' || n, ', ' order by department) from (
        select department, count(*) n from public.profiles
         where school_id = demo and role = 'teacher' and department in ('English', 'Math', 'Science')
         group by department) d), 'English 10, Math 10, Science 10'),
    ('the six, in the roster snapshot',
     (select count(*) from demo_baseline.roster where id::text like 'd3300000-0046-%')::text, '6'),
    ('the six in no pairing or record',
     ((select count(*) from public.pairings where host_id::text like 'd3300000-0046-%'
                                              or visitor_id::text like 'd3300000-0046-%')
      + (select count(*) from public.conversation_logs where logged_by::text like 'd3300000-0046-%'))::text, '0'),
    ('the six', (select string_agg(first_name || ' ' || last_name || ' ' || department || ' ' || role, ', ' order by id)
                   from public.profiles where id::text like 'd3300000-0046-%'), six),
    ('lead: Fall 2025 teachers', pg_temp.call_as(lead_sub, format(teachers_q, fall25)), '57'),
    ('lead: Fall 2025 departments shown', pg_temp.call_as(lead_sub, format(shown_q, fall25)),
     'English 5/5/5/-; Math -/5/5/-; Science 5/-/5/-'),
    ('lead: Spring 2025 departments shown', pg_temp.call_as(lead_sub, format(shown_q, spring25)),
     'Math 5/5/5/-; Science 5/-/-/-'),
    ('lead: Fall 2024 departments shown', pg_temp.call_as(lead_sub, format(shown_q, fall24)), 'none'),
    ('Culture Scan waves 1 and 2',
     (select string_agg(format('wave %s %s %s / %s', s.wave, x ->> 'status', x ->> 'headcount', x ->> 'floor'), '; '
                        order by s.wave)
        from public.surveys s, survey_private.culture_scan_result(s.id, demo) x
       where s.school_id = demo and s.wave in (1, 2)),
     -- Since 049 (S14) both keep the headcount they were released with, 53 (floor 32).
     case when exists (select 1 from information_schema.columns
                        where table_schema = 'public' and table_name = 'surveys' and column_name = 'headcount')
          then 'wave 1 released 53 / 32; wave 2 released 53 / 32'
          else 'wave 1 released 59 / 36; wave 2 released 59 / 36' end);

  -- A bad night: one of the six promoted (as set_member_role would), renamed and moved.
  update public.profiles set first_name = 'Changed', department = 'Arts', role = 'admin' where id = maya;
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';
  insert into _046_checks (label, actual, expected) values
    ('after the reset: the edited one put back',
     (select first_name || ' ' || department || ' ' || role from public.profiles where id = maya),
     'Maya English teacher'),
    ('after the reset: profiles', (select count(*) from public.profiles where school_id = demo)::text, '59');

  for c in select * from _046_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  %: %', rpad(c.label, 40), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  %: got %, expected %', rpad(c.label, 40), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '046_verify: % check(s) failed', failures;
  end if;
end $$;

rollback;
