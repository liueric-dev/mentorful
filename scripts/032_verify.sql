-- Test for 032 (requirement A5). Changes nothing: everything runs in one transaction that is rolled back.
--
-- Signs in as the first auth user (unlinked from its profile inside the transaction only), adds roster rows that
-- carry that login's email in upper case (fixed ids 03200000-…), and calls claim_my_profile() for each outcome.
-- Uses a second auth user for "linked to another login", and a second school for "two schools' rosters". If a
-- profile other than these fixtures is an unclaimed match for the login's email, its email is parked for the test
-- (rolled back with everything else). Needs at least two rows in auth.users. Run as postgres:
--
--   psql "<connection string>" -X -f scripts/032_verify.sql
--
-- Prints PASS or FAIL per case (never the email) and ends with an error if any case failed.

begin;

do $$
declare
  me        uuid := (select id from auth.users order by created_at limit 1);
  other     uuid := (select id from auth.users order by created_at offset 1 limit 1);
  em        text;
  school    uuid := 'a0000000-0000-0000-0000-000000000001';
  school_x  uuid := gen_random_uuid();
  r1 uuid := '03200000-0000-4000-8000-000000000001';
  r2 uuid := '03200000-0000-4000-8000-000000000002';
  got       text;
  ok        boolean;
  failures  int := 0;
  t         record;
begin
  if me is null or other is null then
    raise exception '032_verify: needs two auth users; sign in to the app first';
  end if;
  select lower(email) into em from auth.users where id = me;
  if em is null or em = '' then raise exception '032_verify: the first auth user has no email'; end if;
  if not exists (select 1 from public.schools where id = school) then
    select id into school from public.schools order by created_at limit 1;
  end if;

  insert into public.schools (id, name) values (school_x, '032_verify other school');
  update public.profiles set email = 'parked-' || id || '@032.verify'
   where lower(email) = em and auth_user_id is null;

  -- Each case: setup as postgres (after clearing fixtures and unlinking the login), who calls, the call, the expected
  -- result, and a check of the rows afterwards (as postgres). %1$L = login, %2$L = its email in upper case,
  -- %3$L = school, %4$L = other school, %5$L = r1, %6$L = r2, %7$L = the other login.
  for t in
    select * from (values
      (1, 'no roster row: none', '',
          'me', 'select public.claim_my_profile()', 'none',
          'not exists (select 1 from public.profiles where auth_user_id = %1$L)'),
      (2, 'one unclaimed row, email in other case: claimed',
          'insert into public.profiles (id, school_id, email, first_name) values (%5$L, %3$L, %2$L, ''R1'')',
          'me', 'select public.claim_my_profile()', 'claimed',
          '(select auth_user_id from public.profiles where id = %5$L) = %1$L'),
      (3, 'calling again: linked', 'keep',
          'me', 'select public.claim_my_profile()', 'linked',
          '(select count(*) from public.profiles where auth_user_id = %1$L) = 1
           and (select auth_user_id from public.profiles where id = %5$L) = %1$L'),
      (4, 'already linked, another unclaimed match: linked',
          'insert into public.profiles (id, school_id, email, first_name, auth_user_id) values (%5$L, %3$L, %2$L, ''R1'', %1$L);
           insert into public.profiles (id, school_id, email, first_name) values (%6$L, %4$L, %2$L, ''R2'')',
          'me', 'select public.claim_my_profile()', 'linked',
          '(select auth_user_id from public.profiles where id = %6$L) is null'),
      (5, 'two schools'' rosters: ambiguous',
          'insert into public.profiles (id, school_id, email, first_name) values (%5$L, %3$L, %2$L, ''R1''), (%6$L, %4$L, %2$L, ''R2'')',
          'me', 'select public.claim_my_profile()', 'ambiguous',
          'not exists (select 1 from public.profiles where id in (%5$L, %6$L) and auth_user_id is not null)
           and not exists (select 1 from public.profiles where auth_user_id = %1$L)'),
      (6, 'duplicate in one school: ambiguous',
          'insert into public.profiles (id, school_id, email, first_name) values (%5$L, %3$L, %2$L, ''R1''), (%6$L, %3$L, lower(%2$L), ''R2'')',
          'me', 'select public.claim_my_profile()', 'ambiguous',
          'not exists (select 1 from public.profiles where id in (%5$L, %6$L) and auth_user_id is not null)'),
      (7, 'only a demo row: none',
          'insert into public.profiles (id, school_id, email, first_name, is_demo) values (%5$L, %3$L, %2$L, ''R1'', true)',
          'me', 'select public.claim_my_profile()', 'none',
          '(select auth_user_id from public.profiles where id = %5$L) is null'),
      (8, 'a demo row and a real row: real one claimed',
          'insert into public.profiles (id, school_id, email, first_name, is_demo) values (%5$L, %3$L, %2$L, ''R1'', true), (%6$L, %3$L, %2$L, ''R2'', false)',
          'me', 'select public.claim_my_profile()', 'claimed',
          '(select auth_user_id from public.profiles where id = %5$L) is null
           and (select auth_user_id from public.profiles where id = %6$L) = %1$L'),
      (9, 'row linked to another login: none, untouched',
          'update public.profiles set auth_user_id = null where auth_user_id = %7$L;
           insert into public.profiles (id, school_id, email, first_name, auth_user_id) values (%5$L, %3$L, %2$L, ''R1'', %7$L)',
          'me', 'select public.claim_my_profile()', 'none',
          '(select auth_user_id from public.profiles where id = %5$L) = %7$L'),
      (10, 'another login''s row and an unclaimed row: claimed',
          'update public.profiles set auth_user_id = null where auth_user_id = %7$L;
           insert into public.profiles (id, school_id, email, first_name, auth_user_id) values (%5$L, %3$L, %2$L, ''R1'', %7$L), (%6$L, %4$L, %2$L, ''R2'', null)',
          'me', 'select public.claim_my_profile()', 'claimed',
          '(select auth_user_id from public.profiles where id = %5$L) = %7$L
           and (select auth_user_id from public.profiles where id = %6$L) = %1$L'),
      (11, 'signed in with no user id: none',
          'insert into public.profiles (id, school_id, email, first_name) values (%5$L, %3$L, %2$L, ''R1'')',
          'nobody', 'select public.claim_my_profile()', 'none',
          '(select auth_user_id from public.profiles where id = %5$L) is null'),
      (12, 'anon cannot execute',
          'insert into public.profiles (id, school_id, email, first_name) values (%5$L, %3$L, %2$L, ''R1'')',
          'anon', 'select public.claim_my_profile()', 'denied',
          '(select auth_user_id from public.profiles where id = %5$L) is null'),
      (13, 'service_role cannot execute',
          'insert into public.profiles (id, school_id, email, first_name) values (%5$L, %3$L, %2$L, ''R1'')',
          'service_role', 'select public.claim_my_profile()', 'denied',
          '(select auth_user_id from public.profiles where id = %5$L) is null'),
      (14, '015 lock: set auth_user_id on a roster row directly',
          'insert into public.profiles (id, school_id, email, first_name) values (%5$L, %3$L, %2$L, ''R1'')',
          'me', 'update public.profiles set auth_user_id = %1$L where id = %5$L', 'denied',
          '(select auth_user_id from public.profiles where id = %5$L) is null'),
      (15, '015 lock: clear auth_user_id on my own row directly',
          'insert into public.profiles (id, school_id, email, first_name, auth_user_id) values (%5$L, %3$L, %2$L, ''R1'', %1$L)',
          'me', 'update public.profiles set auth_user_id = null where id = %5$L', 'denied',
          '(select auth_user_id from public.profiles where id = %5$L) = %1$L')
    ) v(ord, label, setup, who, call, expected, check_sql)
    order by ord
  loop
    execute 'reset role';
    if t.setup <> 'keep' then
      delete from public.profiles where id in (r1, r2);
      update public.profiles set auth_user_id = null where auth_user_id = me;
      if t.setup <> '' then
        execute format(t.setup, me, upper(em), school, school_x, r1, r2, other);
      end if;
    end if;

    perform set_config('request.jwt.claims',
      case t.who
        when 'me'     then json_build_object('sub', me, 'role', 'authenticated')
        when 'nobody' then json_build_object('role', 'authenticated')
        else               json_build_object('role', t.who)
      end::text, true);
    execute format('set local role %I', case when t.who in ('me', 'nobody') then 'authenticated' else t.who end);

    begin
      execute format(t.call, me, upper(em), school, school_x, r1, r2, other) into got;
      if t.call like 'update%' then got := 'updated'; end if;
    exception
      when insufficient_privilege then
        got := case when sqlerrm like 'permission denied%' then 'denied' else 'refused by row policy' end;
      when others then
        got := 'error ' || sqlstate || ': ' || sqlerrm;
    end;

    execute 'reset role';
    execute 'select ' || format(t.check_sql, me, upper(em), school, school_x, r1, r2, other) into ok;

    if got = t.expected and ok then
      raise notice 'PASS  %: %', rpad(t.label, 52), got;
    else
      failures := failures + 1;
      raise notice 'FAIL  %: % (expected %), rows afterwards %', rpad(t.label, 52), got, t.expected,
        case when ok then 'as expected' else 'WRONG' end;
    end if;
  end loop;

  execute 'reset role';
  if failures > 0 then raise exception '032_verify: % case(s) failed', failures; end if;
  raise notice '032_verify: all cases passed';
end $$;

rollback;
