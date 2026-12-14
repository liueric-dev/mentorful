-- Test for 033 (requirements A4, A10, A9). Changes nothing: everything runs in one transaction that is rolled back.
--
-- Signs in as the demo lead (Imani Ellis) and the demo teacher (Priya Shah) through their fixed profiles' logins,
-- adds roster rows (emails @033.verify), changes a seed teacher's role and back, and tries every refusal. Then the
-- first auth user (unlinked from its profile inside the transaction, as 032_verify does) is added to the roster as an
-- admin and claims the row; with its email_confirmed_at cleared (inside the transaction) it claims nothing. A second
-- school and a profile in it are made inside the transaction. Needs the demo accounts (npm run demo:setup) and at
-- least one other auth user. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/033_verify.sql
--
-- Prints PASS, FAIL or SKIP per case (never a login's email) and ends with an error if any case failed. The
-- unconfirmed-login case needs UPDATE on auth.users; where postgres lacks it (possible on Supabase) it prints SKIP.

begin;

do $$
declare
  school    uuid := 'a0000000-0000-0000-0000-000000000001';
  lead_p    uuid := 'd3300000-0000-4000-8000-000000000001';
  teach_p   uuid := 'd3300000-0000-4000-8000-000000000002';
  lead_u    uuid;
  teach_u   uuid;
  me        uuid;
  em        text;
  seed_p    uuid;   -- a seed teacher with no login, for the role change
  seed_em   text;
  school_x  uuid := gen_random_uuid();
  other_p   uuid := '03300000-0000-4000-8000-000000000001';
  n_school  int;
  got       text;
  ok        boolean;
  skip      boolean;
  failures  int := 0;
  t         record;
begin
  select auth_user_id into lead_u  from public.profiles where id = lead_p  and role = 'admin';
  select auth_user_id into teach_u from public.profiles where id = teach_p and role = 'teacher';
  if lead_u is null or teach_u is null then
    raise exception '033_verify: the demo accounts are not set up (npm run demo:setup)';
  end if;
  select id into me from auth.users where id not in (lead_u, teach_u) order by created_at limit 1;
  if me is null then raise exception '033_verify: needs an auth user other than the demo accounts'; end if;
  select lower(email) into em from auth.users where id = me;
  if em is null or em = '' then raise exception '033_verify: that auth user has no email'; end if;
  select id into seed_p from public.profiles p
   where school_id = school and role = 'teacher' and is_demo and auth_user_id is null
     and not exists (select 1 from public.pairings pr   -- 045 refuses to make a lead of someone in a pending request
                      where pr.status = 'pending' and p.id in (pr.host_id, pr.visitor_id))
   order by id limit 1;
  if seed_p is null then raise exception '033_verify: no seed teacher found (is the seed loaded?)'; end if;
  select email into seed_em from public.profiles where id = seed_p;

  insert into public.schools (id, name) values (school_x, '033_verify other school');
  insert into public.profiles (id, school_id, email, first_name, last_name, role)
  values (other_p, school_x, 'other@033.verify', 'Other', 'School', 'teacher');
  -- The login used for claiming: unlinked from its profile, and its email parked if a profile already carries it.
  update public.profiles set auth_user_id = null where auth_user_id = me;
  update public.profiles set email = 'parked-' || id || '@033.verify' where lower(email) = em;

  -- Each case runs on the state the earlier ones left. Placeholders in setup (run as postgres), call and check (run
  -- as postgres): %1$L me, %2$L its email in upper case, %3$L school, %4$L other school's profile, %5$L seed
  -- teacher, %6$L lead's profile, %7$L teacher's profile, %8$s the school's profile count, read just before the call,
  -- %9$L the seed teacher's email.
  for t in
    select * from (values
      (1, 'lead adds a teacher', '', 'lead',
          'select public.add_to_roster(''  Roster.Test@033.VERIFY '', '' Rae '', '' Tester '', '' Science '', ''Teacher'')',
          'ok',
          'exists (select 1 from public.profiles where email = ''roster.test@033.verify'' and school_id = %3$L
                    and first_name = ''Rae'' and last_name = ''Tester'' and department = ''Science''
                    and role = ''teacher'' and not is_demo and auth_user_id is null)'),
      (2, 'the same email in another case', '', 'lead',
          'select public.add_to_roster(''ROSTER.TEST@033.verify'', ''Rae'', ''Again'', null, ''teacher'')', '23505',
          '(select count(*) from public.profiles where lower(email) = ''roster.test@033.verify'') = 1'),
      (3, 'a seed teacher''s email', '', 'lead',
          'select public.add_to_roster(upper(%9$L), ''A'', ''B'', null, ''teacher'')',
          '23505', '(select count(*) from public.profiles where lower(email) = (select lower(email) from public.profiles where id = %5$L)) = 1'),
      (4, 'an empty email', '', 'lead',
          'select public.add_to_roster(''   '', ''A'', ''B'', null, ''teacher'')', '22023', 'true'),
      (5, 'not an email', '', 'lead',
          'select public.add_to_roster(''not-an-email'', ''A'', ''B'', null, ''teacher'')', '22023',
          'not exists (select 1 from public.profiles where email = ''not-an-email'')'),
      (6, 'an empty first name', '', 'lead',
          'select public.add_to_roster(''e1@033.verify'', '' '', ''B'', null, ''teacher'')', '22023',
          'not exists (select 1 from public.profiles where email = ''e1@033.verify'')'),
      (7, 'no last name', '', 'lead',
          'select public.add_to_roster(''e2@033.verify'', ''A'', null, null, ''teacher'')', '22023',
          'not exists (select 1 from public.profiles where email = ''e2@033.verify'')'),
      (8, 'role superadmin', '', 'lead',
          'select public.add_to_roster(''e3@033.verify'', ''A'', ''B'', null, ''superadmin'')', '22023',
          'not exists (select 1 from public.profiles where email = ''e3@033.verify'')'),
      (9, 'lead adds an admin, no department', '', 'lead',
          'select public.add_to_roster(''roster.admin@033.verify'', ''Ada'', ''Lead'', '''', ''admin'')', 'ok',
          'exists (select 1 from public.profiles where email = ''roster.admin@033.verify'' and school_id = %3$L
                    and role = ''admin'' and department is null and not is_demo and auth_user_id is null)'),
      (10, 'teacher: add_to_roster', '', 'teacher',
          'select public.add_to_roster(''e4@033.verify'', ''A'', ''B'', null, ''teacher'')', '42501',
          'not exists (select 1 from public.profiles where email = ''e4@033.verify'')'),
      (11, 'teacher: set_member_role', '', 'teacher',
          'select public.set_member_role(%5$L, ''admin'')', '42501',
          '(select role from public.profiles where id = %5$L) = ''teacher'''),
      (12, 'teacher: school_roster', '', 'teacher',
          'select count(*) from public.school_roster()', '42501', 'true'),
      (13, 'anon: add_to_roster', '', 'anon',
          'select public.add_to_roster(''e5@033.verify'', ''A'', ''B'', null, ''teacher'')', 'denied',
          'not exists (select 1 from public.profiles where email = ''e5@033.verify'')'),
      (14, 'anon: set_member_role', '', 'anon',
          'select public.set_member_role(%5$L, ''admin'')', 'denied',
          '(select role from public.profiles where id = %5$L) = ''teacher'''),
      (15, 'anon: school_roster', '', 'anon',
          'select count(*) from public.school_roster()', 'denied', 'true'),
      (16, 'service_role: add_to_roster', '', 'service_role',
          'select public.add_to_roster(''e6@033.verify'', ''A'', ''B'', null, ''teacher'')', 'denied',
          'not exists (select 1 from public.profiles where email = ''e6@033.verify'')'),
      (17, 'service_role: set_member_role', '', 'service_role',
          'select public.set_member_role(%5$L, ''admin'')', 'denied',
          '(select role from public.profiles where id = %5$L) = ''teacher'''),
      (18, 'service_role: school_roster', '', 'service_role',
          'select count(*) from public.school_roster()', 'denied', 'true'),
      (19, 'set_member_role on yourself', '', 'lead',
          'select public.set_member_role(%6$L, ''teacher'')', '42501',
          '(select role from public.profiles where id = %6$L) = ''admin'''),
      (20, 'set_member_role, another school''s profile', '', 'lead',
          'select public.set_member_role(%4$L, ''admin'')', 'P0002',
          '(select role from public.profiles where id = %4$L) = ''teacher'''),
      (21, 'set_member_role, no such profile', '', 'lead',
          'select public.set_member_role(gen_random_uuid(), ''admin'')', 'P0002', 'true'),
      (22, 'set_member_role to superadmin', '', 'lead',
          'select public.set_member_role(%5$L, ''superadmin'')', '22023',
          '(select role from public.profiles where id = %5$L) = ''teacher'''),
      (23, 'seed teacher made admin', '', 'lead',
          'select public.set_member_role(%5$L, ''admin'')', 'ok',
          '(select role from public.profiles where id = %5$L) = ''admin'''),
      (24, 'and back to teacher', '', 'lead',
          'select public.set_member_role(%5$L, ''teacher'')', 'ok',
          '(select role from public.profiles where id = %5$L) = ''teacher'''),
      (25, 'school_roster: whole school, new row not signed in', '', 'lead',
          'select (count(*) = %8$s
                   and count(*) filter (where email = ''roster.test@033.verify'' and not signed_in and role = ''teacher'') = 1
                   and count(*) filter (where id = %7$L and signed_in) = 1
                   and count(*) filter (where id = %4$L) = 0)::text
             from public.school_roster()',
          'true', 'true'),
      (26, '015 lock: lead updates own role directly', '', 'lead',
          'update public.profiles set role = ''teacher'' where id = %6$L', 'denied',
          '(select role from public.profiles where id = %6$L) = ''admin'''),
      (27, '015 lock: teacher updates own role directly', '', 'teacher',
          'update public.profiles set role = ''admin'' where id = %7$L', 'denied',
          '(select role from public.profiles where id = %7$L) = ''teacher'''),
      (28, 'lead adds a login''s email as admin', '', 'lead',
          'select public.add_to_roster(%2$L, ''Claim'', ''Test'', null, ''admin'')', 'ok',
          'exists (select 1 from public.profiles where email = lower(%2$L) and role = ''admin'' and auth_user_id is null)'),
      (29, 'that login signs in: claimed', '', 'me',
          'select public.claim_my_profile()', 'claimed',
          '(select auth_user_id from public.profiles where email = lower(%2$L)) = %1$L'),
      (30, 'and is a school admin (A10)', '', 'me',
          'select public.is_school_admin()::text', 'true', 'true'),
      (31, 'unconfirmed login: none (A9)', 'unconfirm', 'me',
          'select public.claim_my_profile()', 'none',
          '(select auth_user_id from public.profiles where email = lower(%2$L)) is null')
    ) v(ord, label, setup, who, call, expected, check_sql)
    order by ord
  loop
    execute 'reset role';
    skip := false;
    if t.setup = 'unconfirm' then
      update public.profiles set auth_user_id = null where auth_user_id = me;
      if not has_table_privilege('auth.users', 'UPDATE') then
        skip := true;
      else
        begin
          update auth.users set email_confirmed_at = null where id = me;
        exception when insufficient_privilege then
          skip := true;
        end;
      end if;
    end if;
    if skip then
      raise notice 'SKIP  %: postgres may not update auth.users here', rpad(t.label, 52);
      continue;
    end if;

    select count(*) into n_school from public.profiles where school_id = school;

    perform set_config('request.jwt.claims',
      case t.who
        when 'lead'    then json_build_object('sub', lead_u,  'role', 'authenticated')
        when 'teacher' then json_build_object('sub', teach_u, 'role', 'authenticated')
        when 'me'      then json_build_object('sub', me,      'role', 'authenticated')
        else                json_build_object('role', t.who)
      end::text, true);
    execute format('set local role %I',
                   case when t.who in ('lead', 'teacher', 'me') then 'authenticated' else t.who end);

    begin
      execute format(t.call, me, upper(em), school, other_p, seed_p, lead_p, teach_p, n_school, seed_em) into got;
      if t.call like 'update%' then
        got := 'updated';
      elsif t.expected = 'ok' then
        got := 'ok';
      end if;
    exception
      when insufficient_privilege then
        got := case when sqlerrm like 'permission denied%' then 'denied' else sqlstate end;
      when others then
        got := sqlstate;
        if sqlstate not in ('23505', '22023', 'P0002') then got := 'error ' || sqlstate || ': ' || sqlerrm; end if;
    end;

    execute 'reset role';
    execute 'select ' || format(t.check_sql, me, upper(em), school, other_p, seed_p, lead_p, teach_p, n_school, seed_em) into ok;

    if got = t.expected and ok then
      raise notice 'PASS  %: %', rpad(t.label, 52), got;
    else
      failures := failures + 1;
      raise notice 'FAIL  %: % (expected %), rows afterwards %', rpad(t.label, 52), got, t.expected,
        case when ok then 'as expected' else 'WRONG' end;
    end if;
  end loop;

  execute 'reset role';
  if failures > 0 then raise exception '033_verify: % case(s) failed', failures; end if;
  raise notice '033_verify: all cases passed';
end $$;

rollback;
