-- Test for 037 (completion totals hide small complements, with secondary suppression). Changes nothing: one
-- transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids, so
-- it needs `npm run demo:setup` (live) or scripts/local-db.sh (local). First, as service_role and inside the
-- rolled-back transaction, it calls reset_demo(), so the demo school is in its seed state. A hidden cell prints its
-- reason ("few", "most", "secondary") in place of the number.
--
--   1. The demo cycle (Fall 2025), as the lead: school-wide 57 teachers / 32 hosted / 33 visited / 32 debrief /
--      14 complete, visits 33, nothing hidden (029_verify's hand count). Since 046 English, Math and Science have
--      10 teachers (8 before): a count of 5 of 10 shows, so English (5/5/5) shows hosted, visited and debrief,
--      Math (6/5/5) shows visited and debrief with hosted "most", and Science (5/6/5) shows hosted and debrief
--      with visited "most". Every other department has fewer than 10 teachers, so its cells, and every
--      "complete" (3 at most), read "few". No measure has exactly one hidden department, so no "secondary".
--   2. A made-up school (the lead's profile moved there, rolled back), where each department has a ring of k
--      teachers (each hosts the next; the visitor writes the submitted record), so all four measures equal k:
--      a. Alpha 12 (ring 7), Epsilon 12 (6), beta 12 (6), Gamma 10 (3): Gamma is "few", the only hidden cell per
--         measure, so the smallest shown one is hidden too. Epsilon and beta tie at 6; under collate "C"
--         "Epsilon" sorts first, so Epsilon is "secondary". The school (46, 22) stays shown.
--      b. Delta added, 6 teachers, ring 5: "most". Two cells hidden per measure, so no secondary; Epsilon shows.
--      c. All but 3 of the teachers outside the rings removed: the school, 27 of 30, reads "most".
--   3. In every case: a value is null exactly when "hidden" names it, reasons are few/most/secondary only, and no
--      measure has exactly one hidden department cell while the school's is shown.
--   4. Refusals: a teacher, another school's cycle, a missing cycle, another school's admin, and anon.
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/037_verify.sql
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
      got := 'error ' || sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  return got;
end $$;

-- One measure of an object: its number, or the reason it is hidden, or "?" when neither.
create function pg_temp.cell(o jsonb, m text) returns text language sql immutable as $$
  select coalesce(o ->> m, o -> 'hidden' ->> m, '?')
$$;

-- "teachers / hosted / visited / debrief / complete / visits" of the school.
create function pg_temp.school_line(j jsonb) returns text language sql immutable as $$
  select format('%s / %s / %s / %s / %s / %s', j ->> 'teachers', pg_temp.cell(j, 'hosted'),
                pg_temp.cell(j, 'visited'), pg_temp.cell(j, 'debrief'), pg_temp.cell(j, 'complete'), j ->> 'visits')
$$;

-- "Department teachers hosted/visited/debrief/complete; ..." in the function's order.
create function pg_temp.dept_line(j jsonb) returns text language sql immutable as $$
  select string_agg(format('%s %s %s/%s/%s/%s', d ->> 'department', d ->> 'teachers', pg_temp.cell(d, 'hosted'),
                           pg_temp.cell(d, 'visited'), pg_temp.cell(d, 'debrief'), pg_temp.cell(d, 'complete')),
                    '; ' order by o)
    from jsonb_array_elements(j -> 'departments') with ordinality x(d, o)
$$;

-- The invariants, as a count of breaches (expected 0):
--   * a measure is null exactly when "hidden" has a key for it, and every reason is few, most or secondary;
--   * "hidden" has no key that isn't a measure;
--   * no measure has exactly one hidden department cell while the school's is shown.
create function pg_temp.breaches(j jsonb) returns int language sql immutable as $$
  with objs as (
    select j as o, true as school
    union all
    select d, false from jsonb_array_elements(j -> 'departments') d
  ),
  m(measure) as (values ('hosted'), ('visited'), ('debrief'), ('complete'))
  select (
    (select count(*) from objs, m
      where (jsonb_typeof(o -> measure) is distinct from 'null') = (o -> 'hidden' ? measure)
         or (o -> 'hidden' ? measure and o -> 'hidden' ->> measure not in ('few', 'most', 'secondary'))
         or (jsonb_typeof(o -> measure) is distinct from 'null' and jsonb_typeof(o -> measure) <> 'number'))
    + (select count(*) from objs, jsonb_object_keys(coalesce(o -> 'hidden', '{}'::jsonb)) k
        where k not in ('hosted', 'visited', 'debrief', 'complete')
          and not (school and k = 'taking_part'))   -- 048 adds taking_part, school-wide (tested in 048_verify)
    + (select count(*) from objs, m
        where jsonb_typeof(o -> 'hidden') is distinct from 'object')
    + (select count(*) from m
        where jsonb_typeof(j -> measure) = 'number'
          and (select count(*) from jsonb_array_elements(j -> 'departments') d
                where jsonb_typeof(d -> measure) = 'null') = 1)
  )::int
$$;

-- The helpers above format the result inside the caller's statement; new functions are closed by default (018).
grant execute on function pg_temp.cell(jsonb, text), pg_temp.school_line(jsonb), pg_temp.dept_line(jsonb),
                          pg_temp.breaches(jsonb) to authenticated, anon;

create temp table _037_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  cyc       constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';   -- Fall 2025
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  teach_sub uuid := (select auth_user_id from public.profiles where id = priya);
  school_x  uuid := gen_random_uuid();
  cycle_x   uuid := gen_random_uuid();
  -- The three lines checked for a cycle: school, departments, breaches; as one statement for call_as.
  school_q  constant text := 'select pg_temp.school_line(public.completion_totals(%L))';
  hidden_q  constant text := 'select public.completion_totals(%L) ->> ''hidden''';
  dept_q    constant text := 'select pg_temp.dept_line(public.completion_totals(%L))';
  breach_q  constant text := 'select pg_temp.breaches(public.completion_totals(%L))::text';
  ring      record;
  ids       uuid[];
  pair      uuid;
  i         int;
begin
  if lead_sub is null or teach_sub is null
     or not exists (select 1 from public.pairings where id = 'd3300000-0000-4000-8000-000000000101') then
    raise exception '037_verify: demo accounts or pairings not found (is the demo set up?)';
  end if;

  -- 0. The seed state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  -- 1. The demo cycle.
  insert into _037_checks (who, label, actual, expected) values
    ('lead', 'demo: school-wide', pg_temp.call_as(lead_sub, format(school_q, cyc)), '57 / 32 / 33 / 32 / 14 / 33'),
    ('lead', 'demo: school-wide hidden', pg_temp.call_as(lead_sub, format(hidden_q, cyc)), '{}'),
    ('lead', 'demo: by department', pg_temp.call_as(lead_sub, format(dept_q, cyc)),
     'Arts 5 few/few/few/few; English 10 5/5/5/few; History 5 few/few/few/few; '
     'Learning Support 5 few/few/few/few; Math 10 most/5/5/few; PE/Health 4 few/few/few/few; '
     'Science 10 5/most/5/few; Technology 3 few/few/few/few; World Languages 5 few/few/few/few'),
    ('lead', 'demo: breaches', pg_temp.call_as(lead_sub, format(breach_q, cyc)), '0');

  -- 2. A made-up school, with the lead as its admin (rolled back).
  insert into public.schools (id, name) values (school_x, '037_verify school');
  insert into public.cycles (id, school_id, name, status) values (cycle_x, school_x, '037_verify cycle', 'active');
  update public.profiles set school_id = school_x where id = lead;

  -- Departments: name, teachers, ring size. Teachers outside the ring are marked by last_name 'out'.
  for ring in select * from (values ('Alpha', 12, 7), ('Epsilon', 12, 6), ('beta', 12, 6), ('Gamma', 10, 3))
                            v(dept, n, k) loop
    ids := array(select gen_random_uuid() from generate_series(1, ring.n));
    insert into public.profiles (id, school_id, email, first_name, last_name, role, department)
    select ids[g], school_x, format('t%s.%s@037.verify', g, lower(ring.dept)), 'T' || g,
           case when g <= ring.k then 'in' else 'out' end, 'teacher', ring.dept
      from generate_series(1, ring.n) g;
    for i in 1 .. ring.k loop
      pair := gen_random_uuid();
      insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, approved_at)
      values (pair, school_x, cycle_x, ids[i], ids[i % ring.k + 1], 'approved', now());
      insert into public.conversation_logs (school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                            domain, status, submitted_at)
      values (school_x, pair, cycle_x, ids[i], ids[i % ring.k + 1], ids[i % ring.k + 1],
              'CLASSROOM', 'submitted', now());
    end loop;
  end loop;

  insert into _037_checks (who, label, actual, expected) values
    ('lead', 'one hidden: school-wide', pg_temp.call_as(lead_sub, format(school_q, cycle_x)), '46 / 22 / 22 / 22 / 22 / 22'),
    ('lead', 'one hidden: by department', pg_temp.call_as(lead_sub, format(dept_q, cycle_x)),
     'Alpha 12 7/7/7/7; Epsilon 12 secondary/secondary/secondary/secondary; Gamma 10 few/few/few/few; '
     'beta 12 6/6/6/6'),
    ('lead', 'one hidden: breaches', pg_temp.call_as(lead_sub, format(breach_q, cycle_x)), '0');

  -- 2b. Delta: 6 teachers, 5 of them in a ring.
  ids := array(select gen_random_uuid() from generate_series(1, 6));
  insert into public.profiles (id, school_id, email, first_name, last_name, role, department)
  select ids[g], school_x, format('t%s.delta@037.verify', g), 'T' || g,
         case when g <= 5 then 'in' else 'out' end, 'teacher', 'Delta'
    from generate_series(1, 6) g;
  for i in 1 .. 5 loop
    pair := gen_random_uuid();
    insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, approved_at)
    values (pair, school_x, cycle_x, ids[i], ids[i % 5 + 1], 'approved', now());
    insert into public.conversation_logs (school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                          domain, status, submitted_at)
    values (school_x, pair, cycle_x, ids[i], ids[i % 5 + 1], ids[i % 5 + 1], 'CLASSROOM', 'submitted', now());
  end loop;

  insert into _037_checks (who, label, actual, expected) values
    ('lead', 'two hidden: school-wide', pg_temp.call_as(lead_sub, format(school_q, cycle_x)), '52 / 27 / 27 / 27 / 27 / 27'),
    ('lead', 'two hidden: by department', pg_temp.call_as(lead_sub, format(dept_q, cycle_x)),
     'Alpha 12 7/7/7/7; Delta 6 most/most/most/most; Epsilon 12 6/6/6/6; Gamma 10 few/few/few/few; '
     'beta 12 6/6/6/6'),
    ('lead', 'two hidden: Delta''s hidden',
     pg_temp.call_as(lead_sub, format('select d ->> ''hidden'' from jsonb_array_elements('
                                      'public.completion_totals(%L) -> ''departments'') d '
                                      'where d ->> ''department'' = ''Delta''', cycle_x)),
     '{"hosted": "most", "debrief": "most", "visited": "most", "complete": "most"}'),
    ('lead', 'two hidden: breaches', pg_temp.call_as(lead_sub, format(breach_q, cycle_x)), '0');

  -- 2c. Remove all but 3 of the teachers outside the rings: 27 of 30 took part.
  delete from public.profiles
   where school_id = school_x and last_name = 'out'
     and id not in (select id from public.profiles
                     where school_id = school_x and last_name = 'out'
                     order by department collate "C", email collate "C" limit 3);
  insert into _037_checks (who, label, actual, expected) values
    ('lead', 'school most: school-wide', pg_temp.call_as(lead_sub, format(school_q, cycle_x)),
     '30 / most / most / most / most / 27'),
    ('lead', 'school most: breaches', pg_temp.call_as(lead_sub, format(breach_q, cycle_x)), '0');

  -- 4. Refusals (the lead is now the made-up school's admin).
  insert into _037_checks (who, label, actual, expected) values
    ('x-admin', 'demo cycle (another school''s admin)', pg_temp.call_as(lead_sub, format(school_q, cyc)), 'refused'),
    ('lead',    'a cycle that does not exist', pg_temp.call_as(lead_sub, format(school_q, gen_random_uuid())), 'refused');
  update public.profiles set school_id = demo where id = lead;
  insert into _037_checks (who, label, actual, expected) values
    ('lead',    'another school''s cycle',      pg_temp.call_as(lead_sub, format(school_q, cycle_x)), 'refused'),
    ('teacher', 'demo cycle',                  pg_temp.call_as(teach_sub, format(school_q, cyc)), 'refused'),
    ('anon',    'demo cycle',                  pg_temp.call_as(null, format(school_q, cyc)), 'denied');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _037_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 36), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 36), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '037_verify: % check(s) failed', failures;
  end if;
  raise notice '037_verify: all checks passed';
end $$;

rollback;
