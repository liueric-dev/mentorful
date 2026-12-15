-- Test for 051 (PD credit requests, H7, P19; task 48). Changes nothing: one transaction, rolled back. Runs against
-- live (read only in effect) or scripts/local-db.sh (local). First, as service_role, it calls reset_demo(), so
-- the demo school is in its seed state with its three requests (Priya's Fall 2024 approved by Morgan Reyes;
-- Grace's and Liam's Fall 2025 sent). Then:
--   * as Priya (the demo teacher): sends Fall 2025 (one record, 75 minutes); is refused Spring 2025 once its end
--     date is moved past today (22023); is refused Fall 2025 again while it is sent (23505); withdraws it and
--     sends again; is refused Fall 2024 (no new hours, 22023); is refused another school's cycle (42501);
--   * as Imani Ellis (the demo lead): reads the sent requests; is refused returning Grace's without a note, with
--     a blank one or a 501-character one; returns it with a note; approves Liam's and is refused deciding it
--     twice; is refused an approval with a note and a decision that is neither;
--   * as Grace Clark (linked for the test to the first login): resends Fall 2025, covering all three records
--     again (none is in a sent or approved request);
--   * refusals: Priya reads no other teacher's request and can't decide or withdraw another's; anon is denied
--     the three functions and the table; no API role inserts, updates or deletes directly;
--   * rules: a record with 0 minutes is never in records (Priya's Spring 2025 record with its debrief cleared);
--     deleting a cycle with a request is refused (23503);
--   * the reset: the three baseline rows are back exactly, pd_requests_deleted counts the rest, and a second
--     run deletes none.
--
--   psql "<connection string>" -X -f scripts/051_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

-- Runs one statement as a signed-in user (p_sub) or as anon (p_sub null) and returns its single text value, or
-- "refused" (42501 from a policy or the function), "denied" (no privilege) or "error <sqlstate>".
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

-- A request as "status minutes [role partner minutes, ...]".
create function pg_temp.req(p_id uuid) returns text language sql stable as $$
  select format('%s %s [%s]', status, minutes,
                (select string_agg(format('%s %s %s', v ->> 'role', v ->> 'partner_name', v ->> 'minutes'), ', '
                                   order by ord)
                   from jsonb_array_elements(records) with ordinality e(v, ord)))
    from public.pd_credit_requests where id = p_id;
$$;

-- Requests of the demo school that differ from the snapshot, both ways.
create function pg_temp.baseline_diff() returns int language sql stable as $$
  select count(*)::int from (
    (select to_jsonb(q) from public.pd_credit_requests q where school_id = 'a0000000-0000-0000-0000-000000000001'
     except select to_jsonb(b) from demo_baseline.pd_credit_requests b)
    union all
    (select to_jsonb(b) from demo_baseline.pd_credit_requests b
     except select to_jsonb(q) from public.pd_credit_requests q)) x;
$$;

create temp table _051_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall24    constant uuid := 'd3300000-0041-4000-8000-000000000001';
  spring25  constant uuid := 'd3300000-0041-4000-8000-000000000002';
  fall25    constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  grace     constant uuid := '580d4475-12d0-5e91-9c65-2a622a314b71';
  morgan    constant uuid := 'debf36dc-b98d-4d38-876b-6238af9eaf24';
  priya_req constant uuid := 'd3300000-0051-4000-8000-000000000001';
  grace_req constant uuid := 'd3300000-0051-4000-8000-000000000002';
  liam_req  constant uuid := 'd3300000-0051-4000-8000-000000000003';
  ethan_rec constant uuid := 'd3300000-0041-4000-8000-000000012001';   -- Priya hosts Ethan, Spring 2025, 25 min
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  priya_sub uuid := (select auth_user_id from public.profiles where id = priya);
  grace_sub uuid := coalesce((select auth_user_id from public.profiles where id = morgan),
                             (select id from auth.users order by created_at limit 1));
  sent_id   text;  again_id text;  grace_new text;
  expected_deleted int;  result jsonb;  second jsonb;  got text;
begin
  if lead_sub is null or priya_sub is null or grace_sub is null
     or to_regclass('public.pd_credit_requests') is null then
    raise exception '051_verify: demo accounts, a login for Grace or pd_credit_requests not found (apply 051?)';
  end if;

  -- 0. The seed state; Grace signs in for this test with the first login (Morgan's, unlinked meanwhile).
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';
  update public.profiles set auth_user_id = null where auth_user_id = grace_sub;
  update public.profiles set auth_user_id = grace_sub where id = grace;

  insert into _051_checks (who, label, actual, expected) values
    ('postgres', 'the baseline: 3 requests, equal to the snapshot',
     (select count(*) from public.pd_credit_requests where school_id = demo) || ', ' || pg_temp.baseline_diff(), '3, 0'),
    ('postgres', 'Priya''s Fall 2024', pg_temp.req(priya_req), 'approved 65 [visited Hannah King 65]'),
    ('postgres', 'Grace''s Fall 2025', pg_temp.req(grace_req),
     'sent 150 [visited Owen Perez 70, hosted Priya Shah 35, hosted Wyatt Lewis 45]'),
    ('postgres', 'Liam''s Fall 2025', pg_temp.req(liam_req), 'sent 140 [hosted Mia Kim 40, visited Ava Patel 100]');

  -- 1. Priya.
  sent_id := pg_temp.call_as(priya_sub, format('select public.send_pd_credit_request(%L)::text', fall25));
  insert into _051_checks (who, label, actual, expected) values
    ('priya', 'sends Fall 2025', (sent_id ~ '^[0-9a-f-]{36}$')::text, 'true'),
    ('priya', 'what Fall 2025 froze',
     case when sent_id ~ '^[0-9a-f-]{36}$' then pg_temp.req(sent_id::uuid) end,
     'sent 75 [visited Grace Clark 75]'),
    ('priya', 'its frozen names',
     (select format('%s / %s / %s / %s', teacher_name, department, cycle_name, academic_year)
        from public.pd_credit_requests where id::text = sent_id),
     (select format('%s %s / %s / %s / %s', p.first_name, p.last_name, p.department, c.name, c.academic_year)
        from public.profiles p, public.cycles c where p.id = priya and c.id = fall25)),
    ('priya', 'its record''s times',
     (select format('%s %s-%s | %s %s-%s', v ->> 'visit_date', v ->> 'visit_start', v ->> 'visit_end',
                    v ->> 'debrief_date', v ->> 'debrief_start', v ->> 'debrief_end')
        from public.pd_credit_requests q, jsonb_array_elements(q.records) v where q.id::text = sent_id),
     (select format('%s %s-%s | %s %s-%s', visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end)
        from public.activity_times where log_id = 'd3300000-0000-4000-8000-000000000201'));

  update public.cycles set ends_at = current_date + 30 where id = spring25;
  insert into _051_checks (who, label, actual, expected) values
    ('priya', 'Spring 2025, its end date moved past today',
     pg_temp.call_as(priya_sub, format('select public.send_pd_credit_request(%L)::text', spring25)), 'error 22023');
  update public.cycles set ends_at = '2025-05-30' where id = spring25;

  insert into _051_checks (who, label, actual, expected) values
    ('priya', 'Fall 2025 again while it is sent',
     pg_temp.call_as(priya_sub, format('select public.send_pd_credit_request(%L)::text', fall25)), 'error 23505'),
    ('priya', 'withdraws it',
     pg_temp.call_as(priya_sub, format('select public.withdraw_pd_credit_request(%L)::text', sent_id)), '');
  insert into _051_checks (who, label, actual, expected) values
    ('priya', 'it is gone', (select count(*) from public.pd_credit_requests where id::text = sent_id)::text, '0');
  again_id := pg_temp.call_as(priya_sub, format('select public.send_pd_credit_request(%L)::text', fall25));
  insert into _051_checks (who, label, actual, expected) values
    ('priya', 'sends Fall 2025 again',
     case when again_id ~ '^[0-9a-f-]{36}$' then pg_temp.req(again_id::uuid) else again_id end,
     'sent 75 [visited Grace Clark 75]'),
    ('priya', 'Fall 2024: no new hours (approved)',
     pg_temp.call_as(priya_sub, format('select public.send_pd_credit_request(%L)::text', fall24)), 'error 22023'),
    ('priya', 'a cycle that does not exist',
     pg_temp.call_as(priya_sub, format('select public.send_pd_credit_request(%L)::text', gen_random_uuid())), 'refused'),
    ('priya', 'reads her own requests only',
     pg_temp.call_as(priya_sub, 'select string_agg(status, '','' order by status) from public.pd_credit_requests'),
     'approved,sent'),
    ('priya', 'withdraws Grace''s', pg_temp.call_as(priya_sub,
       format('select public.withdraw_pd_credit_request(%L)::text', grace_req)), 'refused'),
    ('priya', 'decides Liam''s (a teacher)', pg_temp.call_as(priya_sub,
       format('select public.decide_pd_credit_request(%L, ''approve'')::text', liam_req)), 'refused'),
    ('priya', 'inserts directly', pg_temp.call_as(priya_sub,
       'with x as (insert into public.pd_credit_requests (school_id, cycle_id, teacher_id, cycle_name, teacher_name, '
       'minutes, records) select school_id, cycle_id, teacher_id, cycle_name, teacher_name, minutes, records '
       'from public.pd_credit_requests limit 1 returning 1) select count(*)::text from x'), 'denied'),
    ('priya', 'updates directly', pg_temp.call_as(priya_sub,
       'with x as (update public.pd_credit_requests set status = ''approved'' returning 1) select count(*)::text from x'),
     'denied'),
    ('priya', 'deletes directly', pg_temp.call_as(priya_sub,
       'with x as (delete from public.pd_credit_requests returning 1) select count(*)::text from x'), 'denied');

  -- 2. Imani, the demo lead.
  insert into _051_checks (who, label, actual, expected) values
    ('lead', 'reads the sent requests', pg_temp.call_as(lead_sub,
       'select string_agg(teacher_name || '' '' || minutes, '', '' order by teacher_name collate "C") '
       'from public.pd_credit_requests where status = ''sent'''),
     'Grace Clark 150, Liam Rivera 140, Priya Shah 75'),
    ('lead', 'returns Grace''s without a note', pg_temp.call_as(lead_sub,
       format('select public.decide_pd_credit_request(%L, ''return'')::text', grace_req)), 'error 22023'),
    ('lead', 'returns Grace''s with a blank note', pg_temp.call_as(lead_sub,
       format('select public.decide_pd_credit_request(%L, ''return'', %L)::text', grace_req, E' \t ')), 'error 22023'),
    ('lead', 'returns Grace''s with 501 characters', pg_temp.call_as(lead_sub,
       format('select public.decide_pd_credit_request(%L, ''return'', %L)::text', grace_req, repeat('x', 501))),
     'error 22023'),
    ('lead', 'returns Grace''s with a note', pg_temp.call_as(lead_sub,
       format('select public.decide_pd_credit_request(%L, ''return'', %L)::text', grace_req,
              '  Our district needs a second visit for this cycle.  ')), '');
  insert into _051_checks (who, label, actual, expected) values
    ('lead', 'Grace''s, returned',
     (select format('%s | %s | %s | %s', status, decided_by = lead, decided_by_name, note)
        from public.pd_credit_requests where id = grace_req),
     'returned | t | Imani Ellis | Our district needs a second visit for this cycle.'),
    ('lead', 'approves Priya''s with a note', pg_temp.call_as(lead_sub,
       format('select public.decide_pd_credit_request(%L, ''approve'', ''fine'')::text', again_id)), 'error 22023'),
    ('lead', 'a decision that is neither', pg_temp.call_as(lead_sub,
       format('select public.decide_pd_credit_request(%L, ''maybe'')::text', again_id)), 'error 22023'),
    ('lead', 'approves Liam''s', pg_temp.call_as(lead_sub,
       format('select public.decide_pd_credit_request(%L, ''approve'')::text', liam_req)), '');
  insert into _051_checks (who, label, actual, expected) values
    ('lead', 'Liam''s, approved',
     (select format('%s | %s | %s', status, decided_by_name, coalesce(note, '-'))
        from public.pd_credit_requests where id = liam_req), 'approved | Imani Ellis | -'),
    ('lead', 'decides Liam''s twice', pg_temp.call_as(lead_sub,
       format('select public.decide_pd_credit_request(%L, ''return'', ''late'')::text', liam_req)), 'error 22023'),
    ('lead', 'sends (no records)', pg_temp.call_as(lead_sub,
       format('select public.send_pd_credit_request(%L)::text', fall25)), 'error 22023'),
    ('priya', 'withdraws a decided one (Fall 2024)', pg_temp.call_as(priya_sub,
       format('select public.withdraw_pd_credit_request(%L)::text', priya_req)), 'error 22023');

  -- 3. Grace sends again after the return: all three records, none being in a sent or approved request.
  grace_new := pg_temp.call_as(grace_sub, format('select public.send_pd_credit_request(%L)::text', fall25));
  insert into _051_checks (who, label, actual, expected) values
    ('grace', 'resends Fall 2025',
     case when grace_new ~ '^[0-9a-f-]{36}$' then pg_temp.req(grace_new::uuid) else grace_new end,
     'sent 150 [visited Owen Perez 70, hosted Priya Shah 35, hosted Wyatt Lewis 45]'),
    ('grace', 'reads her two requests', pg_temp.call_as(grace_sub,
       'select string_agg(status, '','' order by status) from public.pd_credit_requests'), 'returned,sent');

  -- 4. anon.
  insert into _051_checks (who, label, actual, expected) values
    ('anon', 'send', pg_temp.call_as(null, format('select public.send_pd_credit_request(%L)::text', fall25)), 'denied'),
    ('anon', 'withdraw', pg_temp.call_as(null, format('select public.withdraw_pd_credit_request(%L)::text', grace_req)),
     'denied'),
    ('anon', 'decide', pg_temp.call_as(null,
       format('select public.decide_pd_credit_request(%L, ''approve'')::text', liam_req)), 'denied'),
    ('anon', 'reads the table', pg_temp.call_as(null, 'select count(*)::text from public.pd_credit_requests'), 'denied'),
    ('anon', 'inserts directly', pg_temp.call_as(null,
       'insert into public.pd_credit_requests (school_id) values (null) returning id::text'), 'denied'),
    ('authenticated', 'the private helper', pg_temp.call_as(priya_sub,
       format('select public.pd_credit_records(%L, %L, true)::text', priya, fall25)), 'denied');

  -- 5. Rules. A record with 0 minutes is never in records: Priya hosted Ethan in Spring 2025 (debrief only); with
  --    its debrief cleared, she has nothing to send for it.
  update public.activity_times set debrief_date = null, debrief_start = null, debrief_end = null
   where log_id = ethan_rec;
  insert into _051_checks (who, label, actual, expected) values
    ('postgres', 'a 0-minute record is not in the records',
     (select public.pd_credit_records(priya, spring25, false)::text), '[]'),
    ('priya', 'so Spring 2025 has no new hours',
     pg_temp.call_as(priya_sub, format('select public.send_pd_credit_request(%L)::text', spring25)), 'error 22023');
  begin
    delete from public.cycles where id = fall24;
    got := 'deleted';
  exception when foreign_key_violation then
    got := 'error 23503';
  end;
  insert into _051_checks (who, label, actual, expected) values
    ('postgres', 'deleting a cycle with a request', got, 'error 23503');

  -- 6. The reset.
  select count(*) into expected_deleted from public.pd_credit_requests q
   where q.school_id = demo
     and not exists (select 1 from demo_baseline.pd_credit_requests b where to_jsonb(b) = to_jsonb(q));
  execute 'set local role service_role';
  result := public.reset_demo();
  second := public.reset_demo();
  execute 'reset role';
  insert into _051_checks (who, label, actual, expected) values
    ('reset', 'requests not in the baseline before it (Priya''s, Grace''s two, Liam''s)', expected_deleted::text, '4'),
    ('reset', 'pd_requests_deleted', result ->> 'pd_requests_deleted', expected_deleted::text),
    ('reset', 'the three baseline rows back exactly',
     (select count(*) from public.pd_credit_requests where school_id = demo) || ', ' || pg_temp.baseline_diff(), '3, 0'),
    ('reset', 'Priya''s Spring 2025 times back',
     (select (debrief_date is not null)::text from public.activity_times where log_id = ethan_rec), 'true'),
    ('reset', 'a second run deletes none', second ->> 'pd_requests_deleted', '0');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _051_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 52), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 52), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '051_verify: % check(s) failed', failures;
  end if;
  raise notice '051_verify: all checks passed';
end $$;

rollback;
