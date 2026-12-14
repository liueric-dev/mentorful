-- Test for 042 (themes on the teacher dashboard: school_themes() and the demo's preset tags). Changes nothing: one
-- transaction, rolled back.
--
-- Signs in as the demo teacher (Priya Shah) and the demo lead (Imani Ellis) by their fixed profile ids, so it needs
-- the demo set up (live) or scripts/local-db.sh (local), and 041 and 042 applied. First reset_demo(), so the demo
-- school is in its snapshot state. Then:
--   * the teacher and the lead get the same totals for each of the three cycles, equal to a count made here from
--     the table (not pinned, so another task's records would not break it); Fall 2025 lists all 16 presets and the
--     five domains in enum order, with at least 4 presets shown and one on a record but hidden (the demo rule);
--   * a count under 5 comes back null, and at 5 it shows; Celebrations (no records) is null;
--   * a custom tag is never listed (nor a preset written in another case), and a draft never counts;
--   * a cycle with 0, then 4 submitted records gives all nulls; at 5 the totals appear;
--   * reset_demo() puts the tags back as in the snapshot;
--   * refusals: another school's teacher, a profile with no school, a login with no profile, another school's
--     cycle, a cycle that doesn't exist, and anon (no privilege).
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/042_verify.sql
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

-- The totals for a cycle, counted here a different way (each record's tags expanded and matched to the preset
-- list), as the function should return them. Run as postgres.
create function pg_temp.expected(p_cycle uuid) returns text language sql as $$
  with presets(tag) as (values
    ('Classroom Presence'), ('Discussion Craft'), ('Clear Explanations'), ('Warm-Strict Culture'),
    ('Unit Architecture'), ('Task Design'), ('Pacing and Sequencing'), ('Differentiation Planning'),
    ('Family Communication'), ('Student Conferencing'), ('Team Coordination'), ('De-escalation and Repair'),
    ('Rubric Clarity'), ('Feedback Efficiency'), ('Mastery Checks'), ('Data-Informed Reteach')),
  subs as (
    select l.* from public.conversation_logs l join public.cycles c on c.id = l.cycle_id
     where l.cycle_id = p_cycle and l.school_id = c.school_id and l.status = 'submitted'),
  tag_counts as (
    select p.tag, (select count(distinct s.id) from subs s
                    cross join lateral jsonb_array_elements_text(
                      case when jsonb_typeof(s.strength_tags) = 'array' then s.strength_tags else '[]' end) t(x)
                    where t.x = p.tag) n
      from presets p),
  dom_counts as (
    select e.d, e.o, (select count(*) from subs s where s.domain = e.d) n
      from unnest(enum_range(null::public.concern_domain)) with ordinality e(d, o))
  select case when (select count(*) from subs) < 5
              then jsonb_build_object('submitted', null, 'strengths', null, 'domains', null)
              else jsonb_build_object(
                'submitted', (select count(*) from subs),
                'strengths', (select jsonb_agg(jsonb_build_object('tag', tag, 'count', case when n < 5 then null else n end)
                                               order by case when n < 5 then null else n end desc nulls last,
                                                        tag collate "C")
                                from tag_counts),
                'domains', (select jsonb_agg(jsonb_build_object('domain', d, 'count', case when n < 5 then null else n end)
                                             order by o)
                              from dom_counts))
         end::text
$$;

create temp table _042_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall25    constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  spring25  constant uuid := 'd3300000-0041-4000-8000-000000000002';
  fall24    constant uuid := 'd3300000-0041-4000-8000-000000000001';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  teach_sub uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000002');
  school_x  uuid := gen_random_uuid();
  cycle_x   uuid := gen_random_uuid();
  cycle_y   uuid := gen_random_uuid();
  themes    constant text := 'select public.school_themes(%L)::text';
  one_tag   constant text := 'select coalesce((select coalesce(e ->> ''count'', ''null'') '
                             'from jsonb_array_elements(public.school_themes(%L) -> ''strengths'') e '
                             'where e ->> ''tag'' = %L), ''missing'')';
  one_dom   constant text := 'select coalesce((select coalesce(e ->> ''count'', ''null'') '
                             'from jsonb_array_elements(public.school_themes(%L) -> ''domains'') e '
                             'where e ->> ''domain'' = %L), ''missing'')';
  got       text;  before text;  j jsonb;  rec uuid;  t uuid[];  pair uuid;  diff int;
  presets   text[] := array['Classroom Presence', 'Discussion Craft', 'Clear Explanations', 'Warm-Strict Culture',
                            'Unit Architecture', 'Task Design', 'Pacing and Sequencing', 'Differentiation Planning',
                            'Family Communication', 'Student Conferencing', 'Team Coordination',
                            'De-escalation and Repair', 'Rubric Clarity', 'Feedback Efficiency', 'Mastery Checks',
                            'Data-Informed Reteach'];
begin
  if lead_sub is null or teach_sub is null or to_regprocedure('public.school_themes(uuid)') is null
     or not exists (select 1 from public.cycles where id = spring25) then
    raise exception '042_verify: demo accounts, 041''s cycles or school_themes() not found (apply 041 and 042)';
  end if;

  -- 0. The snapshot state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  -- 1. Totals for a teacher and a lead, equal to a count made here.
  insert into _042_checks (who, label, actual, expected) values
    ('teacher', 'Fall 2025',   pg_temp.call_as(teach_sub, format(themes, fall25)),   pg_temp.expected(fall25)),
    ('lead',    'Fall 2025',   pg_temp.call_as(lead_sub,  format(themes, fall25)),   pg_temp.expected(fall25)),
    ('teacher', 'Spring 2025', pg_temp.call_as(teach_sub, format(themes, spring25)), pg_temp.expected(spring25)),
    ('lead',    'Spring 2025', pg_temp.call_as(lead_sub,  format(themes, spring25)), pg_temp.expected(spring25)),
    ('teacher', 'Fall 2024',   pg_temp.call_as(teach_sub, format(themes, fall24)),   pg_temp.expected(fall24)),
    ('lead',    'Fall 2024',   pg_temp.call_as(lead_sub,  format(themes, fall24)),   pg_temp.expected(fall24));

  -- The shape, and the demo rule's promise for the current cycle.
  j := pg_temp.call_as(teach_sub, format(themes, fall25))::jsonb;
  select format('%s tags, the presets: %s; domains %s; %s shown, %s hidden but on a record',
           jsonb_array_length(j -> 'strengths'),
           ((select array_agg(e ->> 'tag' order by e ->> 'tag' collate "C") from jsonb_array_elements(j -> 'strengths') e)
             = (select array_agg(x order by x collate "C") from unnest(presets) x))::text,
           (select string_agg(e ->> 'domain', ',' order by o) from jsonb_array_elements(j -> 'domains') with ordinality d(e, o)),
           (select (count(*) >= 4)::text from jsonb_array_elements(j -> 'strengths') e where e ->> 'count' is not null),
           (select (count(*) >= 1)::text from jsonb_array_elements(j -> 'strengths') e
             where e ->> 'count' is null
               and exists (select 1 from public.conversation_logs l
                            where l.cycle_id = fall25 and l.status = 'submitted' and l.strength_tags ? (e ->> 'tag'))))
    into got;
  insert into _042_checks (who, label, actual, expected) values
    ('teacher', 'Fall 2025''s shape', got,
     '16 tags, the presets: true; domains CLASSROOM,PLANNING,COMMUNICATION,ASSESSMENT,CELEBRATIONS; '
     'true shown, true hidden but on a record'),
    ('teacher', 'Celebrations (no records)', pg_temp.call_as(teach_sub, format(one_dom, fall25, 'CELEBRATIONS')), 'null');

  -- 2. A count under 5 is null; at 5 it shows. The first preset on 1-4 submitted records of Fall 2025 gets one more.
  select x into got from unnest(presets) x
   where (select count(*) from public.conversation_logs l
           where l.cycle_id = fall25 and l.status = 'submitted' and l.strength_tags ? x) = 4
   order by x collate "C" limit 1;
  if got is null then
    raise exception '042_verify: no preset is on exactly 4 Fall 2025 records (is 042 applied?)';
  end if;
  insert into _042_checks (who, label, actual, expected) values
    ('teacher', format('%s on 4 records', got), pg_temp.call_as(teach_sub, format(one_tag, fall25, got)), 'null');
  update public.conversation_logs
     set strength_tags = coalesce(strength_tags, '[]'::jsonb) || jsonb_build_array(got)
   where id = (select id from public.conversation_logs
                where cycle_id = fall25 and status = 'submitted' and not coalesce(strength_tags ? got, false)
                  and jsonb_array_length(coalesce(strength_tags, '[]'::jsonb)) < 12
                order by id limit 1);
  insert into _042_checks (who, label, actual, expected) values
    ('teacher', format('%s on 5 records', got), pg_temp.call_as(teach_sub, format(one_tag, fall25, got)), '5'),
    ('teacher', 'Fall 2025 after the change', pg_temp.call_as(teach_sub, format(themes, fall25)), pg_temp.expected(fall25));

  -- 3. A custom tag is never listed, nor a preset in another case; a draft never counts.
  before := pg_temp.call_as(teach_sub, format(themes, fall25));
  update public.conversation_logs
     set strength_tags = coalesce(strength_tags, '[]'::jsonb) || '["A tag of my own", "classroom presence"]'::jsonb
   where id in (select id from public.conversation_logs where cycle_id = fall25 and status = 'submitted'
                 order by id limit 6);
  insert into _042_checks (who, label, actual, expected) values
    ('teacher', 'custom tags on 6 records', pg_temp.call_as(teach_sub, format(themes, fall25)), before),
    ('teacher', 'a custom tag listed',
     pg_temp.call_as(teach_sub, format(one_tag, fall25, 'A tag of my own')), 'missing');
  rec := gen_random_uuid();
  insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                        domain, strategic_tag, status, strength_tags)
  select rec, school_id, id, cycle_id, host_id, visitor_id, visitor_id, domain, strategic_tag, 'draft',
         '["Classroom Presence", "Rubric Clarity", "Mastery Checks"]'::jsonb
    from public.pairings where cycle_id = fall25 and status = 'approved' order by id limit 1;
  insert into _042_checks (who, label, actual, expected) values
    ('teacher', 'a draft with preset tags', pg_temp.call_as(teach_sub, format(themes, fall25)), before);

  -- 4. Under 5 submitted records: all null. A cycle of the demo school: none, then 4, then 5 submitted records,
  --    every one Classroom with "Classroom Presence".
  select array_agg(id order by id) into t
    from (select id from public.profiles where school_id = demo and role = 'teacher' order by id limit 6) x;
  insert into public.cycles (id, school_id, name, status) values (cycle_y, demo, '042_verify cycle', 'complete');
  insert into _042_checks (who, label, actual, expected) values
    ('teacher', 'a cycle with no records', pg_temp.call_as(teach_sub, format(themes, cycle_y)),
     '{"domains": null, "strengths": null, "submitted": null}');
  for i in 1..5 loop
    pair := gen_random_uuid();
    insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, domain, approved_at)
    values (pair, demo, cycle_y, t[1], t[i + 1], 'approved', 'CLASSROOM', now());
    insert into public.conversation_logs (school_id, pairing_id, cycle_id, host_id, visitor_id, logged_by,
                                          domain, status, submitted_at, strength_tags)
    values (demo, pair, cycle_y, t[1], t[i + 1], t[i + 1], 'CLASSROOM', 'submitted', now(),
            '["Classroom Presence"]'::jsonb);
    if i = 4 then
      insert into _042_checks (who, label, actual, expected) values
        ('teacher', 'a cycle with 4 submitted records', pg_temp.call_as(teach_sub, format(themes, cycle_y)),
         '{"domains": null, "strengths": null, "submitted": null}');
    end if;
  end loop;
  insert into _042_checks (who, label, actual, expected) values
    ('teacher', '5 records: submitted',
     pg_temp.call_as(teach_sub, format('select public.school_themes(%L) ->> ''submitted''', cycle_y)), '5'),
    ('teacher', '5 records: Classroom Presence', pg_temp.call_as(teach_sub, format(one_tag, cycle_y, 'Classroom Presence')), '5'),
    ('teacher', '5 records: Discussion Craft', pg_temp.call_as(teach_sub, format(one_tag, cycle_y, 'Discussion Craft')), 'null'),
    ('teacher', '5 records: Classroom', pg_temp.call_as(teach_sub, format(one_dom, cycle_y, 'CLASSROOM')), '5'),
    ('teacher', '5 records: Planning', pg_temp.call_as(teach_sub, format(one_dom, cycle_y, 'PLANNING')), 'null'),
    ('teacher', '5 records, all',  pg_temp.call_as(teach_sub, format(themes, cycle_y)), pg_temp.expected(cycle_y));

  -- 5. The reset puts the tags back as in the snapshot (and removes the cycle above).
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';
  select count(*) into diff from (
    (select id, strength_tags from public.conversation_logs where school_id = demo
     except select id, strength_tags from demo_baseline.conversation_logs)
    union all
    (select id, strength_tags from demo_baseline.conversation_logs
     except select id, strength_tags from public.conversation_logs where school_id = demo)) x;
  insert into _042_checks (who, label, actual, expected) values
    ('service', 'after reset_demo(), tags as in the snapshot', diff::text, '0'),
    ('service', 'tagged records in the snapshot',
     (select (count(*) > 0)::text from demo_baseline.conversation_logs where strength_tags is not null), 'true'),
    ('teacher', 'Fall 2025 after reset_demo()', pg_temp.call_as(teach_sub, format(themes, fall25)), pg_temp.expected(fall25));

  -- 6. Refusals.
  insert into public.schools (id, name) values (school_x, '042_verify other school');
  insert into public.cycles (id, school_id, name, status) values (cycle_x, school_x, '042_verify other cycle', 'active');
  insert into _042_checks (who, label, actual, expected) values
    ('lead',    'another school''s cycle',   pg_temp.call_as(lead_sub, format(themes, cycle_x)), 'refused'),
    ('teacher', 'a cycle that does not exist', pg_temp.call_as(teach_sub, format(themes, gen_random_uuid())), 'refused'),
    ('nobody',  'a login with no profile',   pg_temp.call_as(gen_random_uuid(), format(themes, fall25)), 'refused'),
    ('anon',    'demo cycle',                pg_temp.call_as(null, format(themes, fall25)), 'denied'),
    ('anon',    'may execute',               has_function_privilege('anon', 'public.school_themes(uuid)', 'execute')::text, 'false'),
    ('teacher', 'read conversation_logs',
     pg_temp.call_as(teach_sub, 'select count(*) || '' rows'' from public.conversation_logs where cycle_id = '''
                                || fall25 || ''' and host_id <> ''' || priya || ''' and visitor_id <> ''' || priya || ''''),
     '0 rows');

  -- Another school's teacher: the demo teacher's profile moved to the other school (rolled back).
  update public.profiles set school_id = school_x where id = priya;
  insert into _042_checks (who, label, actual, expected) values
    ('x-teacher', 'demo cycle (another school''s teacher)', pg_temp.call_as(teach_sub, format(themes, fall25)), 'refused'),
    ('x-teacher', 'own school''s cycle (no records)', pg_temp.call_as(teach_sub, format(themes, cycle_x)),
     '{"domains": null, "strengths": null, "submitted": null}');
  -- A profile with no school.
  update public.profiles set school_id = null where id = priya;
  insert into _042_checks (who, label, actual, expected) values
    ('no-school', 'demo cycle (a profile with no school)', pg_temp.call_as(teach_sub, format(themes, fall25)), 'refused');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _042_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 9), rpad(c.label, 44), left(c.actual, 120);
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 9), rpad(c.label, 44), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '042_verify: % check(s) failed', failures;
  end if;
  raise notice '042_verify: all checks passed';
end $$;

rollback;
