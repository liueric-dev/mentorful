-- Test for 036 (a cycle ends after it starts). Changes nothing: one transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) by the fixed profile id, so it needs `npm run demo:setup` (live)
-- or scripts/local-db.sh (local). As the lead, through the "admin writes cycles" and "admin updates cycles"
-- policies, as the app's /admin/cycles does:
--   * a cycle ending on its start day, or before it, is refused with 23514 (cycles_dates_check);
--   * moving the demo cycle's end before its start is refused the same way;
--   * a valid cycle, one with no end date and one with no start date are accepted.
-- Then reset_demo() still runs as service_role (the demo cycle passes the CHECK) and puts the school back to one
-- cycle. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/036_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

do $$
declare
  demo     constant uuid := 'a0000000-0000-0000-0000-000000000001';
  cyc      constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';   -- Fall 2025
  lead_sub uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  c record;
  outcome text;
  failures int := 0;
  result jsonb;
begin
  if lead_sub is null or not exists (select 1 from public.cycles where id = cyc) then
    raise exception '036_verify: the demo lead or the demo cycle not found (is the demo set up?)';
  end if;

  for c in
    select * from (values
      (1, 'end on the start day',
          format('insert into public.cycles (school_id, name, starts_at, ends_at) values (%L, ''036 a'', ''2027-01-04'', ''2027-01-04'')', demo),
          'refused 23514 cycles_dates_check'),
      (2, 'end before the start',
          format('insert into public.cycles (school_id, name, starts_at, ends_at) values (%L, ''036 b'', ''2027-01-04'', ''2027-01-03'')', demo),
          'refused 23514 cycles_dates_check'),
      (3, 'the demo cycle''s end moved before its start',
          format('update public.cycles set ends_at = ''2025-08-31'' where id = %L', cyc),
          'refused 23514 cycles_dates_check'),
      (4, 'a valid cycle',
          format('insert into public.cycles (school_id, name, starts_at, ends_at) values (%L, ''036 c'', ''2027-01-04'', ''2027-03-07'')', demo),
          '1 row'),
      (5, 'no end date',
          format('insert into public.cycles (school_id, name, starts_at, ends_at) values (%L, ''036 d'', ''2027-01-04'', null)', demo),
          '1 row'),
      (6, 'no start date',
          format('insert into public.cycles (school_id, name, starts_at, ends_at) values (%L, ''036 e'', null, ''2027-03-07'')', demo),
          '1 row')
    ) v(ord, label, stmt, expected)
    order by ord
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', lead_sub, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    declare
      n int;
      cname text;
    begin
      execute c.stmt;
      get diagnostics n = row_count;
      outcome := n || case when n = 1 then ' row' else ' rows' end;
    exception
      when check_violation then
        get stacked diagnostics cname = constraint_name;
        outcome := 'refused ' || sqlstate || ' ' || cname;
      when others then
        outcome := 'error ' || sqlstate || ': ' || sqlerrm;
    end;
    execute 'reset role';

    if outcome = c.expected then
      raise notice 'PASS  lead     %: %', rpad(c.label, 46), outcome;
    else
      failures := failures + 1;
      raise notice 'FAIL  lead     %: got %, expected %', rpad(c.label, 46), outcome, c.expected;
    end if;
  end loop;

  -- reset_demo() still runs, and the demo school is back to its three cycles (041: Fall 2024, Spring 2025, Fall 2025).
  execute 'set local role service_role';
  begin
    result := public.reset_demo();
    outcome := format('ran; %s cycle(s), demo cycle %s to %s',
                      (select count(*) from public.cycles where school_id = demo),
                      (select starts_at from public.cycles where id = cyc),
                      (select ends_at from public.cycles where id = cyc));
  exception when others then
    outcome := 'error ' || sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  if outcome = 'ran; 3 cycle(s), demo cycle 2025-09-01 to 2025-12-20' then
    raise notice 'PASS  service  %: %', rpad('reset_demo()', 46), outcome;
  else
    failures := failures + 1;
    raise notice 'FAIL  service  %: got %, expected ran; 3 cycle(s), demo cycle 2025-09-01 to 2025-12-20',
      rpad('reset_demo()', 46), outcome;
  end if;

  if failures > 0 then
    raise exception '036_verify: % check(s) failed', failures;
  end if;
  raise notice '036_verify: all checks passed';
end $$;

rollback;
