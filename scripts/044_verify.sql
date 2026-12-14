-- Test for 044 (alignment and domain counts hide 1-4 and 0, and the complement). Changes nothing: one
-- transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids, so
-- it needs `npm run demo:setup` (live) or scripts/local-db.sh (local). First, as service_role and inside the
-- rolled-back transaction, it calls reset_demo(), so the demo school is in its seed state. Then:
--   1. Every cycle of the demo school: both functions agree with the rule applied to the raw counts, read here as
--      postgres (nothing pinned, so another task's demo rows can't break it; 028_verify and 041_verify pin the
--      demo's figures).
--   2. A cycle made here (priority "Peer Feedback", 12 pairings of teachers, one record each; tags and status set
--      per case): aligned 1-4 hidden ("few"), fewer than 5 not aligned hidden ("most"), 0 aligned hidden, 5 or
--      more both ways shown, under 5 submitted both hidden, no priority.
--   3. concern_domain_counts() in that cycle: five rows in enum order, a domain with 5 shown, 4, 1, drafts only
--      and none null; another school's and a missing cycle give five nulls.
--   4. Refusals: a teacher, another school's cycle and another school's admin (strategic_alignment), anon.
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/044_verify.sql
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

-- strategic_alignment() as one line: "submitted / aligned / priority / hidden".
create function pg_temp.totals(p_cycle uuid) returns text language sql as $$
  select format('select format(''%%s / %%s / %%s / %%s'', coalesce(j ->> ''submitted'', ''null''), '
                'coalesce(j ->> ''aligned'', ''null''), coalesce(j ->> ''priority'', ''null''), j -> ''hidden'') '
                'from (select public.strategic_alignment(%L) j) x', p_cycle)
$$;

-- concern_domain_counts() as one line, in the function's own row order.
create function pg_temp.domains(p_cycle uuid) returns text language sql as $$
  select format('select string_agg(r.domain || ''='' || coalesce(r.n::text, ''null''), '', '' order by r.ord) '
                'from public.concern_domain_counts(%L) with ordinality as r(domain, n, ord)', p_cycle)
$$;

-- What the rule gives for raw counts (the expected line of pg_temp.totals).
create function pg_temp.rule(p_sub int, p_aligned int, p_priority text) returns text language sql as $$
  select format('%s / %s / %s / %s',
    case when p_sub < 5 then 'null' else p_sub::text end,
    case when p_priority is null or p_sub < 5 or p_aligned < 5 or p_sub - p_aligned < 5 then 'null'
         else p_aligned::text end,
    coalesce(p_priority, 'null'),
    jsonb_strip_nulls(jsonb_build_object(
      'submitted', case when p_sub < 5 then 'few' end,
      'aligned',   case when p_priority is null then null
                        when p_sub < 5 or p_aligned < 5 then 'few'
                        when p_sub - p_aligned < 5 then 'most' end)))
$$;

-- The fixture cycle's 12 records, as postgres: the first p_sub (by id) submitted, the rest drafts; of those
-- submitted, the first p_aligned tagged with the priority (in varying case and spacing), the rest "Other".
create function pg_temp.shape(p_cycle uuid, p_sub int, p_aligned int) returns void language sql as $$
  update public.conversation_logs l
     set status        = case when r.k <= p_sub then 'submitted' else 'draft' end,
         submitted_at  = case when r.k <= p_sub then now() end,
         strategic_tag = case when r.k <= p_aligned then (array['Peer Feedback', ' peer  FEEDBACK ', 'PEER feedback'])[1 + r.k % 3]
                              else 'Other' end
    from (select id, row_number() over (order by id) as k
            from public.conversation_logs where cycle_id = p_cycle) r
   where l.id = r.id
$$;

create temp table _044_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  teach_sub uuid := (select auth_user_id from public.profiles where id = priya);
  school_x  uuid := gen_random_uuid();
  cycle_x   uuid := gen_random_uuid();
  cycle_y   uuid := gen_random_uuid();
  t         uuid[];
  pair      uuid;
  c         record;
  raw_sub   int;
  raw_al    int;
  pr        text;
  expected  text;
  five_null constant text := 'CLASSROOM=null, PLANNING=null, COMMUNICATION=null, ASSESSMENT=null, CELEBRATIONS=null';
  cases     constant int[][] := array[
    -- submitted, aligned, as "submitted / aligned / priority / hidden"
    [12, 2], [12, 4], [12, 0], [12, 10], [12, 8], [12, 5], [12, 7], [10, 5], [6, 3], [9, 5], [4, 4], [0, 0]];
begin
  if lead_sub is null or teach_sub is null then
    raise exception '044_verify: demo accounts not found (is the demo set up?)';
  end if;

  -- 0. The seed state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  -- 1. Every demo cycle: the function agrees with the rule on the raw counts.
  for c in select id, name, strategic_priority from public.cycles where school_id = demo order by name collate "C" loop
    pr := nullif(public.normalise_tag(c.strategic_priority), '');
    select count(*), count(*) filter (where pr is not null and public.normalise_tag(l.strategic_tag) = pr)
      into raw_sub, raw_al
      from public.conversation_logs l
     where l.cycle_id = c.id and l.school_id = demo and l.status = 'submitted';
    insert into _044_checks (who, label, actual, expected) values
      ('lead', c.name || ': alignment, as the rule',
       pg_temp.call_as(lead_sub, pg_temp.totals(c.id)),
       pg_temp.rule(raw_sub, raw_al, case when pr is null then null else c.strategic_priority end));

    select string_agg(d.value || '=' || case when coalesce(x.cnt, 0) >= 5 then x.cnt::text else 'null' end,
                      ', ' order by d.ord)
      into expected
      from unnest(enum_range(null::public.concern_domain)) with ordinality d(value, ord)
      left join (select l.domain, count(*) cnt from public.conversation_logs l
                  where l.cycle_id = c.id and l.status = 'submitted' group by l.domain) x on x.domain = d.value;
    insert into _044_checks (who, label, actual, expected) values
      ('lead', c.name || ': domains, as the rule', pg_temp.call_as(lead_sub, pg_temp.domains(c.id)), expected);
  end loop;

  -- 2. The fixture cycle: one host, twelve visitors, one record each.
  select array_agg(id order by id) into t
    from (select id from public.profiles where school_id = demo and role = 'teacher' order by id limit 13) x;
  insert into public.cycles (id, school_id, name, status, strategic_priority)
  values (cycle_y, demo, '044_verify cycle', 'active', 'Peer Feedback');
  for i in 1..12 loop
    pair := gen_random_uuid();
    insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, domain, approved_at)
    values (pair, demo, cycle_y, t[1], t[i + 1], 'approved', 'PLANNING', now());
    insert into public.conversation_logs (school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                          domain, strategic_tag, status)
    values (demo, pair, cycle_y, t[1], t[i + 1], t[i + 1], 'PLANNING', 'Other', 'draft');
  end loop;

  for i in 1..array_length(cases, 1) loop
    perform pg_temp.shape(cycle_y, cases[i][1], cases[i][2]);
    insert into _044_checks (who, label, actual, expected) values
      ('lead', format('%s of %s submitted aligned', cases[i][2], cases[i][1]),
       pg_temp.call_as(lead_sub, pg_temp.totals(cycle_y)),
       case format('%s/%s', cases[i][1], cases[i][2])
         when '12/2'  then '12 / null / Peer Feedback / {"aligned": "few"}'
         when '12/4'  then '12 / null / Peer Feedback / {"aligned": "few"}'
         when '12/0'  then '12 / null / Peer Feedback / {"aligned": "few"}'
         when '12/10' then '12 / null / Peer Feedback / {"aligned": "most"}'
         when '12/8'  then '12 / null / Peer Feedback / {"aligned": "most"}'
         when '12/5'  then '12 / 5 / Peer Feedback / {}'
         when '12/7'  then '12 / 7 / Peer Feedback / {}'
         when '10/5'  then '10 / 5 / Peer Feedback / {}'
         when '6/3'   then '6 / null / Peer Feedback / {"aligned": "few"}'
         when '9/5'   then '9 / null / Peer Feedback / {"aligned": "most"}'
         when '4/4'   then 'null / null / Peer Feedback / {"aligned": "few", "submitted": "few"}'
         when '0/0'   then 'null / null / Peer Feedback / {"aligned": "few", "submitted": "few"}'
       end);
  end loop;

  perform pg_temp.shape(cycle_y, 12, 7);
  update public.cycles set strategic_priority = null where id = cycle_y;
  insert into _044_checks (who, label, actual, expected) values
    ('lead', '12 submitted, no priority', pg_temp.call_as(lead_sub, pg_temp.totals(cycle_y)), '12 / null / null / {}');
  perform pg_temp.shape(cycle_y, 3, 0);
  insert into _044_checks (who, label, actual, expected) values
    ('lead', '3 submitted, no priority', pg_temp.call_as(lead_sub, pg_temp.totals(cycle_y)),
     'null / null / null / {"submitted": "few"}');

  -- 3. Domains: 10 submitted (CLASSROOM 5, PLANNING 4, COMMUNICATION 1), 2 drafts (ASSESSMENT), no CELEBRATIONS.
  perform pg_temp.shape(cycle_y, 10, 0);
  update public.conversation_logs l
     set domain = case when r.k <= 5 then 'CLASSROOM' when r.k <= 9 then 'PLANNING'
                       when r.k = 10 then 'COMMUNICATION' else 'ASSESSMENT' end::public.concern_domain
    from (select id, row_number() over (order by id) as k
            from public.conversation_logs where cycle_id = cycle_y) r
   where l.id = r.id;
  insert into _044_checks (who, label, actual, expected) values
    ('lead', 'domains: 5, 4, 1, drafts only, none', pg_temp.call_as(lead_sub, pg_temp.domains(cycle_y)),
     'CLASSROOM=5, PLANNING=null, COMMUNICATION=null, ASSESSMENT=null, CELEBRATIONS=null');

  -- 4. Refusals, and other schools' cycles.
  insert into public.schools (id, name) values (school_x, '044_verify other school');
  insert into public.cycles (id, school_id, name, status, strategic_priority)
  values (cycle_x, school_x, '044_verify other cycle', 'active', 'Peer Feedback');
  insert into _044_checks (who, label, actual, expected) values
    ('lead',    'domains: another school''s cycle', pg_temp.call_as(lead_sub, pg_temp.domains(cycle_x)), five_null),
    ('lead',    'domains: a cycle that does not exist',
                pg_temp.call_as(lead_sub, pg_temp.domains(gen_random_uuid())), five_null),
    ('lead',    'alignment: another school''s cycle', pg_temp.call_as(lead_sub, pg_temp.totals(cycle_x)), 'refused'),
    ('teacher', 'alignment', pg_temp.call_as(teach_sub, pg_temp.totals(cycle_y)), 'refused'),
    ('teacher', 'domains',   pg_temp.call_as(teach_sub, pg_temp.domains(cycle_y)), 'refused'),
    ('anon',    'alignment', pg_temp.call_as(null, pg_temp.totals(cycle_y)), 'denied'),
    ('anon',    'domains',   pg_temp.call_as(null, pg_temp.domains(cycle_y)), 'denied'),
    ('lead',    'read conversation_logs',
                pg_temp.call_as(lead_sub, 'select count(*) || '' rows'' from public.conversation_logs'), '0 rows');

  -- Another school's admin: the lead's profile moved to the other school (rolled back).
  update public.profiles set school_id = school_x where id = lead;
  insert into _044_checks (who, label, actual, expected) values
    ('x-admin', 'alignment: the demo''s cycle', pg_temp.call_as(lead_sub, pg_temp.totals(cycle_y)), 'refused'),
    ('x-admin', 'domains: the demo''s cycle',   pg_temp.call_as(lead_sub, pg_temp.domains(cycle_y)), five_null);
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _044_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 44), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 44), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '044_verify: % check(s) failed', failures;
  end if;
  raise notice '044_verify: all checks passed';
end $$;

rollback;
