-- Test for 021 (the nightly demo reset). Changes nothing: one transaction, rolled back.
--
-- Simulates a bad night in the demo school, as the service role (which, like a visitor's writes, ends up
-- in the same tables): a draft log, a pending pairing request, a seed pairing rejected, the cycle renamed,
-- the unlogged demo pairing deleted, then the whole current cycle, Fall 2025, deleted (cascading its pairings
-- and logs; since 041 the school also has two earlier cycles, so the counts are 3 / 78 / 77), the
-- demo teacher renamed, an invite and a real survey answer added. Then calls reset_demo() and checks the
-- school is exactly back: every baseline row identical, nothing extra, synthetic answers untouched, the
-- developer's own logins untouched. Runs it a second time to check it is a no-op. Finally checks that
-- anon and authenticated cannot call it or read the snapshot, by trying and from the grants. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/021_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

do $$
declare
  demo     constant uuid := 'a0000000-0000-0000-0000-000000000001';
  priya    constant uuid := 'd3300000-0000-4000-8000-000000000002';
  hosts    constant uuid := 'd3300000-0000-4000-8000-000000000101';  -- demo pairing with no log
  visits   constant uuid := 'd3300000-0000-4000-8000-000000000102';
  the_cycle uuid;  seed_pair uuid;  other uuid;  survey uuid;  item uuid;
  links_before text;  links_after text;  synth_before int;  result jsonb;  second jsonb;
  failures int := 0;  outcome text;  c record;  pd_diff int := 0;
begin
  execute 'set local role service_role';

  the_cycle := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';   -- Fall 2025, the current cycle (041 added two earlier)
  select id into seed_pair from public.pairings
   where school_id = demo and cycle_id = the_cycle and neon_id is not null order by id limit 1;
  select id into other from public.profiles
   where school_id = demo and role = 'teacher' and is_demo and id <> priya
     and id not in (select visitor_id from public.pairings where host_id = priya)
   order by id limit 1;
  select id into survey from public.surveys where school_id = demo order by created_at limit 1;
  select id into item from public.survey_items where active order by position limit 1;
  if the_cycle is null or seed_pair is null or other is null or survey is null or item is null then
    raise exception '021_verify: demo data not found (is the seed loaded and the demo set up?)';
  end if;

  select string_agg(id || '=' || auth_user_id, ',' order by id) into links_before
    from public.profiles where auth_user_id is not null;
  select count(*) into synth_before from public.survey_responses where synthetic;

  -- A bad night.
  insert into public.conversation_logs
    (school_id, pairing_id, cycle_id, logged_by, host_id, visitor_id, domain, vision, status, submitted_at)
  select school_id, id, cycle_id, priya, host_id, visitor_id, domain, 'visitor draft', 'draft', null
    from public.pairings where id = visits;
  insert into public.pairings (school_id, cycle_id, host_id, visitor_id, status, requested_by, domain)
  values (demo, the_cycle, priya, other, 'pending', priya, 'PLANNING');
  update public.pairings set status = 'rejected' where id = seed_pair;
  update public.cycles set name = 'Renamed by a visitor' where id = the_cycle;
  delete from public.pairings where id = hosts;
  -- Since 051 a PD credit request holds the cycle (ON DELETE RESTRICT): a bad night deletes the requests first.
  if to_regclass('public.pd_credit_requests') is not null then
    execute format('delete from public.pd_credit_requests where cycle_id = %L', the_cycle);
  end if;
  delete from public.cycles where id = the_cycle;                    -- cascades its pairings and logs
  update public.profiles set first_name = 'Visitor', inspiration = 'edited' where id = priya;
  insert into public.invites (school_id, email) values (demo, 'someone@example.com');
  insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, scored_value, synthetic)
  values (survey, demo, gen_random_uuid(), item, 3, 3, false);

  result := public.reset_demo();
  raise notice '021_verify: reset_demo() returned %', result;
  if to_regclass('public.pd_credit_requests') is not null then
    execute $q$select count(*)::int from (
              (select to_jsonb(q) from public.pd_credit_requests q
                where school_id = 'a0000000-0000-0000-0000-000000000001'
               except select to_jsonb(b) from demo_baseline.pd_credit_requests b)
              union all
              (select to_jsonb(b) from demo_baseline.pd_credit_requests b
               except select to_jsonb(q) from public.pd_credit_requests q)) x$q$ into pd_diff;
  end if;

  for c in
    select * from (values
      ('cycles identical to baseline',
       (select count(*) from (select * from public.cycles where school_id = demo
                              except select * from demo_baseline.cycles) x)
       + (select count(*) from (select * from demo_baseline.cycles
                                except select * from public.cycles where school_id = demo) y), 0),
      ('pairings identical to baseline',
       (select count(*) from (select * from public.pairings where school_id = demo
                              except select * from demo_baseline.pairings) x)
       + (select count(*) from (select * from demo_baseline.pairings
                                except select * from public.pairings where school_id = demo) y), 0),
      ('logs identical to baseline',
       (select count(*) from (select * from public.conversation_logs where school_id = demo
                              except select * from demo_baseline.conversation_logs) x)
       + (select count(*) from (select * from demo_baseline.conversation_logs
                                except select * from public.conversation_logs where school_id = demo) y), 0),
      ('counts 3 / 78 / 77 (041: Fall 2024, Spring 2025, Fall 2025)',
       ((select count(*) from public.cycles where school_id = demo) <> 3
        or (select count(*) from public.pairings where school_id = demo) <> 78
        or (select count(*) from public.conversation_logs where school_id = demo) <> 77)::int, 0),
      ('demo profile restored',
       (select count(*) from public.profiles p join demo_baseline.profiles b using (id)
         where (p.first_name, p.last_name, p.department, p.years_teaching, p.teaching_style, p.inspiration,
                p.strength_tags, p.personality_tags, p.onboarding_complete, p.updated_at)
               is distinct from
               (b.first_name, b.last_name, b.department, b.years_teaching, b.teaching_style, b.inspiration,
                b.strength_tags, b.personality_tags, b.onboarding_complete, b.updated_at)), 0),
      ('no invites',
       (select count(*) from public.invites where school_id = demo), 0),
      ('no real survey answers',
       (select count(*) from public.survey_responses where school_id = demo and not synthetic), 0),
      ('synthetic answers untouched',
       ((select count(*) from public.survey_responses where synthetic) <> synth_before)::int, 0),
      ('login links untouched',
       ((select string_agg(id || '=' || auth_user_id, ',' order by id) from public.profiles
          where auth_user_id is not null) is distinct from links_before)::int, 0),
      ('PD credit requests back as the snapshot''s (051; 0 before it)', pd_diff, 0),
      ('summary reports what it removed',
       ((result->'invites_deleted')::int <> 1 or (result->'real_survey_answers_deleted')::int <> 1
        or (result->'profiles_restored')::int <> 2 or (result#>>'{after,logs}')::int <> 77)::int, 0),
      -- Every column of the live tables is restored: a column added later and missing from the
      -- function's lists would show up here.
      ('snapshot columns match live tables',
       (select count(*) from (
          select table_name, column_name from information_schema.columns
           where table_schema = 'public' and table_name in ('cycles', 'pairings', 'conversation_logs')
          except
          select table_name, column_name from information_schema.columns
           where table_schema = 'demo_baseline') x), 0)
    ) t(label, got, expected)
  loop
    if c.got = c.expected then
      raise notice 'PASS  %', c.label;
    else
      failures := failures + 1;
      raise notice 'FAIL  %: % (expected %)', c.label, c.got, c.expected;
    end if;
  end loop;

  second := public.reset_demo();
  if (second->'invites_deleted')::int = 0 and (second->'real_survey_answers_deleted')::int = 0
     and second->'before' = second->'after' then
    raise notice 'PASS  a second run changes nothing';
  else
    failures := failures + 1;
    raise notice 'FAIL  a second run: %', second;
  end if;

  -- Nobody else can call it or read the snapshot.
  for c in
    select * from (values
      ('anon', 'select public.reset_demo()'),
      ('authenticated', 'select public.reset_demo()'),
      ('anon', 'select count(*) from demo_baseline.conversation_logs'),
      ('authenticated', 'select count(*) from demo_baseline.conversation_logs')
    ) t(who, stmt)
  loop
    execute format('set local role %I', c.who);
    begin
      execute c.stmt;
      outcome := 'allowed';
    exception when insufficient_privilege then
      outcome := 'denied';
    end;
    execute 'set local role service_role';
    if outcome = 'denied' then
      raise notice 'PASS  % %: denied', rpad(c.who, 13), c.stmt;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: % (expected denied)', rpad(c.who, 13), c.stmt, outcome;
    end if;
  end loop;

  -- The same, read off the grants. The calls above count any insufficient_privilege as denied, which a
  -- permission error further in (on a table) would also raise; these say which object refuses.
  for c in
    select r.who,
           has_function_privilege(r.who, 'public.reset_demo()', 'execute') as can_call,
           has_schema_privilege(r.who, 'demo_baseline', 'usage') as can_use_schema,
           (select string_agg(k.relname, ', ' order by k.relname)
              from pg_class k
             where k.relnamespace = 'demo_baseline'::regnamespace and k.relkind = 'r'
               and has_table_privilege(r.who, k.oid, 'select, insert, update, delete')) as tables
      from (values ('anon'), ('authenticated')) r(who)
  loop
    if not c.can_call and not c.can_use_schema and c.tables is null then
      raise notice 'PASS  % holds no EXECUTE on reset_demo(), no USAGE on demo_baseline, no table privilege there',
        rpad(c.who, 13);
    else
      failures := failures + 1;
      raise notice 'FAIL  % execute reset_demo %, usage demo_baseline %, tables %',
        rpad(c.who, 13), c.can_call, c.can_use_schema, coalesce(c.tables, 'none');
    end if;
  end loop;

  execute 'reset role';
  if failures > 0 then raise exception '021_verify: % check(s) failed', failures; end if;
  raise notice '021_verify: all checks passed';
end $$;

rollback;
