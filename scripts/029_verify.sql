-- Test for 029 (completion totals). Changes nothing: one transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids, so
-- it needs `npm run demo:setup` (live) or scripts/local-db.sh (local). First, as service_role and inside the
-- rolled-back transaction, it calls reset_demo(), so the demo school is in its seed state. Then, as the lead, on
-- the demo cycle (Fall 2025), against a hand count of 2026-12-14:
--   * 57 teachers (the two admins are not teachers; 51 until 046 added six); hosted 32, visited 33, debrief 32, complete 14; visits 33
--     (34 approved pairings, all but ...0101 with a submitted record). Visited and debrief differ by one because
--     the demo log (...0201) was written by its host, Grace Clark; every seed log was written by the visitor.
--   * by department, counts under 5 are null (zero included; every department's "complete" is 3 at most,
--     Learning Support and Technology have 0), and since 037 also counts with fewer than 5 left out. Since 046
--     English, Math and Science have 10 teachers, so their counts of exactly 5 show: English hosted, visited and
--     debrief; Math visited and debrief (6 hosted, hidden); Science hosted and debrief (6 visited, hidden).
--     037_verify checks the reasons.
--   * a draft on ...0101 changes nothing; submitted, Priya has hosted (33; Science's hosted becomes 6 of 10, now
--     hidden) and visits is 34.
--   * a teacher with no department appears under "Unassigned", sorted last (school-wide still 57 since 052:
--     an ended cycle keeps its frozen teacher count; 58 before 052).
--   * refusals: a teacher, another school's cycle, a missing cycle, another school's admin, and anon.
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/029_verify.sql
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

create temp table _029_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  cyc       constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';   -- Fall 2025
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  jack      constant uuid := 'efbda83e-cb1c-5732-812a-c20bf863e375';   -- visits Priya in pairing ...0101
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  teach_sub uuid := (select auth_user_id from public.profiles where id = priya);
  school_x  uuid := gen_random_uuid();
  cycle_x   uuid := gen_random_uuid();
  draft     uuid := gen_random_uuid();
  -- "teachers / hosted / visited / debrief / complete / visits", a dash for null.
  school_q  constant text := 'select format(''%%s / %%s / %%s / %%s / %%s / %%s'', j ->> ''teachers'', '
                             'coalesce(j ->> ''hosted'', ''-''), coalesce(j ->> ''visited'', ''-''), '
                             'coalesce(j ->> ''debrief'', ''-''), coalesce(j ->> ''complete'', ''-''), j ->> ''visits'') '
                             'from (select public.completion_totals(%L) j) x';
  -- "Department teachers hosted/visited/debrief/complete; ...", in the function's order.
  dept_q    constant text := 'select string_agg(format(''%%s %%s %%s/%%s/%%s/%%s'', d ->> ''department'', '
                             'd ->> ''teachers'', coalesce(d ->> ''hosted'', ''-''), coalesce(d ->> ''visited'', ''-''), '
                             'coalesce(d ->> ''debrief'', ''-''), coalesce(d ->> ''complete'', ''-'')), ''; '' order by o) '
                             'from jsonb_array_elements(public.completion_totals(%L) -> ''departments'') '
                             'with ordinality x(d, o)';
  -- Since 037 every department cell is null (see above); the headcounts stay.
  depts     constant text := 'Arts 5 -/-/-/-; English 10 5/5/5/-; History 5 -/-/-/-; Learning Support 5 -/-/-/-; '
                             'Math 10 -/5/5/-; PE/Health 4 -/-/-/-; Science 10 5/-/5/-; Technology 3 -/-/-/-; '
                             'World Languages 5 -/-/-/-';
  -- Submitted, Priya has hosted: Science's 6 of 10 hosted is hidden (037, fewer than 5 left out).
  depts_sub constant text := 'Arts 5 -/-/-/-; English 10 5/5/5/-; History 5 -/-/-/-; Learning Support 5 -/-/-/-; '
                             'Math 10 -/5/5/-; PE/Health 4 -/-/-/-; Science 10 -/-/5/-; Technology 3 -/-/-/-; '
                             'World Languages 5 -/-/-/-';
begin
  if lead_sub is null or teach_sub is null
     or not exists (select 1 from public.pairings where id = 'd3300000-0000-4000-8000-000000000101') then
    raise exception '029_verify: demo accounts or pairings not found (is the demo set up?)';
  end if;

  -- 0. The seed state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  -- 1. The hand count.
  insert into _029_checks (who, label, actual, expected) values
    ('lead', 'school-wide', pg_temp.call_as(lead_sub, format(school_q, cyc)), '57 / 32 / 33 / 32 / 14 / 33'),
    ('lead', 'by department', pg_temp.call_as(lead_sub, format(dept_q, cyc)), depts),
    ('lead', 'Arts: 2 complete is hidden',
     pg_temp.call_as(lead_sub, format('select coalesce(d ->> ''complete'', ''null'') from jsonb_array_elements('
                                      'public.completion_totals(%L) -> ''departments'') d '
                                      'where d ->> ''department'' = ''Arts''', cyc)), 'null'),
    ('lead', 'Learning Support: 0 complete is hidden',
     pg_temp.call_as(lead_sub, format('select coalesce(d ->> ''complete'', ''null'') from jsonb_array_elements('
                                      'public.completion_totals(%L) -> ''departments'') d '
                                      'where d ->> ''department'' = ''Learning Support''', cyc)), 'null');

  -- 2. A draft changes nothing; submitted, the host (Priya) has hosted. Jack had already visited and written
  --    a debrief, and Priya wrote none, so visited, debrief and complete stay.
  insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                        domain, strategic_tag, status)
  values (draft, demo, 'd3300000-0000-4000-8000-000000000101', cyc, priya, jack, jack,
          'CLASSROOM', 'AI Adoption', 'draft');
  insert into _029_checks (who, label, actual, expected) values
    ('lead', 'with a draft: school-wide', pg_temp.call_as(lead_sub, format(school_q, cyc)), '57 / 32 / 33 / 32 / 14 / 33'),
    ('lead', 'with a draft: by department', pg_temp.call_as(lead_sub, format(dept_q, cyc)), depts);
  update public.conversation_logs set status = 'submitted', submitted_at = now() where id = draft;
  insert into _029_checks (who, label, actual, expected) values
    ('lead', 'the draft submitted: school-wide',
     pg_temp.call_as(lead_sub, format(school_q, cyc)), '57 / 33 / 33 / 32 / 14 / 34'),
    ('lead', 'the draft submitted: by department',
     pg_temp.call_as(lead_sub, format(dept_q, cyc)), depts_sub);

  -- 3. A teacher with no department.
  insert into public.profiles (id, school_id, email, first_name, role)
  values (gen_random_uuid(), demo, 'unassigned@029.verify', 'U', 'teacher');
  insert into _029_checks (who, label, actual, expected) values
    ('lead', 'a teacher with no department',
     pg_temp.call_as(lead_sub, format(school_q, cyc)) || ' | ' ||
     pg_temp.call_as(lead_sub, format('select format(''%%s %%s %%s/%%s/%%s/%%s'', d ->> ''department'', '
                                      'd ->> ''teachers'', coalesce(d ->> ''hosted'', ''-''), '
                                      'coalesce(d ->> ''visited'', ''-''), coalesce(d ->> ''debrief'', ''-''), '
                                      'coalesce(d ->> ''complete'', ''-'')) '
                                      'from jsonb_array_elements(public.completion_totals(%L) -> ''departments'') '
                                      'with ordinality x(d, o) order by o desc limit 1', cyc)),
     -- Since 052 the cycle's school-wide teachers is its frozen count (57), so the added teacher shows only in
     -- the departments; before 052, today's count (58).
     case when to_regclass('public.cycle_teacher_counts') is null then '58' else '57' end
       || ' / 33 / 33 / 32 / 14 / 34 | Unassigned 1 -/-/-/-');

  -- 4. Refusals.
  insert into public.schools (id, name) values (school_x, '029_verify other school');
  insert into public.cycles (id, school_id, name, status) values (cycle_x, school_x, '029_verify other cycle', 'active');
  insert into _029_checks (who, label, actual, expected) values
    ('teacher', 'demo cycle',                 pg_temp.call_as(teach_sub, format(school_q, cyc)), 'refused'),
    ('lead',    'another school''s cycle',     pg_temp.call_as(lead_sub, format(school_q, cycle_x)), 'refused'),
    ('lead',    'a cycle that does not exist', pg_temp.call_as(lead_sub, format(school_q, gen_random_uuid())), 'refused'),
    ('anon',    'demo cycle',                 pg_temp.call_as(null, format(school_q, cyc)), 'denied'),
    ('lead',    'read conversation_logs',
                pg_temp.call_as(lead_sub, 'select count(*) || '' rows'' from public.conversation_logs'), '0 rows');

  -- Another school's admin: the lead's profile moved to the other school (rolled back).
  update public.profiles set school_id = school_x where id = lead;
  insert into _029_checks (who, label, actual, expected) values
    ('x-admin', 'demo cycle (another school''s admin)', pg_temp.call_as(lead_sub, format(school_q, cyc)), 'refused');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _029_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 40), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 40), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '029_verify: % check(s) failed', failures;
  end if;
  raise notice '029_verify: all checks passed';
end $$;

rollback;
