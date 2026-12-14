-- Test for 038 (the school lead launches and closes a Culture Scan; the reset removes launched surveys).
-- Changes nothing: one transaction, rolled back.
--
-- Needs task 34's three demo surveys and 038 applied. Fixtures, as postgres and rolled back: a second school
-- (fixed id 03800000-…-09) with a lead of its own. Signs in as the first login, linked inside the transaction to
-- the demo lead (Imani Ellis), the demo teacher (Priya Shah) or the other school's lead (as 027_verify does), and
-- calls as anon and as service_role. Needs at least one row in auth.users. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/038_verify.sql
--
-- Checks, each PASS or FAIL, then one error if any failed:
--   the demo lead: launches wave 4 (open, no close date); a past close date 22023; closing wave 4, the open demo
--     survey and the closed wave 1 all 42501 with the demo message; a direct insert into surveys refused, an
--     update or delete matches nothing (no write path but the functions)
--   the other school's lead: launches wave 1, then wave 2 with a future close date; closes wave 1 (status closed,
--     closes_at now); closing it again 22023; closing the demo's open survey, a missing survey 42501; the demo
--     lead closing this school's survey 42501
--   others: the demo teacher 42501 on both; anon and service_role have no EXECUTE
--   a bad night: answers and an invitation on the launched wave 4, the open demo survey closed and wave 1 renamed
--     by the service key; reset_demo() deletes wave 4 with them (surveys_deleted 1), puts the three demo surveys
--     back as the snapshot has them, leaves the snapshot, the synthetic answers and the other school's surveys;
--     a second reset deletes nothing

begin;

-- Runs one statement as a role and returns its first value, '<none>' (no row), 'denied' (no privilege) or
-- 'error SQLSTATE | message'. Temporary: gone with the session.
create function pg_temp.run(who text, stmt text, me uuid, as_profile uuid) returns text
language plpgsql as $$
declare
  v text;
  n int;
begin
  update public.profiles set auth_user_id = null where auth_user_id = me;
  if who in ('teacher', 'admin') then
    update public.profiles set auth_user_id = me where id = as_profile;
    perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  else
    perform set_config('request.jwt.claims', json_build_object('role', who)::text, true);
    execute format('set local role %I', who);
  end if;
  begin
    execute stmt into v;
    get diagnostics n = row_count;
    v := case when n = 0 then '<none>' else coalesce(v, '<null>') end;
  exception
    when insufficient_privilege then
      v := case when sqlerrm like 'permission denied%' then 'denied' else 'error 42501 | ' || sqlerrm end;
    when others then
      v := 'error ' || sqlstate || ' | ' || sqlerrm;
  end;
  execute 'reset role';
  update public.profiles set auth_user_id = null where auth_user_id = me;
  return v;
end $$;

create temporary table _038v (failures int not null default 0);
insert into _038v values (0);

-- PASS when got equals expected, or when expected ends in '*' and got starts with the rest. 'error X' matches
-- 'error X | message'.
create function pg_temp.check_(label text, got text, expected text) returns void
language plpgsql as $$
begin
  if got = expected or split_part(got, ' | ', 1) = expected
     or (right(expected, 1) = '*' and left(got, length(expected) - 1) = left(expected, length(expected) - 1)) then
    raise notice 'PASS  %: %', rpad(label, 58), left(got, 90);
  else
    update _038v set failures = failures + 1;
    raise notice 'FAIL  %: % (expected %)', rpad(label, 58), got, expected;
  end if;
end $$;

-- A survey as 'wave/status/closes_at set?'.
create function pg_temp.survey_state(p uuid) returns text language sql as $$
  select coalesce((select coalesce(wave::text, '-') || '/' || coalesce(status, '-') || '/' ||
                          case when closes_at is null then 'no close date' else 'closes' end
                     from public.surveys where id = p), 'gone');
$$;

-- The snapshot, as one value.
create function pg_temp.snapshot_fp() returns text language sql as $$
  select count(*) || ':' || md5(string_agg(to_jsonb(b)::text, ',' order by to_jsonb(b)::text collate "C"))
    from demo_baseline.surveys b;
$$;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  demo      constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead      constant uuid := 'd3300000-0000-4000-8000-000000000001';
  teacher   constant uuid := 'd3300000-0000-4000-8000-000000000002';
  wave1     constant uuid := 'ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f';
  follow_up constant uuid := 'd3300000-0000-4000-8000-000000000302';
  open_s    constant uuid := 'd3300000-0000-4000-8000-000000000301';
  school_x  constant uuid := '03800000-0000-4000-8000-000000000009';
  lead_x    constant uuid := '03800000-0000-4000-8000-000000000011';
  demo_msg  constant text := 'error 42501 | Surveys can''t be closed in the demo; a school lead closes them here';
  not_yours constant text := 'error 42501 | That survey isn''t one of your school''s.';
  got text;  launched text;  x1 text;  x2 text;  answers jsonb;  result jsonb;  snap text;
begin
  if me is null then raise exception '038_verify: no auth user; sign in to the app once first'; end if;
  if to_regprocedure('public.launch_survey(timestamptz)') is null or to_regclass('demo_baseline.surveys') is null then
    raise exception '038_verify: apply 038 first';
  end if;
  if (select string_agg(id || ':' || wave || ':' || status, ', ' order by wave)
        from public.surveys where school_id = demo)
     is distinct from format('%s:1:closed, %s:2:closed, %s:3:active', wave1, follow_up, open_s) then
    raise exception '038_verify: the demo''s three surveys are not as task 34 sets them (run reset_demo() first?)';
  end if;

  -- Fixtures, as postgres.
  insert into public.schools (id, name) values (school_x, '038_verify other school');
  insert into public.profiles (id, school_id, email, first_name, last_name, role)
  values (lead_x, school_x, 'lead@038.verify', 'Lead', 'Other', 'admin');
  select jsonb_object_agg(id::text, 1 + (position % 6)) into answers from public.survey_items where active;

  -- The demo lead.
  launched := pg_temp.run('admin', 'select public.launch_survey()', me, lead);
  perform pg_temp.check_('demo lead launches', launched,
    case when launched ~ '^[0-9a-f-]{36}$' then launched else 'a survey id' end);
  perform pg_temp.check_('... the next wave, open, no close date',
    case when launched ~ '^[0-9a-f-]{36}$' then pg_temp.survey_state(launched::uuid) else 'no survey' end,
    '4/active/no close date');
  perform pg_temp.check_('... in the demo school, named as the template',
    (select school_id || ' ' || name from public.surveys where id::text = launched),
    demo || ' School Culture Scan');
  perform pg_temp.check_('demo lead launches with a past close date',
    pg_temp.run('admin', format('select public.launch_survey(%L)', now() - interval '1 hour'), me, lead),
    'error 22023');
  perform pg_temp.check_('demo lead closes the wave they launched',
    pg_temp.run('admin', format('select public.close_survey(%L)', launched), me, lead), demo_msg);
  perform pg_temp.check_('demo lead closes the open demo survey',
    pg_temp.run('admin', format('select public.close_survey(%L)', open_s), me, lead), demo_msg);
  perform pg_temp.check_('demo lead closes the closed wave 1',
    pg_temp.run('admin', format('select public.close_survey(%L)', wave1), me, lead), demo_msg);
  perform pg_temp.check_('... the open demo survey and wave 4 still open',
    pg_temp.survey_state(open_s) || ', ' || pg_temp.survey_state(launched::uuid),
    '3/active/no close date, 4/active/no close date');
  perform pg_temp.check_('demo lead inserts a survey directly',
    pg_temp.run('admin', format($s$insert into public.surveys (school_id, name, wave, status)
                                  values (%L, 'direct', 9, 'active') returning id$s$, demo), me, lead),
    'error 42501');
  perform pg_temp.check_('demo lead closes the open survey directly',
    pg_temp.run('admin', format($s$update public.surveys set status = 'closed' where id = %L returning id$s$, open_s),
                me, lead),
    '<none>');
  perform pg_temp.check_('demo lead deletes a survey directly',
    pg_temp.run('admin', format('delete from public.surveys where id = %L returning id', launched), me, lead),
    '<none>');

  -- Another school's lead.
  x1 := pg_temp.run('admin', 'select public.launch_survey()', me, lead_x);
  perform pg_temp.check_('other lead launches: wave 1, open',
    case when x1 ~ '^[0-9a-f-]{36}$' then pg_temp.survey_state(x1::uuid) else x1 end, '1/active/no close date');
  x2 := pg_temp.run('admin', format('select public.launch_survey(%L)', now() + interval '7 days'), me, lead_x);
  perform pg_temp.check_('other lead launches with a future close date: wave 2',
    case when x2 ~ '^[0-9a-f-]{36}$' then pg_temp.survey_state(x2::uuid) else x2 end, '2/active/closes');
  perform pg_temp.check_('... both in that school',
    (select count(*)::text from public.surveys where school_id = school_x and id::text in (x1, x2)), '2');
  perform pg_temp.check_('other lead closes wave 1',
    pg_temp.run('admin', format('select public.close_survey(%L)::text = ''''', x1), me, lead_x), 'true');
  perform pg_temp.check_('... closed, closes_at now',
    (select status || ' ' || (closes_at = now())::text from public.surveys where id::text = x1), 'closed true');
  perform pg_temp.check_('... and survey_is_open() agrees',
    (select (not public.survey_is_open(x1::uuid))::text), 'true');
  perform pg_temp.check_('other lead closes it again',
    pg_temp.run('admin', format('select public.close_survey(%L)', x1), me, lead_x), 'error 22023');
  perform pg_temp.check_('other lead closes wave 2 (a future close date)',
    pg_temp.run('admin', format('select public.close_survey(%L)::text = ''''', x2), me, lead_x), 'true');
  perform pg_temp.check_('other lead launches again: wave 3',
    pg_temp.survey_state(pg_temp.run('admin', 'select public.launch_survey()', me, lead_x)::uuid),
    '3/active/no close date');
  perform pg_temp.check_('other lead closes the demo''s open survey',
    pg_temp.run('admin', format('select public.close_survey(%L)', open_s), me, lead_x), not_yours);
  perform pg_temp.check_('other lead closes a survey that doesn''t exist',
    pg_temp.run('admin', format('select public.close_survey(%L)', gen_random_uuid()), me, lead_x), not_yours);
  perform pg_temp.check_('demo lead closes the other school''s survey',
    pg_temp.run('admin', format('select public.close_survey(%L)', x2), me, lead), not_yours);

  -- Others.
  perform pg_temp.check_('demo teacher launches',
    pg_temp.run('teacher', 'select public.launch_survey()', me, teacher), 'error 42501');
  perform pg_temp.check_('demo teacher closes the open survey',
    pg_temp.run('teacher', format('select public.close_survey(%L)', open_s), me, teacher), 'error 42501');
  perform pg_temp.check_('anon launches', pg_temp.run('anon', 'select public.launch_survey()', me, null), 'denied');
  perform pg_temp.check_('anon closes',
    pg_temp.run('anon', format('select public.close_survey(%L)', open_s), me, null), 'denied');
  perform pg_temp.check_('service_role launches',
    pg_temp.run('service_role', 'select public.launch_survey()', me, null), 'denied');
  perform pg_temp.check_('only authenticated may execute either',
    (select string_agg(f || ':' || r, ', ' order by f collate "C", r collate "C")
       from unnest(array['launch_survey(timestamptz)', 'close_survey(uuid)']) f,
            unnest(array['anon', 'authenticated', 'service_role']) r
      where has_function_privilege(r, 'public.' || f, 'EXECUTE')),
    'close_survey(uuid):authenticated, launch_survey(timestamptz):authenticated');

  -- A bad night: answers and an invitation on the launched wave, the open demo survey closed and wave 1
  -- renamed by the service key. Then the reset.
  snap := pg_temp.snapshot_fp();
  perform pg_temp.check_('anon answers the launched wave 4',
    pg_temp.run('anon', format('select public.submit_survey(%L, %L, %L)', launched,
                               public.demo_survey_code(launched::uuid), answers), me, null),
    (select count(*)::text from public.survey_items where active));
  insert into public.survey_invitations (survey_id, profile_id, token_hash)
  values (launched::uuid, teacher, encode(extensions.digest('038_verify invitation', 'sha256'), 'hex'));
  perform pg_temp.check_('service key closes the open demo survey',
    pg_temp.run('service_role', format($s$update public.surveys set status = 'closed', closes_at = now()
                                         where id = %L returning status$s$, open_s), me, null),
    'closed');
  perform pg_temp.check_('service key renames wave 1',
    pg_temp.run('service_role', format($s$update public.surveys set name = '038_verify renamed', wave = 7
                                         where id = %L returning name$s$, wave1), me, null),
    '038_verify renamed');

  got := pg_temp.run('service_role', 'select public.reset_demo()::text', me, null);
  result := case when got like '{%' then got::jsonb end;
  perform pg_temp.check_('reset_demo() reports one survey deleted',
    coalesce(format('%s surveys, %s answers, %s invitations', result ->> 'surveys_deleted',
                    result ->> 'real_survey_answers_deleted', result ->> 'survey_invitations_deleted'), got),
    format('1 surveys, %s answers, 1 invitations', (select count(*) from public.survey_items where active)));
  perform pg_temp.check_('... wave 4 gone, with its answers and invitation',
    format('%s / %s / %s', pg_temp.survey_state(launched::uuid),
      (select count(*) from public.survey_responses where survey_id::text = launched),
      (select count(*) from public.survey_invitations where survey_id::text = launched)),
    'gone / 0 / 0');
  perform pg_temp.check_('... the three demo surveys as the snapshot has them',
    (select count(*)::text from (
       (select id, wave, status, closes_at, name from public.surveys where school_id = demo
        except select id, wave, status, closes_at, name from demo_baseline.surveys)
       union all
       (select id, wave, status, closes_at, name from demo_baseline.surveys
        except select id, wave, status, closes_at, name from public.surveys where school_id = demo)) d),
    '0');
  perform pg_temp.check_('... the open survey open again, wave 1 named again',
    pg_temp.survey_state(open_s) || ', ' || pg_temp.survey_state(wave1) || ' '
      || (select name from public.surveys where id = wave1),
    '3/active/no close date, 1/closed/closes School Culture Scan');
  perform pg_temp.check_('... the snapshot untouched', pg_temp.snapshot_fp(), snap);
  perform pg_temp.check_('... the synthetic answers kept',
    (select count(*) filter (where survey_id = wave1) || ' / ' || count(*) filter (where survey_id = follow_up)
       from public.survey_responses where synthetic),
    '1300 / 1196');
  perform pg_temp.check_('... the other school''s surveys kept',
    (select count(*)::text from public.surveys where school_id = school_x), '3');
  got := pg_temp.run('service_role', 'select public.reset_demo()::text', me, null);
  perform pg_temp.check_('a second reset deletes no survey',
    case when got like '{%' then got::jsonb ->> 'surveys_deleted' else got end, '0');

  if (select failures from _038v) > 0 then
    raise exception '038_verify: % check(s) failed', (select failures from _038v);
  end if;
  raise notice '038_verify: all checks passed';
end $$;

rollback;
