-- Test for 022 (the Culture Scan aggregate). Changes nothing: one transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids,
-- so it needs `npm run demo:setup` (live) or scripts/local-db.sh (local). First, as postgres and inside the
-- rolled-back transaction, it removes the survey's non-synthetic answers (a visitor's, until the nightly reset),
-- so the lead's numbers are the 50 synthetic respondents behind CLAUDE.md's "Validated math" reference output.
-- Then it checks the refusals, and that adding a partial and a real respondent moves n, dropped and
-- synthetic_n as the report's listwise drop does. Since 023 the wave 1 survey must be closed for the numbers to
-- be released (the demo's two surveys: demo:setup on live, `scripts/local-db.sh demo-surveys <port>` locally).
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/022_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

do $$
declare
  demo     constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  teach_sub uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000002');
  survey    uuid;
  school_x  uuid := gen_random_uuid();
  survey_x  uuid := gen_random_uuid();
  agg jsonb;  cov jsonb;  got text;  n int;
  failures int := 0;  outcome text;  c record;
begin
  select id into survey from public.surveys where school_id = demo and wave = 1 order by created_at limit 1;
  if lead_sub is null or teach_sub is null or survey is null then
    raise exception '022_verify: demo accounts or the wave 1 survey not found (is the demo set up?)';
  end if;

  -- Fixtures, as postgres: only synthetic answers, and another school with its own survey.
  delete from public.survey_responses where survey_id = survey and not synthetic;
  insert into public.schools (id, name) values (school_x, '022_verify other school');
  insert into public.surveys (id, school_id, name, wave) values (survey_x, school_x, '022_verify other survey', 1);

  -- 1. The lead gets the reference numbers.
  perform set_config('request.jwt.claims', json_build_object('sub', lead_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  agg := public.culture_scan_aggregate(survey);
  execute 'reset role';
  cov := agg -> 'covariance';
  raise notice '022_verify: lead sees %', agg;

  for c in
    select * from (values
      -- 023 adds status, headcount and floor; these five must still be there.
      ('top-level keys present',
       (select string_agg(k, ',' order by k) from jsonb_object_keys(agg) k
         where k in ('covariance', 'dimensions', 'dropped', 'n', 'synthetic_n')),
       'covariance,dimensions,dropped,n,synthetic_n'),
      ('n / dropped / synthetic_n',
       format('%s / %s / %s', agg ->> 'n', agg ->> 'dropped', agg ->> 'synthetic_n'), '50 / 0 / 50'),
      ('dimension order and item counts',
       (select string_agg(format('%s %s', e ->> 'dimension', e ->> 'items'), ', ' order by o)
          from jsonb_array_elements(agg -> 'dimensions') with ordinality x(e, o)),
       'structural 6, relational 9, cognitive 6, efficacy 5'),
      ('means (2 dp)',
       (select string_agg(to_char((e ->> 'mean')::numeric, 'FM0.00'), ' / ' order by o)
          from jsonb_array_elements(agg -> 'dimensions') with ordinality x(e, o)),
       '3.10 / 4.61 / 4.52 / 4.54'),
      ('sd = sqrt(covariance diagonal)',
       (select count(*)::text
          from jsonb_array_elements(agg -> 'dimensions') with ordinality x(e, o)
         where abs((e ->> 'sd')::float8 - sqrt((cov -> (o::int - 1) ->> (o::int - 1))::float8)) > 1e-12),
       '0'),
      ('covariance symmetric (1e-12)',
       (select count(*)::text from generate_series(0, 3) i, generate_series(0, 3) j
         where abs((cov -> i ->> j)::float8 - (cov -> j ->> i)::float8) > 1e-12),
       '0'),
      ('correlations s-r s-c s-e r-c r-e c-e',
       (select string_agg(round(((cov -> i ->> j)::float8
                                 / sqrt((cov -> i ->> i)::float8 * (cov -> j ->> j)::float8))::numeric, 3)::text,
                          ' ' order by i, j)
          from generate_series(0, 3) i, generate_series(0, 3) j where i < j),
       '0.412 0.312 0.260 0.603 0.644 0.575')
    ) v(label, actual, expected)
  loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  lead     %: %', rpad(c.label, 46), c.actual;
    else
      failures := failures + 1;
      raise notice 'FAIL  lead     %: got %, expected %', rpad(c.label, 46), c.actual, c.expected;
    end if;
  end loop;

  -- 2. Refusals, and survey_responses stays unreadable.
  for c in
    select * from (values
      (1, 'teacher', teach_sub, 'aggregate of the school''s survey',
          format('select public.culture_scan_aggregate(%L)', survey),   'refused'),
      (2, 'lead',    lead_sub,  'aggregate of another school''s survey',
          format('select public.culture_scan_aggregate(%L)', survey_x), 'refused'),
      (3, 'lead',    lead_sub,  'aggregate of a survey that does not exist',
          format('select public.culture_scan_aggregate(%L)', gen_random_uuid()), 'refused'),
      (4, 'anon',    null,      'aggregate of the school''s survey',
          format('select public.culture_scan_aggregate(%L)', survey),   'denied'),
      (5, 'lead',    lead_sub,  'read survey_responses',
          'select * from public.survey_responses',                    '0 rows or denied'),
      (6, 'anon',    null,      'read survey_responses',
          'select * from public.survey_responses',                    '0 rows or denied')
    ) v(ord, who, sub, label, stmt, expected)
    order by ord
  loop
    if c.sub is null then
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      execute 'set local role anon';
    else
      perform set_config('request.jwt.claims', json_build_object('sub', c.sub, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
    end if;

    begin
      execute c.stmt;
      get diagnostics n = row_count;
      outcome := n || case when n = 1 then ' row' else ' rows' end;
    exception
      when insufficient_privilege then
        outcome := case when sqlerrm like 'permission denied%' then 'denied' else 'refused' end;
      when others then
        outcome := 'error ' || sqlstate || ': ' || sqlerrm;
    end;
    execute 'reset role';

    if outcome = c.expected or (c.expected = '0 rows or denied' and outcome in ('0 rows', 'denied')) then
      raise notice 'PASS  % %: %', rpad(c.who, 8), rpad(c.label, 46), outcome;
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 8), rpad(c.label, 46), outcome, c.expected;
    end if;
  end loop;

  -- 3. Listwise drop and the synthetic count, as postgres: a respondent who answered only structural items, and
  --    a real (non-synthetic) respondent who answered everything. scored_value follows the survey's rule, so a
  --    scoring trigger (025) stores the same values.
  insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, scored_value, synthetic)
  select survey, demo, '00000000-0000-4000-8000-0000000022a1', id, 4, case when reverse then 3 else 4 end, false
    from public.survey_items where active and dimension = 'structural';
  insert into public.survey_responses (survey_id, school_id, respondent, item_id, raw_value, scored_value, synthetic)
  select survey, demo, '00000000-0000-4000-8000-0000000022a2', id, 5, case when reverse then 2 else 5 end, false
    from public.survey_items where active;

  perform set_config('request.jwt.claims', json_build_object('sub', lead_sub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  agg := public.culture_scan_aggregate(survey);
  execute 'reset role';

  got := format('%s / %s / %s', agg ->> 'n', agg ->> 'dropped', agg ->> 'synthetic_n');
  if got = '51 / 1 / 50' then
    raise notice 'PASS  lead     %: %', rpad('with a partial and a real respondent', 46), got;
  else
    failures := failures + 1;
    raise notice 'FAIL  lead     %: got %, expected 51 / 1 / 50', rpad('with a partial and a real respondent', 46), got;
  end if;

  if failures > 0 then
    raise exception '022_verify: % check(s) failed', failures;
  end if;
  raise notice '022_verify: all checks passed';
end $$;

rollback;
