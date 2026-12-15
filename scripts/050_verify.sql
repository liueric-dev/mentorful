-- Test for 050 (the demo's Fall 2025 submission dates). Changes nothing: one transaction, rolled back.
--
-- Needs 050 applied and the demo accounts. As service_role it calls reset_demo() first (and again after a "bad
-- night"), so the checks read the snapshot's dates. Then, as postgres and as the demo lead:
--   * Fall 2025's records: 33 submitted, none in 2026, Grace Clark's still 2025-10-21 20:10 UTC, every other one at
--     its debrief date + 2 days, 16:00 UTC, and public equal to demo_baseline;
--   * the cumulative visits by week (Monday, UTC), Sep 1 to Dec 15, 2025:
--       1 3 5 7 7 10 13 17 17 17 20 22 26 27 30 33  (no submission in the weeks of Sep 29, Oct 27 and Nov 3)
--   * visit_pace(Fall 2025) as the lead: 33 of 34, steps 5 (Sep 15), 10 (Oct 6), 15 (Oct 20), 20 (Nov 10),
--     25 (Nov 24), 30 (Dec 8);
--   * a bad night (a date moved back to 2026-03-01 in public): reset_demo() puts the snapshot's date back.
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/050_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

create temp table _050_checks (ord serial, label text, actual text, expected text) on commit drop;

-- Cumulative visits (pairings with a submitted record, by the earliest) per week of Fall 2025.
create function pg_temp.weekly() returns text language sql stable as $$
  with firsts as (
    select l.pairing_id, min(l.submitted_at) as first_at
      from public.conversation_logs l
     where l.cycle_id = '16ddcc27-4ccf-5879-8ede-2d13f22376a1' and l.status = 'submitted'
     group by l.pairing_id
  )
  select string_agg((select count(*) from firsts f
                      where (date_trunc('week', f.first_at at time zone 'UTC'))::date <= w::date)::text,
                    ' ' order by w)
    from generate_series(date '2025-09-01', date '2025-12-15', interval '7 days') w
$$;

do $$
declare
  demo     constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall25   constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  grace    constant uuid := 'd3300000-0000-4000-8000-000000000201';
  lead_sub uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  pace     jsonb;
  moved    uuid;
begin
  if lead_sub is null or to_regprocedure('public.visit_pace(uuid)') is null then
    raise exception '050_verify: the demo lead or visit_pace() not found (apply 048 and 050)';
  end if;
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  insert into _050_checks (label, actual, expected) values
    ('Fall 2025: submitted, in 2026',
     (select count(*) || ', ' || count(*) filter (where submitted_at >= '2026-01-01') from public.conversation_logs
       where cycle_id = fall25 and status = 'submitted'), '33, 0'),
    ('Grace''s record keeps its date',
     (select to_char(submitted_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') from public.conversation_logs
       where id = grace), '2025-10-21 20:10'),
    ('the others at debrief + 2 days, 16:00 UTC',
     (select count(*)::text from public.conversation_logs l join public.activity_times t on t.log_id = l.id
       where l.cycle_id = fall25 and l.status = 'submitted' and l.id <> grace
         and l.submitted_at = ((t.debrief_date + 2)::timestamp + time '16:00') at time zone 'UTC'), '32'),
    ('the latest date',
     (select to_char(max(submitted_at) at time zone 'UTC', 'YYYY-MM-DD') from public.conversation_logs
       where cycle_id = fall25), '2025-12-21'),
    ('records equal to the snapshot',
     (select count(*)::text from (
        (select to_jsonb(l) from public.conversation_logs l where school_id = demo
         except select to_jsonb(b) from demo_baseline.conversation_logs b)
        union all
        (select to_jsonb(b) from demo_baseline.conversation_logs b
         except select to_jsonb(l) from public.conversation_logs l where school_id = demo)) x), '0'),
    ('weekly cumulative visits, Sep 1 to Dec 15', pg_temp.weekly(), '1 3 5 7 7 10 13 17 17 17 20 22 26 27 30 33');

  perform set_config('request.jwt.claims', json_build_object('sub', lead_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  pace := public.visit_pace(fall25);
  execute 'reset role';
  insert into _050_checks (label, actual, expected) values
    ('visit_pace(Fall 2025) as the lead',
     (select format('%s of %s: ', pace ->> 'visits', pace ->> 'pairs')
             || string_agg(format('%s %s', s ->> 'visits', s ->> 'week'), ', ' order by o)
        from jsonb_array_elements(pace -> 'steps') with ordinality x(s, o)),
     '33 of 34: 5 2025-09-15, 10 2025-10-06, 15 2025-10-20, 20 2025-11-10, 25 2025-11-24, 30 2025-12-08');

  -- A bad night: one record's date moved back in public. The reset restores the snapshot's.
  select id into moved from public.conversation_logs
   where cycle_id = fall25 and status = 'submitted' and id <> grace order by id::text collate "C" limit 1;
  update public.conversation_logs set submitted_at = '2026-03-01 08:45+00' where id = moved;
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';
  insert into _050_checks (label, actual, expected) values
    ('after a bad night and the reset', pg_temp.weekly(), '1 3 5 7 7 10 13 17 17 17 20 22 26 27 30 33');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _050_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  %: %', rpad(c.label, 44), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  %: got %, expected %', rpad(c.label, 44), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '050_verify: % check(s) failed', failures;
  end if;
  raise notice '050_verify: all checks passed';
end $$;

rollback;
