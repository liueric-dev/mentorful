-- Test for 023 (the report's floor, small groups and release). Changes nothing: one transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids,
-- and needs the demo's surveys: wave 1 closed with the 50 synthetic respondents, and the open survey (wave 3
-- since task 34; it was wave 2 before). Run `npm run demo:setup` on live, or `scripts/local-db.sh demo-surveys
-- <port>` locally, after 023. As postgres and
-- inside the rolled-back transaction it first removes wave 1's non-synthetic answers, so the numbers are the
-- 50 synthetic respondents behind CLAUDE.md's reference output. Then:
--
--   * wave 1 closed:                         released, reference means, headcount 59, floor 36 (53 and 32 until 046;
--                                            today's count: wave 1's stored headcount, 049, is cleared here)
--   * wave 1 closed by closes_at alone:      released
--   * wave 1 reopened:                       open, counts only (P5)
--   * closed by status alone, 31 roster rows added (headcount 90, floor 54): below-floor, counts only (P2)
--   * a closed survey with 4 respondents:    counts only (P1)
--   * survey_is_open() as anon on open and closed surveys (both closes_at and status), and anon's answer to the
--     closed wave 1 refused while the open survey takes it (through submit_survey() with a code, since 027)
--   * the teacher is refused (42501)
--
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/023_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  wave1     constant uuid := 'ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f';
  open_s    constant uuid := 'd3300000-0000-4000-8000-000000000301';
  small     constant uuid := '00000000-0000-4000-8000-0000000023a1';
  past_s    constant uuid := '00000000-0000-4000-8000-0000000023a2';
  shut_s    constant uuid := '00000000-0000-4000-8000-0000000023a3';
  future_s  constant uuid := '00000000-0000-4000-8000-0000000023a4';
  counts    constant text := 'dropped,floor,headcount,n,status,synthetic_n';
  everything constant text := 'covariance,dimensions,dropped,floor,headcount,n,status,synthetic_n';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  teach_sub uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000002');
  item      uuid := (select id from public.survey_items where active order by position limit 1);
  answers   jsonb := (select jsonb_object_agg(id::text, 4) from public.survey_items where active);
  agg jsonb;  got text;  expected text;  n int;
  failures int := 0;  c record;
begin
  if lead_sub is null or teach_sub is null or item is null then
    raise exception '023_verify: demo accounts or survey items not found (is the demo set up?)';
  end if;
  if not exists (select 1 from public.surveys where id = wave1 and school_id = demo and status = 'closed')
     or not exists (select 1 from public.surveys where id = open_s and school_id = demo and status = 'active') then
    raise exception '023_verify: the demo''s surveys are not set up (run demo:setup, or local-db.sh demo-surveys)';
  end if;

  -- Fixtures, as postgres: only synthetic answers on wave 1; a closed survey with 4 complete respondents; three
  -- surveys for survey_is_open().
  delete from public.survey_responses where survey_id = wave1 and not synthetic;
  -- Since 049 (S14) a closed survey keeps the headcount it closed with. These cases test 023's floor from today's
  -- headcount, so wave 1's stored one is cleared (rolled back); 049_verify tests the stored headcount.
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'surveys' and column_name = 'headcount') then
    execute format('update public.surveys set headcount = null where id = %L', wave1);
  end if;
  insert into public.surveys (id, school_id, name, wave, status, closes_at) values
    (small,    demo, '023_verify four respondents', 9, 'closed', now() - interval '1 day'),
    (past_s,   demo, '023_verify past closes_at',   9, 'active', now() - interval '1 day'),
    (shut_s,   demo, '023_verify status closed',    9, 'closed', null),
    (future_s, demo, '023_verify future closes_at', 9, 'active', now() + interval '1 day');
  insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, scored_value, synthetic)
  select small, demo, r.token, i.id, r.v, case when i.reverse then 7 - r.v else r.v end, true
    from public.survey_items i,
         (values ('00000000-0000-4000-8000-0000000023b1'::uuid, 2), ('00000000-0000-4000-8000-0000000023b2', 3),
                 ('00000000-0000-4000-8000-0000000023b3', 4), ('00000000-0000-4000-8000-0000000023b4', 5)) r(token, v)
   where i.active;

  -- 1. What the lead gets, survey by survey. Each case's setup runs as postgres first; they build on each other.
  for c in
    select * from (values
      (1, 'wave 1 closed (released)', wave1, null,
          'released', everything, '50 / 0 / 50 / 59 / 36'),
      (2, 'wave 1 closed by closes_at alone', wave1,
          format($s$update public.surveys set status = 'active' where id = %L$s$, wave1),
          'released', everything, '50 / 0 / 50 / 59 / 36'),
      (3, 'wave 1 reopened (P5)', wave1,
          format($s$update public.surveys set status = 'active', closes_at = null where id = %L$s$, wave1),
          'open', counts, '50 / 0 / 50 / 59 / 36'),
      (4, 'closed by status, headcount 90 (P2)', wave1,
          format($s$update public.surveys set status = 'closed', closes_at = null where id = %L;
                    insert into public.profiles (id, school_id, email, first_name, last_name, role, is_demo)
                    select gen_random_uuid(), %L, '023verify' || g || '@roster.test', 'Roster', g::text, 'teacher', false
                      from generate_series(1, 31) g$s$, wave1, demo),
          'below-floor', counts, '50 / 0 / 50 / 90 / 54'),
      (5, 'closed survey, 4 respondents (P1)', small, null,
          'below-floor', counts, '4 / 0 / 4 / 90 / 54')
    ) v(ord, label, survey, setup, want_status, want_keys, want_counts)
    order by ord
  loop
    if c.setup is not null then execute c.setup; end if;

    perform set_config('request.jwt.claims', json_build_object('sub', lead_sub, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    agg := public.culture_scan_aggregate(c.survey);
    execute 'reset role';

    got := format('%s; %s; %s',
                  agg ->> 'status',
                  (select string_agg(k, ',' order by k) from jsonb_object_keys(agg) k),
                  format('%s / %s / %s / %s / %s', agg ->> 'n', agg ->> 'dropped', agg ->> 'synthetic_n',
                         agg ->> 'headcount', agg ->> 'floor'));
    expected := format('%s; %s; %s', c.want_status, c.want_keys, c.want_counts);
    if got = expected then
      raise notice 'PASS  lead     %: %', rpad(c.label, 44), got;
    else
      failures := failures + 1;
      raise notice 'FAIL  lead     %: got %, expected %', rpad(c.label, 44), got, expected;
    end if;

    -- The released numbers are 022's: the reference means and a full covariance.
    if c.want_status = 'released' then
      got := format('%s; covariance %s',
                    (select string_agg(to_char((e ->> 'mean')::numeric, 'FM0.00'), ' / ' order by o)
                       from jsonb_array_elements(agg -> 'dimensions') with ordinality x(e, o)),
                    (select count(*) from jsonb_array_elements(agg -> 'covariance') r, jsonb_array_elements(r) v
                      where jsonb_typeof(v) = 'number'));
      if got = '3.10 / 4.61 / 4.52 / 4.54; covariance 16' then
        raise notice 'PASS  lead     %: %', rpad('  means and covariance', 44), got;
      else
        failures := failures + 1;
        raise notice 'FAIL  lead     %: got %, expected 3.10 / 4.61 / 4.52 / 4.54; covariance 16',
                     rpad('  means and covariance', 44), got;
      end if;
    end if;
  end loop;

  -- 2. survey_is_open() as anon, and anon's answers. Wave 1 is closed (by status) from case 4 on.
  for c in
    select * from (values
      (1, 'survey_is_open(the open survey)',
          format('select 1 where public.survey_is_open(%L)', open_s),    '1 row'),
      (2, 'survey_is_open(closes_at in the future)',
          format('select 1 where public.survey_is_open(%L)', future_s),  '1 row'),
      (3, 'survey_is_open(closes_at passed)',
          format('select 1 where public.survey_is_open(%L)', past_s),    '0 rows'),
      (4, 'survey_is_open(status closed)',
          format('select 1 where public.survey_is_open(%L)', shut_s),    '0 rows'),
      (5, 'survey_is_open(a survey that does not exist)',
          format('select 1 where public.survey_is_open(%L)', gen_random_uuid()), '0 rows'),
      (6, 'answer the closed wave 1',
          format('select public.submit_survey(%L, %L, %L)', wave1, public.demo_survey_code(wave1), answers),
          'error P0001: This survey is closed.'),
      (7, 'answer the open survey',
          format('select public.submit_survey(%L, %L, %L)', open_s, public.demo_survey_code(open_s), answers),
          '1 row')
    ) v(ord, label, stmt, want)
    order by ord
  loop
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    execute 'set local role anon';
    begin
      execute c.stmt;
      get diagnostics n = row_count;
      got := n || case when n = 1 then ' row' else ' rows' end;
    exception
      when insufficient_privilege then
        got := case when sqlerrm like 'new row violates%' then 'refused' else 'denied: ' || sqlerrm end;
      when others then
        got := 'error ' || sqlstate || ': ' || sqlerrm;
    end;
    execute 'reset role';

    if got = c.want then
      raise notice 'PASS  anon     %: %', rpad(c.label, 44), got;
    else
      failures := failures + 1;
      raise notice 'FAIL  anon     %: got %, expected %', rpad(c.label, 44), got, c.want;
    end if;
  end loop;

  -- 3. The teacher is refused.
  perform set_config('request.jwt.claims', json_build_object('sub', teach_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.culture_scan_aggregate(open_s);
    got := 'answered';
  exception when insufficient_privilege then
    got := 'refused';
  end;
  execute 'reset role';
  if got = 'refused' then
    raise notice 'PASS  teacher  %: %', rpad('aggregate of the school''s survey', 44), got;
  else
    failures := failures + 1;
    raise notice 'FAIL  teacher  %: got %, expected refused', rpad('aggregate of the school''s survey', 44), got;
  end if;

  if failures > 0 then
    raise exception '023_verify: % check(s) failed', failures;
  end if;
  raise notice '023_verify: all checks passed';
end $$;

rollback;
