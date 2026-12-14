-- 042: themes on the teacher dashboard (requirement T2; task 41).
--
-- Teachers see what the school as a whole is noticing and working on in the current cycle, from submitted records,
-- with fixed labels only, never free text (records are pair-private; a school-wide list of free text could carry a
-- colleague's name or a pair's detail):
--
--   public.school_themes(p_cycle uuid) returns jsonb
--     { "submitted": the cycle's submitted records, null under 5 (P1),
--       "strengths": [{tag, count}] for all 16 preset strength tags (TAG_TO_DOMAIN in src/lib/domains.ts): how
--                    many submitted records carry the tag (exact match; custom tags are never counted or shown),
--                    count null under 5 (zero included); ordered by the shown count (nulls last), then tag
--                    (collate "C"), so the order of hidden tags says nothing about their counts,
--       "domains":   [{domain, count}] for all five concern domains in enum order, from the record's own domain,
--                    count null under 5 }
--   strengths and domains are null when submitted is under 5. SECURITY DEFINER, stable, authenticated only;
--   42501 unless the caller has a profile in the cycle's school (my_school_id()), teachers and leads alike (a
--   cycle that does not exist gets the same error). Totals only; conversation_logs stays pair-private (011). No
--   subtraction rule (P14) for the domains: /admin already shows pairings per domain unhidden.
--
-- Demo data. The demo's sample records had no strength tags, so strengths would be empty. Every submitted record
-- of the demo school with null strength_tags gets one or two preset tags of its own domain (none for Celebrations),
-- in public.conversation_logs and demo_baseline.conversation_logs, so reset_demo() keeps them. The rule: a
-- domain's four presets, in TAG_TO_DOMAIN's order, are A, B, C, D; the cycle's submitted records of that domain,
-- in md5(id) order (collate "C"), take the patterns {A}, {B}, {A,B}, {A,C}, {B,D} in turn. The counts depend only
-- on how many records each (cycle, domain) has:
--
--   Fall 2025 (33 records; CLASSROOM 9, PLANNING 9, COMMUNICATION 8, ASSESSMENT 7, CELEBRATIONS 0)
--     shown:  Classroom Presence 6, Unit Architecture 6, Discussion Craft 5, Family Communication 5,
--             Student Conferencing 5, Task Design 5
--     hidden: Feedback Efficiency 4, Rubric Clarity 4, Clear Explanations 2, Pacing and Sequencing 2,
--             Data-Informed Reteach 1, De-escalation and Repair 1, Differentiation Planning 1, Mastery Checks 1,
--             Team Coordination 1, Warm-Strict Culture 1
--   Spring 2025 (26; ASSESSMENT 10, CLASSROOM 6, COMMUNICATION 5, PLANNING 5)
--     shown:  Feedback Efficiency 6, Rubric Clarity 6
--     hidden: Classroom Presence 4, Discussion Craft 3, Family Communication 3, Student Conferencing 3,
--             Task Design 3, Unit Architecture 3, Data-Informed Reteach 2, Mastery Checks 2, Clear Explanations 1,
--             De-escalation and Repair 1, Differentiation Planning 1, Pacing and Sequencing 1, Team Coordination 1,
--             Warm-Strict Culture 1
--   Fall 2024 (18; CLASSROOM 8, COMMUNICATION 5, PLANNING 5)
--     shown:  Classroom Presence 5, Discussion Craft 5
--     hidden: Family Communication 3, Student Conferencing 3, Task Design 3, Unit Architecture 3,
--             Clear Explanations 1, De-escalation and Repair 1, Differentiation Planning 1, Pacing and Sequencing 1,
--             Team Coordination 1, Warm-Strict Culture 1
--
-- Fall 2025 (the current cycle) shows exactly six, the dashboard card's limit.
--
-- Preflight: the demo school is at its seed state after 041 (3 cycles, 78 pairings, 77 records, all submitted, no
-- pairing that isn't approved, 53 profiles, the admins Morgan Reyes and Imani Ellis, the snapshot holding 3 / 78 /
-- 77, and public equal to the snapshot, strength_tags included). Then either no record this script tags carries
-- tags (they are tagged) or every one already carries exactly its tags in both places (nothing is written).
-- Anything else is refused: call reset_demo() first. Passes whether or not 043 is applied (it reads no
-- activity_times and does not check reset_demo()'s body).
--
-- Apply on live after 041, right after a reset_demo(). No new column and no new visitor write (rule 9): a
-- visitor's own tags on a new record are already undone by the reset. Re-running 041 after it still passes (its
-- rows in public and the snapshot stay equal). Asserts its end state; safe to re-run. Ends with a schema cache
-- reload. Test: scripts/042_verify.sql (rolled back), and 021_verify, 035_verify, 041_verify.

begin;

-- The 16 preset strength tags with their domain and their place (0-3) in the domain's preset list, in
-- TAG_TO_DOMAIN's order (src/lib/domains.ts). src/lib/school-themes.test.ts holds these rows equal to it.
create temporary table _042_preset (
  tag    text primary key,
  domain text not null,
  i      int  not null
) on commit drop;
insert into _042_preset (tag, domain, i) values
  ('Classroom Presence', 'CLASSROOM', 0),
  ('Discussion Craft', 'CLASSROOM', 1),
  ('Clear Explanations', 'CLASSROOM', 2),
  ('Warm-Strict Culture', 'CLASSROOM', 3),
  ('Unit Architecture', 'PLANNING', 0),
  ('Task Design', 'PLANNING', 1),
  ('Pacing and Sequencing', 'PLANNING', 2),
  ('Differentiation Planning', 'PLANNING', 3),
  ('Family Communication', 'COMMUNICATION', 0),
  ('Student Conferencing', 'COMMUNICATION', 1),
  ('Team Coordination', 'COMMUNICATION', 2),
  ('De-escalation and Repair', 'COMMUNICATION', 3),
  ('Rubric Clarity', 'ASSESSMENT', 0),
  ('Feedback Efficiency', 'ASSESSMENT', 1),
  ('Mastery Checks', 'ASSESSMENT', 2),
  ('Data-Informed Reteach', 'ASSESSMENT', 3);

-- The five patterns, by slot (rank mod 5): {A}, {B}, {A,B}, {A,C}, {B,D}.
create temporary table _042_pattern (slot int not null, i int not null) on commit drop;
insert into _042_pattern (slot, i) values (0, 0), (1, 1), (2, 0), (2, 1), (3, 0), (3, 2), (4, 1), (4, 3);

-- Each submitted record of the demo school (from the snapshot, which public must equal) and the tags it gets.
create temporary table _042_tags (
  id   uuid primary key,
  tags jsonb not null
) on commit drop;

-- 1. Preflight, then the tags (or nothing, if they are already in).
do $$
declare
  demo    constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead    constant uuid := 'd3300000-0000-4000-8000-000000000001';
  morgan  constant uuid := 'debf36dc-b98d-4d38-876b-6238af9eaf24';   -- Morgan Reyes, the seed's sample admin
  got text;  expected_admins text;  diff int;  n_targets int;  n_null int;  n_done int;
  n_cycles int; n_pairings int; n_logs int; n_drafts int; n_pending int; n_profiles int;
begin
  if to_regclass('demo_baseline.roster') is null or to_regclass('demo_baseline.surveys') is null
     or to_regclass('demo_baseline.conversation_logs') is null
     or to_regprocedure('public.reset_demo()') is null then
    raise exception '042: reset_demo() or demo_baseline is missing. Apply 035, 027, 038 and 041 first.';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'conversation_logs' and column_name = 'strength_tags')
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'demo_baseline' and table_name = 'conversation_logs'
                       and column_name = 'strength_tags') then
    raise exception '042: conversation_logs.strength_tags is missing (034, 035)';
  end if;

  -- The seed state after 041.
  select count(*) into n_cycles   from public.cycles            where school_id = demo;
  select count(*) into n_pairings from public.pairings          where school_id = demo;
  select count(*) into n_logs     from public.conversation_logs where school_id = demo;
  select count(*) into n_drafts   from public.conversation_logs where school_id = demo and status is distinct from 'submitted';
  select count(*) into n_pending  from public.pairings          where school_id = demo and status is distinct from 'approved';
  select count(*) into n_profiles from public.profiles          where school_id = demo;
  if (n_cycles, n_pairings, n_logs, n_drafts, n_pending, n_profiles) is distinct from (3, 78, 77, 0, 0, 53) then
    raise exception '042: the demo school is not in its seed state (cycles %, pairings %, records %, unsubmitted '
                    'records %, pairings not approved %, profiles %). Expected 3, 78, 77, 0, 0, 53. '
                    'Call reset_demo() first.',
      n_cycles, n_pairings, n_logs, n_drafts, n_pending, n_profiles;
  end if;
  if (select count(*) from demo_baseline.cycles) <> 3 or (select count(*) from demo_baseline.pairings) <> 78
     or (select count(*) from demo_baseline.conversation_logs) <> 77 then
    raise exception '042: the snapshot does not hold 3 / 78 / 77. Apply 041 first.';
  end if;

  select string_agg(id::text, ',' order by id) into got
    from public.profiles where school_id = demo and role = 'admin';
  select string_agg(id::text, ',' order by id) into expected_admins
    from public.profiles where id in (lead, morgan);
  if got is distinct from expected_admins then
    raise exception '042: the demo school''s admins are [%], expected Morgan Reyes and Imani Ellis. '
                    'Call reset_demo() first.', got;
  end if;

  select count(*) into diff from (
    (select to_jsonb(c) from public.cycles c where school_id = demo except select to_jsonb(b) from demo_baseline.cycles b)
    union all
    (select to_jsonb(b) from demo_baseline.cycles b except select to_jsonb(c) from public.cycles c where school_id = demo)
    union all
    (select to_jsonb(p) from public.pairings p where school_id = demo except select to_jsonb(b) from demo_baseline.pairings b)
    union all
    (select to_jsonb(b) from demo_baseline.pairings b except select to_jsonb(p) from public.pairings p where school_id = demo)
    union all
    (select to_jsonb(l) from public.conversation_logs l where school_id = demo
     except select to_jsonb(b) from demo_baseline.conversation_logs b)
    union all
    (select to_jsonb(b) from demo_baseline.conversation_logs b
     except select to_jsonb(l) from public.conversation_logs l where school_id = demo)) x;
  if diff > 0 then
    raise exception '042: cycles, pairings or records differ from the snapshot (% rows, strength_tags included). '
                    'Call reset_demo() first.', diff;
  end if;

  -- The tags each record gets (see the header).
  insert into _042_tags (id, tags)
  select r.id, jsonb_agg(p.tag order by p.i)
    from (select l.id, l.domain::text as domain,
                 (row_number() over (partition by l.cycle_id, l.domain order by md5(l.id::text) collate "C")) - 1 as k
            from demo_baseline.conversation_logs l
           where l.school_id = demo and l.status = 'submitted') r
    join _042_pattern s on s.slot = r.k % 5
    join _042_preset p on p.domain = r.domain and p.i = s.i
   group by r.id;

  select count(*) into n_targets from _042_tags;
  select count(*) into n_null
    from _042_tags t
    join public.conversation_logs l on l.id = t.id
    join demo_baseline.conversation_logs b on b.id = t.id
   where l.strength_tags is null and b.strength_tags is null;
  select count(*) into n_done
    from _042_tags t
    join public.conversation_logs l on l.id = t.id
    join demo_baseline.conversation_logs b on b.id = t.id
   where l.strength_tags = t.tags and b.strength_tags = t.tags;

  if n_targets = 0 then
    raise exception '042: no demo record to tag';
  end if;

  if n_done = n_targets then
    raise notice '042: the demo records already carry their tags (% records); nothing written', n_targets;
    return;
  end if;
  if n_null <> n_targets then
    raise exception '042: of the % records to tag, % have no tags and % carry exactly theirs. Call reset_demo() first.',
      n_targets, n_null, n_done;
  end if;

  -- 2. The tags: public first, then the snapshot from public.
  update public.conversation_logs l set strength_tags = t.tags from _042_tags t where l.id = t.id;
  update demo_baseline.conversation_logs b set strength_tags = l.strength_tags
    from public.conversation_logs l
   where l.id = b.id and l.id in (select id from _042_tags);

  perform set_config('mentorful.wrote_042', 'yes', true);
  raise notice '042: tagged % demo records in public and demo_baseline', n_targets;
end $$;

-- 3. The themes.
create or replace function public.school_themes(p_cycle uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  -- The 16 preset strength tags, in TAG_TO_DOMAIN's order (src/lib/domains.ts; 013 spells the same list out).
  -- src/lib/school-themes.test.ts holds this list equal to TAG_TO_DOMAIN's keys: keep the two in step.
  presets constant text[] := array[
    'Classroom Presence', 'Discussion Craft', 'Clear Explanations', 'Warm-Strict Culture',
    'Unit Architecture', 'Task Design', 'Pacing and Sequencing', 'Differentiation Planning',
    'Family Communication', 'Student Conferencing', 'Team Coordination', 'De-escalation and Repair',
    'Rubric Clarity', 'Feedback Efficiency', 'Mastery Checks', 'Data-Informed Reteach'
  ];
  school     uuid := public.my_school_id();
  n_sub      int;
  strengths  jsonb;
  domains    jsonb;
begin
  if school is null
     or not exists (select 1 from public.cycles c where c.id = p_cycle and c.school_id = school) then
    raise exception 'school_themes: not a cycle of your school' using errcode = '42501';
  end if;

  select count(*) into n_sub
    from public.conversation_logs l
   where l.cycle_id = p_cycle and l.school_id = school and l.status = 'submitted';

  if n_sub < 5 then
    return jsonb_build_object('submitted', null, 'strengths', null, 'domains', null);
  end if;

  select jsonb_agg(jsonb_build_object('tag', t.tag, 'count', t.shown) order by t.shown desc nulls last, t.tag collate "C")
    into strengths
    from (select p.tag,
                 case when count(l.id) < 5 then null else count(l.id) end as shown
            from unnest(presets) as p(tag)
            left join public.conversation_logs l
              on l.cycle_id = p_cycle and l.school_id = school and l.status = 'submitted'
             and jsonb_typeof(l.strength_tags) = 'array' and l.strength_tags ? p.tag
           group by p.tag) t;

  select jsonb_agg(jsonb_build_object('domain', d.domain, 'count', d.shown) order by d.ord)
    into domains
    from (select e.domain, e.ord,
                 case when count(l.id) < 5 then null else count(l.id) end as shown
            from unnest(enum_range(null::public.concern_domain)) with ordinality as e(domain, ord)
            left join public.conversation_logs l
              on l.cycle_id = p_cycle and l.school_id = school and l.status = 'submitted' and l.domain = e.domain
           group by e.domain, e.ord) d;

  return jsonb_build_object('submitted', n_sub, 'strengths', strengths, 'domains', domains);
end $$;

revoke execute on function public.school_themes(uuid) from public, anon;
grant   execute on function public.school_themes(uuid) to authenticated;

comment on function public.school_themes(uuid) is
  'Themes for one cycle of the caller''s school (T2, task 41): submitted records per preset strength tag (the 16 '
  'of TAG_TO_DOMAIN; custom tags never counted) and per concern domain, each count null under 5 (P1); all null '
  'under 5 submitted records. Any member of the school (teachers and leads); totals only.';

-- 4. Assert the end state (whether or not this run wrote anything).
do $$
declare
  demo  constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fn    constant regprocedure := 'public.school_themes(uuid)';
  ok    boolean;  got text;  diff int;  cy record;
begin
  select p.prosecdef and p.provolatile = 's'
         and coalesce('search_path=public, pg_temp' = any (p.proconfig), false)
    into ok from pg_proc p where p.oid = fn;
  if not ok then
    raise exception '042: school_themes is not a stable SECURITY DEFINER with a fixed search_path';
  end if;
  if has_function_privilege('anon', fn, 'execute') then
    raise exception '042: anon can execute school_themes';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception '042: PUBLIC can execute school_themes';
  end if;
  if not has_function_privilege('authenticated', fn, 'execute') then
    raise exception '042: authenticated cannot execute school_themes';
  end if;

  -- The gate is there: with no signed-in user (as here), the call is refused.
  begin
    perform public.school_themes('16ddcc27-4ccf-5879-8ede-2d13f22376a1');
    raise exception '042: school_themes answered a caller with no profile';
  exception when insufficient_privilege then
    null;
  end;

  -- The demo school's records equal the snapshot, strength_tags included.
  select count(*) into diff from (
    (select to_jsonb(l) from public.conversation_logs l where school_id = demo
     except select to_jsonb(b) from demo_baseline.conversation_logs b)
    union all
    (select to_jsonb(b) from demo_baseline.conversation_logs b
     except select to_jsonb(l) from public.conversation_logs l where school_id = demo)) x;
  if diff > 0 then raise exception '042: % records differ between public and the snapshot', diff; end if;

  -- Every submitted record has one or two preset tags of its own domain; Celebrations records none.
  select string_agg(l.id::text, ', ') into got
    from demo_baseline.conversation_logs l
   where l.status = 'submitted'
     and case when l.domain = 'CELEBRATIONS' or l.domain is null then l.strength_tags is not null
              else l.strength_tags is null or jsonb_typeof(l.strength_tags) <> 'array'
                   or jsonb_array_length(l.strength_tags) not between 1 and 2
                   or exists (select 1 from jsonb_array_elements_text(l.strength_tags) t(tag)
                               where not exists (select 1 from _042_preset p
                                                  where p.tag = t.tag and p.domain = l.domain::text))
         end;
  if got is not null then raise exception '042: records not tagged as the rule says: %', got; end if;

  -- The counts per cycle, from the snapshot, as listed in the header (raw counts; school_themes hides under 5).
  for cy in
    select * from (values
      ('16ddcc27-4ccf-5879-8ede-2d13f22376a1'::uuid, 'Fall 2025',
       'Classroom Presence 6, Unit Architecture 6, Discussion Craft 5, Family Communication 5, Student Conferencing 5, '
       'Task Design 5, Feedback Efficiency 4, Rubric Clarity 4, Clear Explanations 2, Pacing and Sequencing 2, '
       'Data-Informed Reteach 1, De-escalation and Repair 1, Differentiation Planning 1, Mastery Checks 1, '
       'Team Coordination 1, Warm-Strict Culture 1; CLASSROOM 9, PLANNING 9, COMMUNICATION 8, ASSESSMENT 7'),
      ('d3300000-0041-4000-8000-000000000002'::uuid, 'Spring 2025',
       'Feedback Efficiency 6, Rubric Clarity 6, Classroom Presence 4, Discussion Craft 3, Family Communication 3, '
       'Student Conferencing 3, Task Design 3, Unit Architecture 3, Data-Informed Reteach 2, Mastery Checks 2, '
       'Clear Explanations 1, De-escalation and Repair 1, Differentiation Planning 1, Pacing and Sequencing 1, '
       'Team Coordination 1, Warm-Strict Culture 1; CLASSROOM 6, PLANNING 5, COMMUNICATION 5, ASSESSMENT 10'),
      ('d3300000-0041-4000-8000-000000000001'::uuid, 'Fall 2024',
       'Classroom Presence 5, Discussion Craft 5, Family Communication 3, Student Conferencing 3, Task Design 3, '
       'Unit Architecture 3, Clear Explanations 1, De-escalation and Repair 1, Differentiation Planning 1, '
       'Pacing and Sequencing 1, Team Coordination 1, Warm-Strict Culture 1; CLASSROOM 8, PLANNING 5, COMMUNICATION 5')
    ) t(cycle_id, name, expected)
  loop
    select format('%s; %s',
             (select string_agg(format('%s %s', tag, n), ', ' order by n desc, tag collate "C")
                from (select t.tag, count(*) n
                        from demo_baseline.conversation_logs l
                        cross join lateral jsonb_array_elements_text(l.strength_tags) t(tag)
                       where l.cycle_id = cy.cycle_id and l.status = 'submitted'
                       group by t.tag) s),
             (select string_agg(format('%s %s', domain, n), ', ' order by domain)
                from (select domain, count(*) n from demo_baseline.conversation_logs
                       where cycle_id = cy.cycle_id and status = 'submitted' group by domain) d))
      into got;
    if got is distinct from cy.expected then
      raise exception '042: % reads [%], expected [%]', cy.name, got, cy.expected;
    end if;
  end loop;

  raise notice '042: end state checked (school_themes() gated and closed to anon; 77 records tagged as listed)';
end $$;

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
