-- Test for 053 (suggest_pairing(), one suggestion per role for a cycle that hasn't started; C14, task 50). Changes
-- nothing: one transaction, rolled back. Runs against live (read only in effect) or scripts/local-db.sh (local).
-- First, as service_role, it calls reset_demo(). Then, in the demo school, with a made-up next cycle starting in 30
-- days (priority "Belonging") and another with no priority:
--   * as Priya Shah (the demo teacher): suggests visiting Owen Perez (the tag defaults to the priority); suggests
--     visiting Hana Sato, which replaces it; suggests hosting Maya Okafor, which leaves the visit one alone; the
--     same suggestion twice still leaves one row for the role;
--   * rows that aren't hers or aren't pending stay: Owen's own pending suggestion naming her, her approved and her
--     rejected pairings in that cycle;
--   * a pair that already exists (Owen's suggestion, the other way round) is refused with 23505 and her earlier
--     suggestion for that role is kept;
--   * refusals: a started cycle (Fall 2025), another school's cycle, no tag where the cycle has no priority,
--     herself, a lead as the colleague, an unknown direction (22023 / 42501); the demo lead calling it (42501);
--     anon (no privilege);
--   * reset_demo() removes every suggestion and the made-up cycles.
--
--   psql "<connection string>" -X -f scripts/053_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

-- Runs one statement as a signed-in user (p_sub) or as anon (p_sub null) and returns its single text value, or
-- "refused" (42501 raised by the function), "denied" (no privilege) or "error <sqlstate>".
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

create function pg_temp.suggest(p_cycle uuid, p_colleague uuid, p_direction text, p_tag text default null)
  returns text language sql as $$
  select format('select public.suggest_pairing(%L, %L, %L, ''CLASSROOM'', %L)::text',
                p_cycle, p_colleague, p_direction, p_tag);
$$;

-- Priya's rows in a cycle: "status host>visitor by requester tag", sorted.
create function pg_temp.rows_of(p_cycle uuid) returns text language sql stable as $$
  select coalesce(string_agg(format('%s %s>%s by %s %s', pr.status, h.first_name, v.first_name, r.first_name,
                                    coalesce(pr.strategic_tag, '-')),
                             ', ' order by pr.status, h.first_name, v.first_name), '')
    from public.pairings pr
    join public.profiles h on h.id = pr.host_id
    join public.profiles v on v.id = pr.visitor_id
    join public.profiles r on r.id = pr.requested_by
   where pr.cycle_id = p_cycle;
$$;

create temp table _053_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo     constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall25   constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  lead     constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya    constant uuid := 'd3300000-0000-4000-8000-000000000002';
  owen     constant uuid := '571d6fb4-072a-59d0-95db-fe955f995f4a';
  grace    constant uuid := '580d4475-12d0-5e91-9c65-2a622a314b71';
  maya     constant uuid := 'd3300000-0046-4000-8000-000000000001';
  ben      constant uuid := 'd3300000-0046-4000-8000-000000000002';
  diego    constant uuid := 'd3300000-0046-4000-8000-000000000003';
  hana     constant uuid := 'd3300000-0046-4000-8000-000000000004';
  next_c   constant uuid := 'd3300000-0053-4000-8000-000000000001';
  bare_c   constant uuid := 'd3300000-0053-4000-8000-000000000002';
  other_s  constant uuid := 'd3300000-0053-4000-8000-0000000000a1';
  other_c  constant uuid := 'd3300000-0053-4000-8000-0000000000a2';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  priya_sub uuid := (select auth_user_id from public.profiles where id = priya);
  result jsonb;
  got text;
begin
  if lead_sub is null or priya_sub is null
     or to_regprocedure('public.suggest_pairing(uuid,uuid,text,public.concern_domain,text)') is null then
    raise exception '053_verify: demo accounts or suggest_pairing() not found (apply 053?)';
  end if;

  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  insert into public.cycles (id, school_id, name, starts_at, ends_at, status, strategic_priority) values
    (next_c, demo, '053 next', current_date + 30, current_date + 120, 'upcoming', 'Belonging'),
    (bare_c, demo, '053 bare', current_date + 40, current_date + 130, 'upcoming', null);
  insert into public.schools (id, name) values (other_s, '053_verify other school');
  insert into public.cycles (id, school_id, name, starts_at, ends_at, status)
  values (other_c, other_s, '053 other', current_date + 30, current_date + 120, 'upcoming');

  -- 1. Suggest, replace, the other role, the same twice.
  got := pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, owen, 'visit'));
  insert into _053_checks (who, label, actual, expected) values
    ('priya', 'suggests visiting Owen', case when got ~ '^[0-9a-f-]{36}$' then 'an id' else got end, 'an id'),
    ('priya', 'the row (tag from the priority)', pg_temp.rows_of(next_c), 'pending Owen>Priya by Priya Belonging');
  perform pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, hana, 'visit', 'Literacy'));
  insert into _053_checks (who, label, actual, expected) values
    ('priya', 'visiting Hana replaces it', pg_temp.rows_of(next_c), 'pending Hana>Priya by Priya Literacy');
  perform pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, maya, 'host'));
  insert into _053_checks (who, label, actual, expected) values
    ('priya', 'hosting Maya leaves the visit one', pg_temp.rows_of(next_c),
     'pending Hana>Priya by Priya Literacy, pending Priya>Maya by Priya Belonging');
  perform pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, maya, 'host'));
  insert into _053_checks (who, label, actual, expected) values
    ('priya', 'the same suggestion twice: one row', pg_temp.rows_of(next_c),
     'pending Hana>Priya by Priya Literacy, pending Priya>Maya by Priya Belonging');

  -- 2. Rows that aren't hers, or aren't pending, stay.
  insert into public.pairings (school_id, cycle_id, host_id, visitor_id, status, requested_by, domain, strategic_tag)
  values (demo, next_c, owen,  priya, 'pending',  owen,  'CLASSROOM', 'Owen asks'),
         (demo, next_c, priya, ben,   'approved', priya, 'CLASSROOM', 'Approved'),
         (demo, next_c, diego, priya, 'rejected', priya, 'CLASSROOM', 'Rejected');
  perform pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, grace, 'visit'));
  perform pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, grace, 'host'));
  insert into _053_checks (who, label, actual, expected) values
    ('priya', 'others'' and decided rows untouched', pg_temp.rows_of(next_c),
     'approved Priya>Ben by Priya Approved, pending Grace>Priya by Priya Belonging, '
     'pending Owen>Priya by Owen Owen asks, pending Priya>Grace by Priya Belonging, '
     'rejected Diego>Priya by Priya Rejected');

  -- 3. A pair that already exists: refused, and her suggestion for the role kept.
  insert into _053_checks (who, label, actual, expected) values
    ('priya', 'visiting Owen (his suggestion exists)',
     pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, owen, 'visit')), 'error 23505'),
    ('priya', 'her visit suggestion kept',
     (select format('%s>%s', h.first_name, v.first_name) from public.pairings pr
        join public.profiles h on h.id = pr.host_id join public.profiles v on v.id = pr.visitor_id
       where pr.cycle_id = next_c and pr.status = 'pending' and pr.requested_by = priya and pr.visitor_id = priya),
     'Grace>Priya');

  -- 4. Refusals.
  insert into _053_checks (who, label, actual, expected) values
    ('priya', 'a started cycle (Fall 2025)', pg_temp.call_as(priya_sub, pg_temp.suggest(fall25, hana, 'visit')),
     'error 22023'),
    ('priya', 'another school''s cycle', pg_temp.call_as(priya_sub, pg_temp.suggest(other_c, hana, 'visit')),
     'refused'),
    ('priya', 'no tag, cycle with no priority', pg_temp.call_as(priya_sub, pg_temp.suggest(bare_c, hana, 'visit')),
     'error 22023'),
    ('priya', 'a tag, cycle with no priority',
     case when pg_temp.call_as(priya_sub, pg_temp.suggest(bare_c, hana, 'visit', 'Own tag')) ~ '^[0-9a-f-]{36}$'
          then 'an id' else 'refused' end, 'an id'),
    ('priya', 'herself', pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, priya, 'visit')), 'error 22023'),
    ('priya', 'a lead as the colleague', pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, lead, 'visit')),
     'error 22023'),
    ('priya', 'an unknown direction', pg_temp.call_as(priya_sub, pg_temp.suggest(next_c, hana, 'both')),
     'error 22023'),
    ('lead',  'calls it', pg_temp.call_as(lead_sub, pg_temp.suggest(next_c, hana, 'visit')), 'refused'),
    ('anon',  'calls it', pg_temp.call_as(null, pg_temp.suggest(next_c, hana, 'visit')), 'denied');

  -- 5. The reset removes it all.
  execute 'set local role service_role';
  result := public.reset_demo();
  execute 'reset role';
  insert into _053_checks (who, label, actual, expected) values
    ('reset', 'made-up cycles and their pairings gone',
     (select count(*) from public.pairings where cycle_id in (next_c, bare_c))::text || ' / '
       || (select count(*) from public.cycles where id in (next_c, bare_c))::text, '0 / 0'),
    ('reset', 'the demo school back to 3 / 78', format('%s / %s', result -> 'after' ->> 'cycles',
                                                     result -> 'after' ->> 'pairings'), '3 / 78');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _053_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 44), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 44), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '053_verify: % check(s) failed', failures;
  end if;
  raise notice '053_verify: all checks passed';
end $$;

rollback;
