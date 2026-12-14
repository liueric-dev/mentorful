-- 033: the school lead adds teachers to the roster and sets roles; no email is sent (requirements A4, A10, A9).
--
-- A teacher gets into a school by having a roster row in profiles (auth_user_id null, is_demo false); their first
-- sign-in claims it (032, A5). Until now roster rows and role changes were SQL only: 015 locks role, school_id and
-- email against every self-service update, and 031 limits profiles to your own row.
--
-- Three functions, for a school admin of the caller's own school only (42501 for anyone else):
--   add_to_roster(email, first, last, department, role) returns uuid
--       Inserts a roster row in my_school_id(): a new id, lower(trim(email)), auth_user_id null, is_demo false,
--       role teacher or admin. Refuses an empty email or name or another role (22023), and an email already on a
--       profile of this school, in any case (23505). Department is optional. Nothing is sent: the screen shows the
--       address to pass on, and the teacher signs in at /login with it.
--   set_member_role(profile, role) returns void
--       teacher or admin (22023); never your own row (42501), so a lead can't remove the last admin by accident;
--       only a row of your school (P0002, with the same message for a row that doesn't exist).
--   school_roster() returns table (id, first_name, last_name, email, department, role, is_demo, signed_in)
--       Every profile of your school; signed_in is auth_user_id is not null. How the lead sees emails.
-- A10: the role on a roster row is chosen here (or in SQL), deliberately, and claiming the row gives that role.
--
-- A9: claim_my_profile() (032) is redefined to return none unless the caller's auth.users row has
-- email_confirmed_at set (checked first). Everything else is as 032 wrote it.
--
-- All four are SECURITY DEFINER with a fixed search_path and run as postgres, which owns profiles (not FORCE ROW
-- LEVEL SECURITY), so 015's column lock and 031's own-row policy don't apply inside them and still hold outside.
-- EXECUTE for authenticated only, as 032. No table, policy or table grant changes.
--
-- Not covered here: the nightly reset (021) does not undo roster rows or role changes; task 19 (035) does.
--
-- Asserts its end state. Safe to re-run. Test: scripts/033_verify.sql (rolled back; changes nothing).

begin;

-- What this script must not change, recorded before it runs.
create temporary table _033_before on commit drop as
select
  (select string_agg(tablename || '.' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                     coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by tablename, policyname)
     from pg_policies where schemaname = 'public')
    as policies,
  (select string_agg(r.rolname || ':' || c.column_name || ':' || x.priv, ',' order by 1)
     from information_schema.columns c
     cross join (values ('anon'), ('authenticated')) r(rolname)
     cross join unnest(array['SELECT', 'INSERT', 'UPDATE']) x(priv)
    where c.table_schema = 'public' and c.table_name = 'profiles'
      and has_column_privilege(r.rolname, 'public.profiles', c.column_name, x.priv))
    as profile_columns;

-- A9 reads auth.users.email_confirmed_at: refuse to run where it doesn't exist (an old local stand-in).
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'auth' and table_name = 'users' and column_name = 'email_confirmed_at') then
    raise exception '033: auth.users has no email_confirmed_at column';
  end if;
end $$;

-- 1. add_to_roster
create or replace function public.add_to_roster(p_email text, p_first text, p_last text, p_department text,
                                                p_role text)
  returns uuid
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  school uuid;
  em     text := lower(trim(coalesce(p_email, '')));
  fn     text := trim(coalesce(p_first, ''));
  ln     text := trim(coalesce(p_last, ''));
  dept   text := nullif(trim(coalesce(p_department, '')), '');
  rl     text := lower(trim(coalesce(p_role, '')));
  new_id uuid := gen_random_uuid();
begin
  if not public.is_school_admin() then
    raise exception 'Only a school lead can add people to the roster.' using errcode = '42501';
  end if;
  school := public.my_school_id();
  if school is null then
    raise exception 'Your profile isn''t attached to a school yet.' using errcode = '42501';
  end if;

  if em = '' then
    raise exception 'Enter an email address.' using errcode = '22023';
  end if;
  if em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception '"%" doesn''t look like an email address.', em using errcode = '22023';
  end if;
  if fn = '' or ln = '' then
    raise exception 'Enter a first and a last name.' using errcode = '22023';
  end if;
  if rl not in ('teacher', 'admin') then
    raise exception 'The role must be teacher or admin.' using errcode = '22023';
  end if;

  -- One add at a time per school and email, so two quick submissions can't both get past the check below.
  perform pg_advisory_xact_lock(hashtextextended('add_to_roster:' || school || ':' || em, 0));

  if exists (select 1 from public.profiles p where p.school_id = school and lower(p.email) = em) then
    raise exception '% is already on your school''s roster.', em using errcode = '23505';
  end if;

  insert into public.profiles (id, school_id, email, first_name, last_name, department, role, auth_user_id, is_demo)
  values (new_id, school, em, fn, ln, dept, rl, null, false);

  return new_id;
end;
$$;

-- 2. set_member_role
create or replace function public.set_member_role(p_profile uuid, p_role text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  rl text := lower(trim(coalesce(p_role, '')));
  n  int;
begin
  if not public.is_school_admin() then
    raise exception 'Only a school lead can change roles.' using errcode = '42501';
  end if;
  if rl not in ('teacher', 'admin') then
    raise exception 'The role must be teacher or admin.' using errcode = '22023';
  end if;
  if p_profile is not null and p_profile = public.my_profile_id() then
    raise exception 'You can''t change your own role.' using errcode = '42501';
  end if;

  update public.profiles p
     set role = rl, updated_at = now()
   where p.id = p_profile
     and p.school_id is not null
     and p.school_id = public.my_school_id();
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'That person isn''t on your school''s roster.' using errcode = 'P0002';
  end if;
end;
$$;

-- 3. school_roster
create or replace function public.school_roster()
  returns table (id uuid, first_name text, last_name text, email text, department text, role text,
                 is_demo boolean, signed_in boolean)
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  school uuid;
begin
  if not public.is_school_admin() then
    raise exception 'Only a school lead can see the roster.' using errcode = '42501';
  end if;
  school := public.my_school_id();
  if school is null then
    raise exception 'Your profile isn''t attached to a school yet.' using errcode = '42501';
  end if;

  return query
    select p.id, p.first_name, p.last_name, p.email, p.department, p.role, p.is_demo, p.auth_user_id is not null
      from public.profiles p
     where p.school_id = school
     order by lower(coalesce(p.last_name, '')), lower(coalesce(p.first_name, '')), p.id;
end;
$$;

-- 4. claim_my_profile (032), with A9's confirmed-email check first.
create or replace function public.claim_my_profile()
  returns text
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  uid   uuid := auth.uid();
  em    text;
  ids   uuid[];
  n     int;
begin
  if uid is null then
    return 'none';
  end if;

  -- A9: only a confirmed email claims a roster row.
  if not exists (select 1 from auth.users u where u.id = uid and u.email_confirmed_at is not null) then
    return 'none';
  end if;

  em := public.my_email();

  -- One claim at a time per email (or per login, if it has no email).
  perform pg_advisory_xact_lock(hashtextextended('claim_my_profile:' || coalesce(em, uid::text), 0));

  if exists (select 1 from public.profiles where auth_user_id = uid) then
    return 'linked';
  end if;

  if em is null or em = '' then
    return 'none';
  end if;

  select coalesce(array_agg(id), '{}') into ids
    from (select id from public.profiles
           where lower(email) = em and auth_user_id is null and not is_demo
           order by id
             for update) c;

  if cardinality(ids) = 0 then
    return 'none';
  elsif cardinality(ids) > 1 then
    return 'ambiguous';
  end if;

  update public.profiles
     set auth_user_id = uid
   where id = ids[1] and auth_user_id is null;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'claim_my_profile: profile % changed while being claimed', ids[1];
  end if;

  return 'claimed';
end;
$$;

revoke all on function public.add_to_roster(text, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.set_member_role(uuid, text)                  from public, anon, authenticated, service_role;
revoke all on function public.school_roster()                              from public, anon, authenticated, service_role;
revoke all on function public.claim_my_profile()                           from public, anon, authenticated, service_role;
grant execute on function public.add_to_roster(text, text, text, text, text) to authenticated;
grant execute on function public.set_member_role(uuid, text)                  to authenticated;
grant execute on function public.school_roster()                              to authenticated;
grant execute on function public.claim_my_profile()                           to authenticated;

comment on function public.add_to_roster(text, text, text, text, text) is
  'A school lead adds a roster row (no login yet) to their own school (requirement A4). Sends nothing. Returns the new profile id.';
comment on function public.set_member_role(uuid, text) is
  'A school lead sets teacher or admin on a profile of their school, never their own (requirements A4, A10).';
comment on function public.school_roster() is
  'Every profile of the caller''s school, with email and whether it has signed in; school leads only (requirement A4).';
comment on function public.claim_my_profile() is
  'Links the signed-in login to its roster row by verified, confirmed email (requirements A5, A9). Returns linked, claimed, none or ambiguous. Called by /auth/callback.';

-- Assert the end state, or roll back.
do $$
declare
  fn   text;
  f    record;
  b    record;
  got  text;
begin
  foreach fn in array array['add_to_roster(text,text,text,text,text)', 'set_member_role(uuid,text)',
                            'school_roster()', 'claim_my_profile()']
  loop
    select p.prosecdef, p.proconfig, p.provolatile into f
      from pg_proc p where p.oid = ('public.' || fn)::regprocedure;
    if not f.prosecdef or f.proconfig is distinct from array['search_path=public, pg_temp'] then
      raise exception '033: % is not security definer with a fixed search_path', fn;
    end if;
    if (fn = 'school_roster()') <> (f.provolatile = 's') then
      raise exception '033: % has volatility %', fn, f.provolatile;
    end if;

    if not has_function_privilege('authenticated', 'public.' || fn, 'EXECUTE') then
      raise exception '033: authenticated cannot execute %', fn;
    end if;
    if has_function_privilege('anon', 'public.' || fn, 'EXECUTE')
       or has_function_privilege('service_role', 'public.' || fn, 'EXECUTE') then
      raise exception '033: anon or service_role can execute %', fn;
    end if;
    if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                where p.oid = ('public.' || fn)::regprocedure
                  and a.privilege_type = 'EXECUTE' and a.grantee = 0) then
      raise exception '033: % is executable by PUBLIC', fn;
    end if;
  end loop;

  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('add_to_roster', 'set_member_role', 'school_roster', 'claim_my_profile');
  if got is distinct from 'add_to_roster(text,text,text,text,text), claim_my_profile(), school_roster(), set_member_role(uuid,text)' then
    raise exception '033: unexpected functions or overloads [%]', got;
  end if;

  if (select prosrc from pg_proc where oid = 'public.claim_my_profile()'::regprocedure) !~ 'email_confirmed_at' then
    raise exception '033: claim_my_profile() does not check email_confirmed_at';
  end if;

  select * into b from _033_before;
  select string_agg(tablename || '.' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                    coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by tablename, policyname)
    into got from pg_policies where schemaname = 'public';
  if got is distinct from b.policies then
    raise exception '033: policies changed';
  end if;

  select string_agg(r.rolname || ':' || c.column_name || ':' || x.priv, ',' order by 1) into got
    from information_schema.columns c
    cross join (values ('anon'), ('authenticated')) r(rolname)
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE']) x(priv)
   where c.table_schema = 'public' and c.table_name = 'profiles'
     and has_column_privilege(r.rolname, 'public.profiles', c.column_name, x.priv);
  if got is distinct from b.profile_columns then
    raise exception '033: column privileges on profiles changed';
  end if;
  if has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'school_id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'auth_user_id', 'UPDATE') then
    raise exception '033: authenticated can update role, school_id or auth_user_id directly (015''s lock is gone)';
  end if;

  raise notice '033: add_to_roster, set_member_role and school_roster for school leads; claims need a confirmed email';
end $$;

notify pgrst, 'reload schema';

commit;
