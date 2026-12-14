-- Test for 035 (the nightly reset covers Wave 2's writes). Changes nothing: one transaction, rolled back.
--
-- A bad night through the app's own rules, signed in as the two demo accounts (so it needs the demo set up,
-- and 033 and 034 applied):
--   demo teacher  requests two pairings, logs a draft with strength tags
--   demo lead     approves one request, adds two roster rows (add_to_roster), promotes the demo teacher and
--                 one new row to admin, demotes Morgan Reyes
--   a stranger    signs in with the second new row's email and claims it (claim_my_profile); skipped where
--                 postgres can't write auth.users
-- Then reset_demo() as the service role, and checks: 59 profiles (53 until 046), the added rows gone (the stranger's login
-- kept), every roster row's role, names, department and email as in the snapshot, cycles, pairings and logs
-- identical to the snapshot (strength_tags included; the snapshot's sample records carry preset tags since 042),
-- Fall 2025 active and 041's two earlier cycles complete (3 cycles, 78 pairings, 77 logs since 041), login links on
-- roster rows untouched.
-- A second run is a no-op, and only service_role reaches the function and the roster snapshot. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/035_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed. Run 021_verify.sql after it too.

begin;

do $$
declare
  demo     constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead     constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya    constant uuid := 'd3300000-0000-4000-8000-000000000002';
  visits   constant uuid := 'd3300000-0000-4000-8000-000000000102';  -- Grace Clark hosts the demo teacher
  lead_sub  uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  teach_sub uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000002');
  stranger  uuid := gen_random_uuid();
  morgan uuid;  the_cycle uuid;  t1 uuid;  t2 uuid;  req_a uuid;  req_b uuid;  r1 uuid;  r2 uuid;
  claimed text := 'skipped';  links_before text;  users_before int;  result jsonb;  second jsonb;
  failures int := 0;  outcome text;  c record;
begin
  select id into morgan from public.profiles where email = 'admin@demo.mentorful.co' and school_id = demo;
  the_cycle := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';   -- Fall 2025, the current cycle (041 added two earlier)
  select id into t1 from public.profiles
   where school_id = demo and role = 'teacher' and is_demo and id <> priya
     and id not in (select host_id from public.pairings where visitor_id = priya)
     and id not in (select visitor_id from public.pairings where host_id = priya)
   order by id limit 1;
  select id into t2 from public.profiles
   where school_id = demo and role = 'teacher' and is_demo and id not in (priya, t1)
     and id not in (select host_id from public.pairings where visitor_id = priya)
     and id not in (select visitor_id from public.pairings where host_id = priya)
   order by id limit 1;
  if lead_sub is null or teach_sub is null or morgan is null or the_cycle is null or t1 is null or t2 is null then
    raise exception '035_verify: demo data not found (is the demo set up?)';
  end if;
  if to_regclass('demo_baseline.roster') is null then
    raise exception '035_verify: demo_baseline.roster is missing (apply 035 first)';
  end if;

  select string_agg(id || '=' || auth_user_id, ',' order by id) into links_before
    from public.profiles where auth_user_id is not null;

  -- The demo teacher.
  perform set_config('request.jwt.claims', json_build_object('sub', teach_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.pairings (school_id, cycle_id, host_id, visitor_id, status, requested_by, domain, strategic_tag)
  values (demo, the_cycle, priya, t1, 'pending', priya, 'PLANNING', 'AI Adoption') returning id into req_a;
  insert into public.pairings (school_id, cycle_id, host_id, visitor_id, status, requested_by, domain, strategic_tag)
  values (demo, the_cycle, t2, priya, 'pending', priya, 'ASSESSMENT', 'AI Adoption') returning id into req_b;
  insert into public.conversation_logs
    (school_id, pairing_id, cycle_id, logged_by, host_id, visitor_id, domain, vision, status, strength_tags)
  select school_id, id, cycle_id, priya, host_id, visitor_id, domain, 'visitor draft', 'draft',
         '["Discussion Craft", "A tag of my own"]'::jsonb
    from public.pairings where id = visits;
  execute 'reset role';

  -- The demo lead.
  perform set_config('request.jwt.claims', json_build_object('sub', lead_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.pairings set status = 'approved', approved_by = lead, approved_at = now() where id = req_a;
  update public.pairings set status = 'rejected' where id = req_b;   -- 045: no lead while in a pending request
  r1 := public.add_to_roster('035-verify-one@example.com', 'Roster', 'One', 'Art', 'teacher');
  r2 := public.add_to_roster('035-verify-two@example.com', 'Roster', 'Two', 'Music', 'teacher');
  perform public.set_member_role(priya, 'admin');
  perform public.set_member_role(r1, 'admin');
  perform public.set_member_role(morgan, 'teacher');
  execute 'reset role';

  -- A stranger claims the second new row, where postgres may write auth.users (local; not always on live).
  begin
    insert into auth.users (id, email, email_confirmed_at) values (stranger, '035-verify-two@example.com', now());
    perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    claimed := public.claim_my_profile();
    execute 'reset role';
    raise notice '035_verify: the stranger''s claim_my_profile() returned %', claimed;
  exception when insufficient_privilege then
    claimed := 'skipped';
    raise notice 'SKIP  a stranger claims an added row: postgres cannot write auth.users here';
  end;
  select count(*) into users_before from auth.users;

  -- Check the bad night happened before resetting.
  if (select count(*) from public.profiles where school_id = demo) <> 61   -- 59 since 046, plus the two added rows
     or (select role from public.profiles where id = priya) <> 'admin'
     or (select count(*) from public.conversation_logs where school_id = demo and strength_tags is not null)
        <> (select count(*) from demo_baseline.conversation_logs where strength_tags is not null) + 1
     or (select count(*) from public.pairings where school_id = demo) <> 80
     or claimed not in ('claimed', 'skipped') then
    raise exception '035_verify: the bad night did not happen as planned (claim: %)', claimed;
  end if;

  execute 'set local role service_role';
  result := public.reset_demo();
  execute 'reset role';
  raise notice '035_verify: reset_demo() returned %', result;

  for c in
    select * from (values
      ('59 profiles in the demo school (53 until 046)',
       (select count(*) from public.profiles where school_id = demo), 59),
      ('added roster rows deleted',
       (select count(*) from public.profiles where id in (r1, r2)), 0),
      ('no auth user deleted (the stranger''s login kept)',
       ((select count(*) from auth.users) <> users_before)::int, 0),
      ('roster identical to the snapshot',
       (select count(*) from (
          (select id, role, first_name, last_name, department, email from public.profiles where school_id = demo
           except select id, role, first_name, last_name, department, email from demo_baseline.roster)
          union all
          (select id, role, first_name, last_name, department, email from demo_baseline.roster
           except select id, role, first_name, last_name, department, email from public.profiles
            where school_id = demo)) x), 0),
      ('demo teacher is a teacher again',
       ((select role from public.profiles where id = priya) <> 'teacher')::int, 0),
      ('Morgan Reyes is an admin again',
       ((select role from public.profiles where id = morgan) <> 'admin')::int, 0),
      ('cycles identical to the snapshot',
       (select count(*) from (select * from public.cycles where school_id = demo
                              except select * from demo_baseline.cycles) x)
       + (select count(*) from (select * from demo_baseline.cycles
                                except select * from public.cycles where school_id = demo) y), 0),
      ('pairings identical to the snapshot',
       (select count(*) from (select * from public.pairings where school_id = demo
                              except select * from demo_baseline.pairings) x)
       + (select count(*) from (select * from demo_baseline.pairings
                                except select * from public.pairings where school_id = demo) y), 0),
      ('logs identical to the snapshot, strength_tags included',
       (select count(*) from (select * from public.conversation_logs where school_id = demo
                              except select * from demo_baseline.conversation_logs) x)
       + (select count(*) from (select * from demo_baseline.conversation_logs
                                except select * from public.conversation_logs where school_id = demo) y), 0),
      ('tagged logs as in the snapshot (042 tags the sample records)',
       (select count(*) from public.conversation_logs where school_id = demo and strength_tags is not null)
       - (select count(*) from demo_baseline.conversation_logs where strength_tags is not null), 0),
      ('Fall 2025 is active, the two earlier cycles (041) complete',
       (select count(*) from public.cycles where school_id = demo
         and status is distinct from case when id = the_cycle then 'active' else 'complete' end)
       + abs((select count(*) from public.cycles where school_id = demo) - 3), 0),
      ('login links on roster rows untouched',
       ((select string_agg(id || '=' || auth_user_id, ',' order by id) from public.profiles
          where auth_user_id is not null) is distinct from links_before)::int, 0),
      ('summary reports what it removed',
       ((result->'profiles_deleted')::int <> 2 or (result->'profiles_restored')::int <> 2
        or (result#>>'{after,pairings}')::int <> 78 or (result#>>'{after,logs}')::int <> 77)::int, 0)
    ) t(label, got, expected)
  loop
    if c.got = c.expected then
      raise notice 'PASS  %', c.label;
    else
      failures := failures + 1;
      raise notice 'FAIL  %: % (expected %)', c.label, c.got, c.expected;
    end if;
  end loop;

  execute 'set local role service_role';
  second := public.reset_demo();
  execute 'reset role';
  if (second->'profiles_deleted')::int = 0 and (second->'invites_deleted')::int = 0
     and (second->'real_survey_answers_deleted')::int = 0 and second->'before' = second->'after' then
    raise notice 'PASS  a second run changes nothing';
  else
    failures := failures + 1;
    raise notice 'FAIL  a second run: %', second;
  end if;

  -- Only service_role reaches the function and the roster snapshot (privileges, not outcomes).
  for c in
    select * from (values
      ('anon'), ('authenticated')
    ) t(who)
  loop
    if has_function_privilege(c.who, 'public.reset_demo()', 'execute') then
      failures := failures + 1;
      raise notice 'FAIL  % can execute reset_demo()', c.who;
    else
      raise notice 'PASS  % cannot execute reset_demo()', c.who;
    end if;
    execute format('set local role %I', c.who);
    begin
      perform count(*) from demo_baseline.roster;
      outcome := 'allowed';
    exception when insufficient_privilege then
      outcome := 'denied';
    end;
    execute 'reset role';
    if outcome = 'denied' then
      raise notice 'PASS  % reads demo_baseline.roster: denied', c.who;
    else
      failures := failures + 1;
      raise notice 'FAIL  % reads demo_baseline.roster: % (expected denied)', c.who, outcome;
    end if;
  end loop;

  if failures > 0 then raise exception '035_verify: % check(s) failed', failures; end if;
  raise notice '035_verify: all checks passed';
end $$;

rollback;
