-- Test for 041 (two earlier cycles of demo data in the nightly reset's snapshot). Changes nothing: one
-- transaction, rolled back.
--
-- Needs 041 applied (on live, or by scripts/local-db.sh) and the demo accounts. First reset_demo(), so the demo
-- school is in its snapshot state. Then:
--   1. As the demo lead, for each of the three cycles, what /admin reads: completion_totals() school-wide (037;
--      nothing hidden), strategic_alignment() (028, 044), concern_domain_counts() (since 044 every domain, a
--      domain with no records "hidden"; no other count hidden) and conversation_log_count() (014); and the cycles the lead sees, newest first. Fall 2025 is pinned by id and
--      must read as before 041.
--   2. As the demo teacher: her four approved pairings and three records (Fall 2025's one, and the two earlier).
--   3. A bad night: the demo teacher adds a draft on her Spring 2025 pairing (through RLS: the log form no longer
--      offers it, but 017's policy still allows it), the service role edits a Spring 2025 record, adds a pairing
--      to Fall 2025 and deletes Fall 2024 (cascading its 18 pairings and records).
--   4. reset_demo(), and everything is back: 3 / 78 / 77, every row equal to the snapshot, 041's rows by id, the
--      edited record's text, the figures of step 1 again. A second run changes nothing.
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/041_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

-- Runs one statement as a signed-in user and returns its single text value, or the error.
create function pg_temp.call_as(p_sub uuid, p_stmt text) returns text language plpgsql as $$
declare
  got text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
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

create temp table _041_checks (ord serial, label text, actual text, expected text) on commit drop;

-- What the lead reads for one cycle, as one line:
--   "teachers / hosted / visited / debrief / complete / visits hidden {...}; aligned of submitted priority;
--    domains; log count"
create function pg_temp.lead_view(p_sub uuid, p_cycle uuid) returns text language plpgsql as $$
begin
  return pg_temp.call_as(p_sub, format(
    'select format(''%%s / %%s / %%s / %%s / %%s / %%s hidden %%s'', j ->> ''teachers'', '
    'coalesce(j ->> ''hosted'', ''-''), coalesce(j ->> ''visited'', ''-''), coalesce(j ->> ''debrief'', ''-''), '
    'coalesce(j ->> ''complete'', ''-''), j ->> ''visits'', j -> ''hidden'') '
    'from (select public.completion_totals(%L) j) x', p_cycle))
    || '; ' ||
    pg_temp.call_as(p_sub, format(
    'select format(''%%s of %%s %%s'', coalesce(j ->> ''aligned'', ''-''), coalesce(j ->> ''submitted'', ''-''), '
    'j ->> ''priority'') from (select public.strategic_alignment(%L) j) x', p_cycle))
    || '; ' ||
    pg_temp.call_as(p_sub, format(
    'select string_agg(format(''%%s %%s'', domain, coalesce(n::text, ''hidden'')), '', '' '
    'order by domain::text collate "C") from public.concern_domain_counts(%L)', p_cycle))
    || '; ' ||
    pg_temp.call_as(p_sub, format('select public.conversation_log_count(%L)::text', p_cycle));
end $$;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  morgan    constant uuid := 'debf36dc-b98d-4d38-876b-6238af9eaf24';
  fall24    constant uuid := 'd3300000-0041-4000-8000-000000000001';
  spring25  constant uuid := 'd3300000-0041-4000-8000-000000000002';
  fall25    constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  priya_24  constant uuid := 'd3300000-0041-4000-8000-000000001002';   -- Hannah King hosts Priya, Fall 2024
  priya_25  constant uuid := 'd3300000-0041-4000-8000-000000002001';   -- Priya hosts Ethan Johnson, Spring 2025
  edited    constant uuid := 'd3300000-0041-4000-8000-000000012005';   -- Scarlett Lee's record on Hannah King
  lead_sub  uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  teach_sub uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000002');
  -- 57 teachers since 046 (51 before).
  v_fall24   constant text := '57 / 18 / 18 / 18 / 8 / 18 hidden {}; 7 of 18 Belonging; '
                              'ASSESSMENT hidden, CELEBRATIONS hidden, CLASSROOM 8, COMMUNICATION 5, PLANNING 5; 18';
  v_spring25 constant text := '57 / 26 / 26 / 26 / 12 / 26 hidden {}; 13 of 26 Assessment Literacy; '
                              'ASSESSMENT 10, CELEBRATIONS hidden, CLASSROOM 6, COMMUNICATION 5, PLANNING 5; 26';
  v_fall25   constant text := '57 / 32 / 33 / 32 / 14 / 33 hidden {}; 10 of 33 AI Adoption; '
                              'ASSESSMENT 7, CELEBRATIONS hidden, CLASSROOM 9, COMMUNICATION 8, PLANNING 9; 33';
  v_cycles   constant text := 'Fall 2025 active, Spring 2025 complete, Fall 2024 complete';
  cycles_q   constant text := 'select string_agg(name || '' '' || status, '', '' order by ends_at desc) from public.cycles';
  priya_q    constant text := 'select (select count(*) from public.pairings where status = ''approved'') || '' pairings, '' '
                              '|| (select count(*) from public.conversation_logs) || '' records: '' '
                              '|| (select string_agg(split_part(vision, '' '', 1), '' | '' order by submitted_at) '
                              '      from public.conversation_logs where cycle_id <> ''16ddcc27-4ccf-5879-8ede-2d13f22376a1'')';
  v_priya    constant text := '4 pairings, 3 records: Hannah | Priya';
  edited_vision text;  draft uuid := gen_random_uuid();  extra uuid := gen_random_uuid();
  before_text text;  result jsonb;  second jsonb;  failures int := 0;  c record;
begin
  if lead_sub is null or teach_sub is null or to_regclass('demo_baseline.surveys') is null
     or not exists (select 1 from demo_baseline.cycles where id = fall24) then
    raise exception '041_verify: demo accounts or 041''s rows not found (apply 041 first)';
  end if;

  -- 0. The snapshot state.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';
  select vision into edited_vision from public.conversation_logs where id = edited;

  -- 1-2. What the lead and the teacher read.
  insert into _041_checks (label, actual, expected) values
    ('lead: the cycles, newest first', pg_temp.call_as(lead_sub, cycles_q), v_cycles),
    ('lead: Fall 2024', pg_temp.lead_view(lead_sub, fall24), v_fall24),
    ('lead: Spring 2025', pg_temp.lead_view(lead_sub, spring25), v_spring25),
    ('lead: Fall 2025, as before 041', pg_temp.lead_view(lead_sub, fall25), v_fall25),
    ('teacher: her pairings and records', pg_temp.call_as(teach_sub, priya_q), v_priya);

  -- Teachers only (task 37), approved by Morgan Reyes, one record per pairing by its visitor.
  insert into _041_checks (label, actual, expected) values
    ('041 pairings: 44, teachers only, approved by Morgan Reyes',
     (select count(*) || ' / ' || count(*) filter (where h.role = 'teacher' and v.role = 'teacher')
             || ' / ' || count(*) filter (where p.approved_by = morgan)
        from public.pairings p join public.profiles h on h.id = p.host_id join public.profiles v on v.id = p.visitor_id
       where p.id::text like 'd3300000-0041-%'), '44 / 44 / 44'),
    ('041 records: 44, each by its pairing''s visitor',
     (select count(*) || ' / ' || count(*) filter (where l.logged_by = p.visitor_id and l.pairing_id = p.id)
        from public.conversation_logs l join public.pairings p on p.id = l.pairing_id
       where l.id::text like 'd3300000-0041-%'), '44 / 44'),
    ('Priya: once host, once visitor in the earlier cycles',
     (select string_agg(case when host_id = priya then 'host' else 'visitor' end, ', ' order by cycle_id::text collate "C")
        from public.pairings where cycle_id in (fall24, spring25) and priya in (host_id, visitor_id)), 'visitor, host');

  -- 3. A bad night.
  perform set_config('request.jwt.claims', json_build_object('sub', teach_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.conversation_logs (id, school_id, pairing_id, cycle_id, logged_by, host_id, visitor_id, domain,
                                        vision, strategic_tag, status)
  select draft, school_id, id, cycle_id, priya, host_id, visitor_id, domain, 'a late note', strategic_tag, 'draft'
    from public.pairings where id = priya_25;
  execute 'reset role';

  execute 'set local role service_role';
  update public.conversation_logs set vision = 'Edited by a visitor' where id = edited;
  insert into public.pairings (id, school_id, cycle_id, host_id, visitor_id, status, domain, strategic_tag)
  values (extra, demo, fall25, 'a1f4145c-6325-58d6-a5d0-fcf7aa671899', 'e80a0a92-6c69-53ff-87cc-74a75556a971',
          'approved', 'ASSESSMENT', 'AI Adoption');                         -- Hannah King hosts Avery Harris
  -- Since 051 a PD credit request (Priya's, approved) holds Fall 2024 (ON DELETE RESTRICT): delete the requests
  -- first; the reset puts them back.
  if to_regclass('public.pd_credit_requests') is not null then
    execute format('delete from public.pd_credit_requests where cycle_id = %L', fall24);
  end if;
  delete from public.cycles where id = fall24;
  execute 'reset role';

  before_text := format('%s / %s / %s', (select count(*) from public.cycles where school_id = demo),
                        (select count(*) from public.pairings where school_id = demo),
                        (select count(*) from public.conversation_logs where school_id = demo));
  if before_text <> '2 / 61 / 60' then
    raise exception '041_verify: the bad night did not happen as planned (%; expected 2 / 61 / 60)', before_text;
  end if;

  -- 4. The reset.
  execute 'set local role service_role';
  result := public.reset_demo();
  execute 'reset role';
  raise notice '041_verify: reset_demo() returned %', result;

  insert into _041_checks (label, actual, expected) values
    ('after the reset: 3 / 78 / 77',
     format('%s / %s / %s', (select count(*) from public.cycles where school_id = demo),
            (select count(*) from public.pairings where school_id = demo),
            (select count(*) from public.conversation_logs where school_id = demo)), '3 / 78 / 77'),
    ('cycles, pairings and logs identical to the snapshot',
     ((select count(*) from (select * from public.cycles where school_id = demo except select * from demo_baseline.cycles) a)
      + (select count(*) from (select * from demo_baseline.cycles except select * from public.cycles where school_id = demo) b)
      + (select count(*) from (select * from public.pairings where school_id = demo except select * from demo_baseline.pairings) c)
      + (select count(*) from (select * from demo_baseline.pairings except select * from public.pairings where school_id = demo) d)
      + (select count(*) from (select * from public.conversation_logs where school_id = demo
                               except select * from demo_baseline.conversation_logs) e)
      + (select count(*) from (select * from demo_baseline.conversation_logs
                               except select * from public.conversation_logs where school_id = demo) f))::text, '0'),
    ('041''s rows back by id (2 cycles, 44 pairings, 44 records)',
     format('%s / %s / %s', (select count(*) from public.cycles where id::text like 'd3300000-0041-%'),
            (select count(*) from public.pairings where id::text like 'd3300000-0041-%'),
            (select count(*) from public.conversation_logs where id::text like 'd3300000-0041-%')), '2 / 44 / 44'),
    ('the edited record''s text restored',
     ((select vision from public.conversation_logs where id = edited) is not distinct from edited_vision)::text, 'true'),
    ('the draft and the extra pairing gone',
     (select count(*) from public.conversation_logs where id = draft)
       + (select count(*) from public.pairings where id = extra) || '', '0'),
    ('Fall 2024 back with its dates and priority',
     (select format('%s %s %s-%s %s', name, status, starts_at, ends_at, strategic_priority) from public.cycles where id = fall24),
     'Fall 2024 complete 2024-09-03-2024-12-20 Belonging'),
    ('summary: before and after',
     format('%s -> %s', result -> 'before', result -> 'after'),
     '{"logs": 60, "cycles": 2, "pairings": 61} -> {"logs": 77, "cycles": 3, "pairings": 78}'),
    ('lead after the reset: the cycles', pg_temp.call_as(lead_sub, cycles_q), v_cycles),
    ('lead after the reset: Fall 2024', pg_temp.lead_view(lead_sub, fall24), v_fall24),
    ('lead after the reset: Spring 2025', pg_temp.lead_view(lead_sub, spring25), v_spring25),
    ('lead after the reset: Fall 2025', pg_temp.lead_view(lead_sub, fall25), v_fall25),
    ('teacher after the reset', pg_temp.call_as(teach_sub, priya_q), v_priya);

  execute 'set local role service_role';
  second := public.reset_demo();
  execute 'reset role';
  insert into _041_checks (label, actual, expected) values
    ('a second reset changes nothing', (second -> 'before' = second -> 'after')::text, 'true');

  for c in select * from _041_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  %: %', c.label, c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  %: got %, expected %', c.label, coalesce(c.actual, 'null'), c.expected;
    end if;
  end loop;

  if failures > 0 then raise exception '041_verify: % check(s) failed', failures; end if;
  raise notice '041_verify: all checks passed';
end $$;

rollback;
