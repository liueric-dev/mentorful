-- Test for 047 (a teacher reads their partners' email addresses, my_partner_emails()). Changes nothing: one
-- transaction, rolled back.
--
-- Signs in as the demo teacher (Priya Shah) and the demo school lead (Imani Ellis) by their fixed profile ids, so
-- it needs `npm run demo:setup` (live) or scripts/local-db.sh (local). First, as service_role and inside the
-- rolled-back transaction, it calls reset_demo(), so the demo school is in its seed state. Then:
--   1. As Priya: exactly the partners of her approved pairings in all three cycles (Jack Martin, Grace Clark,
--      Ethan Johnson, Hannah King), each with lower(email), one row each.
--   2. She requests a pairing with Owen Perez (pending): Owen is not in the list.
--   3. Her pairing with Jack set to rejected: Jack drops out.
--   4. Grace's email in upper case comes back lower case; with no email, Grace is skipped.
--   5. A second approved pairing with Ethan (another cycle) still gives one row for him.
--   6. The demo lead (no pairings): no rows. A login with no profile: no rows. anon: refused (42501).
--   7. Priya moved to another school (rolled back): none of the demo school's addresses.
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/047_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

-- Runs one statement as a signed-in user (p_sub) or as anon (p_sub null) and returns its single text value, or
-- "refused" (42501 raised by a function), "denied" (no privilege) or the error.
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

-- What the function gives the caller, as one line: "<profile id> <email>, ..." by profile id ("none" when empty).
create function pg_temp.emails() returns text language sql as $$
  select 'select coalesce(string_agg(profile_id || '' '' || coalesce(email, ''null''), '', '' order by profile_id), '
         '''none'') from public.my_partner_emails()'
$$;

-- The expected line for the named demo-school people, read here as postgres.
create function pg_temp.expected(p_names text[]) returns text language sql as $$
  select coalesce(string_agg(id || ' ' || lower(email), ', ' order by id), 'none')
    from public.profiles
   where school_id = 'a0000000-0000-0000-0000-000000000001'
     and btrim(concat_ws(' ', first_name, last_name)) = any (p_names)
$$;

create temp table _047_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  with_jack constant uuid := 'd3300000-0000-4000-8000-000000000101';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  teach_sub uuid := (select auth_user_id from public.profiles where id = priya);
  fall25    uuid := (select id from public.cycles where school_id = demo and name = 'Fall 2025');
  owen      uuid := (select id from public.profiles where school_id = demo and first_name = 'Owen' and last_name = 'Perez');
  grace     uuid := (select id from public.profiles where school_id = demo and first_name = 'Grace' and last_name = 'Clark');
  ethan     uuid := (select id from public.profiles where school_id = demo and first_name = 'Ethan' and last_name = 'Johnson');
  four      constant text[] := array['Jack Martin', 'Grace Clark', 'Ethan Johnson', 'Hannah King'];
  cycle_x   uuid := gen_random_uuid();
  school_x  uuid := gen_random_uuid();
begin
  if lead_sub is null or teach_sub is null then
    raise exception '047_verify: demo accounts not found (is the demo set up?)';
  end if;
  if fall25 is null or owen is null or grace is null or ethan is null then
    raise exception '047_verify: the demo school''s Fall 2025, Owen Perez, Grace Clark or Ethan Johnson is missing';
  end if;

  -- 0. The seed state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  -- 1. Her four partners, any cycle.
  insert into _047_checks (who, label, actual, expected) values
    ('teacher', 'partners in all three cycles', pg_temp.call_as(teach_sub, pg_temp.emails()), pg_temp.expected(four));

  -- 2. A pending request she makes adds nobody.
  insert into _047_checks (who, label, actual, expected) values
    ('teacher', 'request a pairing with Owen Perez',
     pg_temp.call_as(teach_sub, format($f$insert into public.pairings (school_id, cycle_id, host_id, visitor_id,
       requested_by, status, domain, strategic_tag) values (%L, %L, %L, %L, %L, 'pending', 'PLANNING', 'Test')
       returning 'inserted'$f$, demo, fall25, priya, owen, priya)), 'inserted'),
    ('teacher', 'after a pending request', pg_temp.call_as(teach_sub, pg_temp.emails()), pg_temp.expected(four));

  -- 3. A rejected pairing gives nothing.
  update public.pairings set status = 'rejected' where id = with_jack;
  insert into _047_checks (who, label, actual, expected) values
    ('teacher', 'pairing with Jack rejected', pg_temp.call_as(teach_sub, pg_temp.emails()),
     pg_temp.expected(array['Grace Clark', 'Ethan Johnson', 'Hannah King']));
  update public.pairings set status = 'approved' where id = with_jack;

  -- 4. Lower case; no email, no row.
  update public.profiles set email = upper(email) where id = grace;
  insert into _047_checks (who, label, actual, expected) values
    ('teacher', 'an upper-case email comes back lower case', pg_temp.call_as(teach_sub, pg_temp.emails()),
     pg_temp.expected(four));
  update public.profiles set email = null where id = grace;
  insert into _047_checks (who, label, actual, expected) values
    ('teacher', 'a partner with no email is skipped', pg_temp.call_as(teach_sub, pg_temp.emails()),
     pg_temp.expected(array['Jack Martin', 'Ethan Johnson', 'Hannah King']));

  -- 5. Two approved pairings with one partner: one row.
  insert into public.cycles (id, school_id, name, status, starts_at, ends_at)
  values (cycle_x, demo, '047_verify cycle', 'complete', '2023-09-01', '2023-12-20');
  insert into public.pairings (school_id, cycle_id, host_id, visitor_id, status, domain, approved_at)
  values (demo, cycle_x, ethan, priya, 'approved', 'PLANNING', now());
  insert into _047_checks (who, label, actual, expected) values
    ('teacher', 'two pairings with Ethan, one row', pg_temp.call_as(teach_sub, pg_temp.emails()),
     pg_temp.expected(array['Jack Martin', 'Ethan Johnson', 'Hannah King']));

  -- 6. Nobody else gets anything.
  insert into _047_checks (who, label, actual, expected) values
    ('lead',    'no pairings',            pg_temp.call_as(lead_sub, pg_temp.emails()), 'none'),
    ('nobody',  'a login with no profile', pg_temp.call_as(gen_random_uuid(), pg_temp.emails()), 'none'),
    ('anon',    'call it',                pg_temp.call_as(null, pg_temp.emails()), 'denied'),
    ('anon',    'may execute',
     has_function_privilege('anon', 'public.my_partner_emails()', 'execute')::text, 'false'),
    ('teacher', 'still no colleague''s email from profiles',
     pg_temp.call_as(teach_sub, format('select count(*) || '' rows'' from public.profiles where id = %L', ethan)),
     '0 rows');

  -- 7. Another school's teacher: Priya moved to another school (rolled back).
  insert into public.schools (id, name) values (school_x, '047_verify other school');
  update public.profiles set school_id = school_x where id = priya;
  insert into _047_checks (who, label, actual, expected) values
    ('x-teacher', 'the demo school''s partners', pg_temp.call_as(teach_sub, pg_temp.emails()), 'none');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _047_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 9), rpad(c.label, 44), left(c.actual, 120);
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 9), rpad(c.label, 44), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '047_verify: % check(s) failed', failures;
  end if;
  raise notice '047_verify: all checks passed';
end $$;

rollback;
