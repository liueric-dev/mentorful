-- Test for 028 (strategic alignment). Changes nothing: one transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids, so
-- it needs `npm run demo:setup` (live) or scripts/local-db.sh (local). First, as service_role and inside the
-- rolled-back transaction, it calls reset_demo(), so the demo school is in its seed state (a visitor's logs stay
-- until the nightly reset). Then, as the lead:
--   * the demo cycle (Fall 2025, priority "AI Adoption"): 33 submitted records, 10 tagged "AI Adoption" (9 of the
--     seed's 32, plus the demo log by Grace Clark), counted by hand on 2026-12-14;
--   * tags differing only in case or spacing count; a draft does not, until it is submitted;
--   * a cycle with 4 submitted records gives nulls; at 5 the submitted count appears, and aligned too unless it or
--     the records not aligned are under 5 (044, P17: 4 of 5 stays hidden; 044_verify tests the rule); no priority
--     gives a null aligned;
--   * refusals: a teacher, another school's cycle, a missing cycle, another school's admin, and anon; nobody but
--     the owner may call normalise_tag(); the lead still reads no log.
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/028_verify.sql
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

create temp table _028_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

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
  cycle_y   uuid := gen_random_uuid();
  draft     uuid := gen_random_uuid();
  draft_y   uuid := gen_random_uuid();
  t         uuid[];
  pair      uuid;
  tags      text[] := array['Peer Feedback', 'peer   feedback', ' PEER FEEDBACK ', 'Other'];
  totals    constant text := 'select format(''%%s / %%s / %%s'', coalesce(j ->> ''submitted'', ''null''), '
                             'coalesce(j ->> ''aligned'', ''null''), coalesce(j ->> ''priority'', ''null'')) '
                             'from (select public.strategic_alignment(%L) j) x';
begin
  if lead_sub is null or teach_sub is null
     or not exists (select 1 from public.pairings where id = 'd3300000-0000-4000-8000-000000000101') then
    raise exception '028_verify: demo accounts or pairings not found (is the demo set up?)';
  end if;

  -- 0. The seed state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  -- 1. The hand count.
  insert into _028_checks (who, label, actual, expected) values
    ('lead', 'demo cycle', pg_temp.call_as(lead_sub, format(totals, cyc)), '33 / 10 / AI Adoption');

  -- 2. Case and spacing (D7): two "Belonging" records retagged.
  update public.conversation_logs set strategic_tag = '  ai   ADOPTION '
   where id = (select id from public.conversation_logs
                where cycle_id = cyc and strategic_tag = 'Belonging' order by id limit 1);
  update public.conversation_logs set strategic_tag = E'Ai\tAdoption'
   where id = (select id from public.conversation_logs
                where cycle_id = cyc and strategic_tag = 'Belonging' order by id limit 1);
  insert into _028_checks (who, label, actual, expected) values
    ('lead', 'two tags differing in case and spaces',
     pg_temp.call_as(lead_sub, format(totals, cyc)), '33 / 12 / AI Adoption');

  -- 3. A draft tagged with the priority doesn't count; submitted, it does.
  insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                        domain, strategic_tag, status)
  values (draft, demo, 'd3300000-0000-4000-8000-000000000101', cyc, priya, jack, jack,
          'CLASSROOM', 'AI Adoption', 'draft');
  insert into _028_checks (who, label, actual, expected) values
    ('lead', 'with a draft tagged AI Adoption', pg_temp.call_as(lead_sub, format(totals, cyc)), '33 / 12 / AI Adoption');
  update public.conversation_logs set status = 'submitted', submitted_at = now() where id = draft;
  insert into _028_checks (who, label, actual, expected) values
    ('lead', 'the draft submitted', pg_temp.call_as(lead_sub, format(totals, cyc)), '34 / 13 / AI Adoption');

  -- 4. Under 5 submitted records: nulls. A cycle of the demo school, priority with a double space, one host and
  --    five visitors, four submitted records and a draft.
  select array_agg(id order by id) into t
    from (select id from public.profiles where school_id = demo and role = 'teacher' order by id limit 6) x;
  insert into public.cycles (id, school_id, name, status, strategic_priority)
  values (cycle_y, demo, '028_verify cycle', 'active', 'Peer  Feedback');
  for i in 1..5 loop
    pair := gen_random_uuid();
    insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, domain, approved_at)
    values (pair, demo, cycle_y, t[1], t[i + 1], 'approved', 'PLANNING', now());
    insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                          domain, strategic_tag, status, submitted_at)
    values (case when i = 5 then draft_y else gen_random_uuid() end, demo, pair, cycle_y, t[1], t[i + 1], t[i + 1],
            'PLANNING', case when i = 5 then 'Peer Feedback' else tags[i] end,
            case when i = 5 then 'draft' else 'submitted' end,
            case when i = 5 then null else now() end);
  end loop;
  insert into _028_checks (who, label, actual, expected) values
    ('lead', '4 submitted records (and a draft)',
     pg_temp.call_as(lead_sub, format(totals, cycle_y)), 'null / null / Peer  Feedback');
  update public.conversation_logs set status = 'submitted', submitted_at = now() where id = draft_y;
  insert into _028_checks (who, label, actual, expected) values
    ('lead', '5 submitted records',
     pg_temp.call_as(lead_sub, format(totals, cycle_y)), '5 / null / Peer  Feedback');
  update public.cycles set strategic_priority = null where id = cycle_y;
  insert into _028_checks (who, label, actual, expected) values
    ('lead', '5 submitted, no priority', pg_temp.call_as(lead_sub, format(totals, cycle_y)), '5 / null / null');
  update public.cycles set strategic_priority = '   ' where id = cycle_y;
  insert into _028_checks (who, label, actual, expected) values
    ('lead', '5 submitted, a blank priority', pg_temp.call_as(lead_sub, format(totals, cycle_y)), '5 / null / null');

  -- 5. Refusals, and nobody else calls normalise_tag().
  insert into public.schools (id, name) values (school_x, '028_verify other school');
  insert into public.cycles (id, school_id, name, status, strategic_priority)
  values (cycle_x, school_x, '028_verify other cycle', 'active', 'AI Adoption');
  insert into _028_checks (who, label, actual, expected) values
    ('teacher', 'demo cycle',              pg_temp.call_as(teach_sub, format(totals, cyc)), 'refused'),
    ('lead',    'another school''s cycle',  pg_temp.call_as(lead_sub, format(totals, cycle_x)), 'refused'),
    ('lead',    'a cycle that does not exist',
                pg_temp.call_as(lead_sub, format(totals, gen_random_uuid())), 'refused'),
    ('anon',    'demo cycle',              pg_temp.call_as(null, format(totals, cyc)), 'denied'),
    ('lead',    'normalise_tag()',         pg_temp.call_as(lead_sub, 'select public.normalise_tag(''x'')'), 'denied'),
    ('teacher', 'normalise_tag()',         pg_temp.call_as(teach_sub, 'select public.normalise_tag(''x'')'), 'denied'),
    ('anon',    'normalise_tag()',         pg_temp.call_as(null, 'select public.normalise_tag(''x'')'), 'denied'),
    ('lead',    'read conversation_logs',
                pg_temp.call_as(lead_sub, 'select count(*) || '' rows'' from public.conversation_logs'), '0 rows');

  -- Another school's admin: the lead's profile moved to the other school (rolled back).
  update public.profiles set school_id = school_x where id = lead;
  insert into _028_checks (who, label, actual, expected) values
    ('x-admin', 'demo cycle (another school''s admin)', pg_temp.call_as(lead_sub, format(totals, cyc)), 'refused');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _028_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 40), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 40), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '028_verify: % check(s) failed', failures;
  end if;
  raise notice '028_verify: all checks passed';
end $$;

rollback;
