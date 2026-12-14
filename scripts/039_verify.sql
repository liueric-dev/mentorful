-- Test for 039 (teachers see their school's Culture Scan scores). Changes nothing: one transaction, rolled back.
--
-- Signs in as the demo school lead (Imani Ellis) and the demo teacher (Priya Shah) by their fixed profile ids, so
-- it needs `npm run demo:setup` (live) or scripts/local-db.sh (local). First, as service_role and inside the
-- rolled-back transaction, it calls reset_demo(), so the demo school holds only its synthetic answers. It pins no
-- survey: the expected one is found at run time as the demo school's latest released survey, by calling
-- culture_scan_aggregate() as the lead on each demo survey in the report's newest-first order (task 34's closed
-- follow-up wave 2, 46 respondents; wave 1, 50, before it). No count is assumed: the probes copy that survey's
-- complete respondents, and a released survey has at least 30. Then:
--
--   * the teacher gets that survey: its id and wave, the lead's n and synthetic_n, the four means equal to the
--     lead's within 1e-12, in 023's dimension order, and nothing else (no SD, no covariance)
--   * the lead calling it gets the same answer
--   * a newer survey that is open, holding every complete respondent of the expected one, is not returned;
--     closed, it is, with the same n (the newest released wins)
--   * newer surveys closed below the floor (10 respondents) and with 4 respondents (P1) are not returned
--   * the teacher moved to another school (rolled back): jsonb null, then that school's own released survey (30
--     respondents, headcount 1, floor 30), never the demo's
--   * refusals: no school (42501), no linked profile (42501), anon (no privilege)
--
-- Run as postgres:
--
--   psql "<connection string>" -X -f scripts/039_verify.sql
--
-- Prints PASS or FAIL per check and ends with an error if any failed.

begin;

-- Runs one statement as a signed-in user (p_sub) or as anon (p_sub null) and returns its single text value, or
-- "refused" (42501 raised by the function), "denied" (no privilege) or the error. SQL null comes back as "<null>".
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
    got := coalesce(got, '<null>');
  exception
    when insufficient_privilege then
      got := case when sqlerrm like 'permission denied%' then 'denied' else 'refused' end;
    when others then
      got := 'error ' || sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  return got;
end $$;

-- Copies p_n complete respondents (every active question answered) of survey p_src into survey p_dst under new
-- respondent ids (respondent and item are unique together across surveys); p_n null copies all of them. 026 and
-- 025 set the school and score from the target survey. Complete only, so the copy's n is exactly the number copied.
create function pg_temp.copy_respondents(p_src uuid, p_dst uuid, p_n int) returns void language sql as $$
  with picked as materialized (
    select respondent, gen_random_uuid() as fresh
      from (select r.respondent
              from public.survey_responses r join public.survey_items i on i.id = r.item_id and i.active
             where r.survey_id = p_src
             group by r.respondent
            having count(distinct r.item_id) = (select count(*) from public.survey_items where active)) d
     order by respondent
     limit p_n
  )
  insert into public.survey_responses (survey_id, respondent, item_id, raw_value, synthetic)
  select p_dst, p.fresh, r.item_id, r.raw_value, r.synthetic
    from public.survey_responses r join picked p using (respondent)
   where r.survey_id = p_src;
$$;

create temp table _039_checks (ord serial, who text, label text, actual text, expected text) on commit drop;

do $$
declare
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  priya     constant uuid := 'd3300000-0000-4000-8000-000000000002';
  lead_sub  uuid := (select auth_user_id from public.profiles where id = lead);
  teach_sub uuid := (select auth_user_id from public.profiles where id = priya);
  mine_q    constant text := 'select public.school_culture_scan()::text';
  -- "survey_id wave n", or the whole answer when it is not an object.
  pick_q    constant text := 'select case when jsonb_typeof(j) = ''object'' then format(''%s w%s n%s'', '
                             'j ->> ''survey_id'', coalesce(j ->> ''wave'', ''-''), j ->> ''n'') else j::text end '
                             'from (select public.school_culture_scan() j) x';
  sv        record;
  agg       jsonb;
  mine      jsonb;
  expected  uuid;
  exp_wave  int;
  maxw      int;
  open_p    uuid := gen_random_uuid();
  low_p     uuid := gen_random_uuid();
  four_p    uuid := gen_random_uuid();
  school_x  uuid := gen_random_uuid();
  survey_x  uuid := gen_random_uuid();
  got       text;
begin
  if lead_sub is null or teach_sub is null then
    raise exception '039_verify: demo accounts not found (is the demo set up?)';
  end if;

  -- 0. The seed state: only synthetic answers.
  execute 'set local role service_role';
  perform public.reset_demo();
  execute 'reset role';

  -- The expected survey: the demo's latest released one, as the lead sees it.
  for sv in
    select id, wave from public.surveys where school_id = demo
     order by wave desc nulls last, closes_at desc nulls last, created_at desc nulls last, id
  loop
    got := pg_temp.call_as(lead_sub, format('select public.culture_scan_aggregate(%L)::text', sv.id));
    if got like '{%' and (got::jsonb ->> 'status') = 'released' then
      expected := sv.id;  exp_wave := sv.wave;  agg := got::jsonb;
      exit;
    end if;
  end loop;
  if expected is null then
    raise exception '039_verify: the demo school has no released survey (is the demo set up?)';
  end if;
  raise notice '039_verify: the demo''s latest released survey is % (wave %), n %', expected, exp_wave, agg ->> 'n';

  -- 1. The teacher gets that survey's means, and nothing more.
  mine := pg_temp.call_as(teach_sub, mine_q)::jsonb;
  raise notice '039_verify: the teacher sees %', mine;
  insert into _039_checks (who, label, actual, expected) values
    ('teacher', 'keys',
     (select string_agg(k, ',' order by k) from jsonb_object_keys(mine) k), 'dimensions,n,survey_id,synthetic_n,wave'),
    ('teacher', 'survey and wave',
     format('%s w%s', mine ->> 'survey_id', coalesce(mine ->> 'wave', '-')),
     format('%s w%s', expected, coalesce(exp_wave::text, '-'))),
    ('teacher', 'n / synthetic_n',
     format('%s / %s', mine ->> 'n', mine ->> 'synthetic_n'), format('%s / %s', agg ->> 'n', agg ->> 'synthetic_n')),
    ('teacher', 'dimension order',
     (select string_agg(e ->> 'dimension', ',' order by o)
        from jsonb_array_elements(mine -> 'dimensions') with ordinality x(e, o)),
     'structural,relational,cognitive,efficacy'),
    ('teacher', 'each dimension has only dimension and mean',
     (select string_agg(distinct (select string_agg(k, ',' order by k) from jsonb_object_keys(e) k), ' | ')
        from jsonb_array_elements(mine -> 'dimensions') e),
     'dimension,mean'),
    ('teacher', 'means equal the lead''s (1e-12)',
     (select count(*)::text
        from jsonb_array_elements(mine -> 'dimensions') with ordinality m(e, o)
        join jsonb_array_elements(agg -> 'dimensions') with ordinality l(e, o) using (o)
       where m.e ->> 'dimension' is distinct from l.e ->> 'dimension'
          or abs((m.e ->> 'mean')::float8 - (l.e ->> 'mean')::float8) > 1e-12)
     || ' differ', '0 differ'),
    ('lead', 'the lead gets the same answer', pg_temp.call_as(lead_sub, mine_q), mine::text);

  -- 2. A newer survey, open with every complete respondent of the expected one: not returned. Closed: returned,
  --    with the expected survey's n (the copies are its complete respondents, so n is the same).
  select max(wave) into maxw from public.surveys where school_id = demo;
  maxw := coalesce(maxw, 0);
  insert into public.surveys (id, school_id, name, wave, status, closes_at) values
    (open_p, demo, '039_verify open', maxw + 10, 'active', null);
  perform pg_temp.copy_respondents(expected, open_p, null);
  insert into _039_checks (who, label, actual, expected) values
    ('teacher', 'a newer open survey is not returned',
     pg_temp.call_as(teach_sub, pick_q), format('%s w%s n%s', expected, coalesce(exp_wave::text, '-'), agg ->> 'n'));
  update public.surveys set status = 'closed', closes_at = now() - interval '1 minute' where id = open_p;
  insert into _039_checks (who, label, actual, expected) values
    ('teacher', 'closed, the newer survey is returned',
     pg_temp.call_as(teach_sub, pick_q), format('%s w%s n%s', open_p, maxw + 10, agg ->> 'n'));
  update public.surveys set status = 'active', closes_at = null where id = open_p;

  -- 3. Newer surveys closed below the floor (10) and with 4 respondents (P1): not returned.
  insert into public.surveys (id, school_id, name, wave, status, closes_at) values
    (low_p,  demo, '039_verify below the floor', maxw + 11, 'closed', now() - interval '1 day'),
    (four_p, demo, '039_verify four',            maxw + 12, 'closed', now() - interval '1 day');
  perform pg_temp.copy_respondents(expected, low_p, 10);
  perform pg_temp.copy_respondents(expected, four_p, 4);
  insert into _039_checks (who, label, actual, expected) values
    ('lead', 'the probes as the lead: open / below-floor / below-floor',
     format('%s / %s / %s',
            pg_temp.call_as(lead_sub, format('select public.culture_scan_aggregate(%L) ->> ''status''', open_p)),
            pg_temp.call_as(lead_sub, format('select public.culture_scan_aggregate(%L) ->> ''status''', low_p)),
            pg_temp.call_as(lead_sub, format('select public.culture_scan_aggregate(%L) ->> ''status''', four_p))),
     'open / below-floor / below-floor'),
    ('teacher', 'closed below the floor, or with 4: not returned',
     pg_temp.call_as(teach_sub, pick_q), format('%s w%s n%s', expected, coalesce(exp_wave::text, '-'), agg ->> 'n'));

  -- 4. Another school's member sees their own school's, never the demo's.
  insert into public.schools (id, name) values (school_x, '039_verify other school');
  update public.profiles set school_id = school_x where id = priya;
  insert into _039_checks (who, label, actual, expected) values
    ('x-teacher', 'another school with no released survey', pg_temp.call_as(teach_sub, mine_q), 'null');
  insert into public.surveys (id, school_id, name, wave, status, closes_at) values
    (survey_x, school_x, '039_verify other school''s survey', 1, 'closed', now() - interval '1 day');
  perform pg_temp.copy_respondents(expected, survey_x, 30);
  insert into _039_checks (who, label, actual, expected) values
    ('x-teacher', 'another school''s released survey (floor 30)',
     pg_temp.call_as(teach_sub, pick_q), format('%s w1 n30', survey_x)),
    ('lead', 'the demo lead still gets the demo''s',
     pg_temp.call_as(lead_sub, pick_q), format('%s w%s n%s', expected, coalesce(exp_wave::text, '-'), agg ->> 'n'));

  -- 5. Refusals.
  update public.profiles set school_id = null where id = priya;
  insert into _039_checks (who, label, actual, expected) values
    ('teacher', 'a profile with no school', pg_temp.call_as(teach_sub, mine_q), 'refused');
  update public.profiles set school_id = demo, auth_user_id = null where id = priya;
  insert into _039_checks (who, label, actual, expected) values
    ('teacher', 'a login with no profile', pg_temp.call_as(teach_sub, mine_q), 'refused'),
    ('anon', 'call school_culture_scan()', pg_temp.call_as(null, mine_q), 'denied');
end $$;

do $$
declare
  c record;
  failures int := 0;
begin
  for c in select * from _039_checks order by ord loop
    if c.actual is not distinct from c.expected then
      raise notice 'PASS  % %: %', rpad(c.who, 9), rpad(c.label, 55), left(c.actual, 120);
    else
      failures := failures + 1;
      raise notice 'FAIL  % %: got %, expected %', rpad(c.who, 9), rpad(c.label, 55), c.actual, c.expected;
    end if;
  end loop;
  if failures > 0 then
    raise exception '039_verify: % check(s) failed', failures;
  end if;
  raise notice '039_verify: all checks passed';
end $$;

rollback;
