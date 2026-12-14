-- 032: a teacher's first sign-in claims their roster row (requirement A5).
--
-- Until now a login was linked to its profile by hand in SQL (docs/SETUP.md step 5). A real school's roster arrives
-- as profiles with an email and no login (auth_user_id null); each teacher must end up linked to their own row,
-- automatically, once, and never by guessing.
--
-- public.claim_my_profile() is called by /auth/callback after every sign-in. It returns one of:
--   linked     the caller already has a profile (auth_user_id = auth.uid()). Changes nothing.
--   claimed    exactly one profile has lower(email) = my_email(), auth_user_id null and is_demo false. Its
--              auth_user_id is set to the caller.
--   none       no such profile. Changes nothing.
--   ambiguous  more than one such profile (two schools' rosters, or a duplicate in one). Changes nothing.
--
-- The email comes from the verified session (my_email(), which reads auth.users for auth.uid()), never from an
-- argument: the function takes none. A profile linked to another login is never touched.
--
-- It is SECURITY DEFINER because 015 locks auth_user_id against every self-service update (a column grant) and the
-- update policy only matches rows already yours. The function runs as its owner, postgres, which owns profiles
-- (not FORCE ROW LEVEL SECURITY), so neither applies inside it; outside it both still hold. Only authenticated may
-- execute it.
--
-- Races: two sign-ins for one email (a double callback) are queued on a transaction-scoped advisory lock keyed on
-- the email, so the second sees the first's claim and returns linked. The candidate rows are also locked FOR UPDATE
-- and the update re-checks auth_user_id is null; the unique key on auth_user_id is a last guard.
--
-- No table, policy or grant on a table changes. Asserts its end state. Safe to re-run.
-- Test: scripts/032_verify.sql (rolled back; changes nothing).

begin;

-- What this script must not change, recorded before it runs.
create temporary table _032_before on commit drop as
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

revoke all on function public.claim_my_profile() from public, anon, authenticated, service_role;
grant execute on function public.claim_my_profile() to authenticated;

comment on function public.claim_my_profile() is
  'Links the signed-in login to its roster row by verified email (requirement A5). Returns linked, claimed, none or ambiguous. Called by /auth/callback.';

-- Assert the end state, or roll back.
do $$
declare
  f record;
  b record;
  got text;
begin
  select p.prosecdef, p.proconfig, p.provolatile, p.prorettype::regtype::text as ret,
         p.proowner::regrole::text as owner
    into f
    from pg_proc p where p.oid = 'public.claim_my_profile()'::regprocedure;
  if not f.prosecdef or f.proconfig is distinct from array['search_path=public, pg_temp']
     or f.provolatile <> 'v' or f.ret <> 'text' then
    raise exception '032: claim_my_profile() is not a volatile security definer returning text with a fixed search_path';
  end if;

  select string_agg(p.oid::regprocedure::text, ', ') into got
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'claim_my_profile';
  if got is distinct from 'claim_my_profile()' then
    raise exception '032: claim_my_profile overloads are [%], expected only claim_my_profile()', got;
  end if;

  if not has_function_privilege('authenticated', 'public.claim_my_profile()', 'EXECUTE') then
    raise exception '032: authenticated cannot execute claim_my_profile()';
  end if;
  if has_function_privilege('anon', 'public.claim_my_profile()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.claim_my_profile()', 'EXECUTE') then
    raise exception '032: anon or service_role can execute claim_my_profile()';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = 'public.claim_my_profile()'::regprocedure
                and a.privilege_type = 'EXECUTE' and a.grantee = 0) then
    raise exception '032: claim_my_profile() is executable by PUBLIC';
  end if;

  select * into b from _032_before;
  select string_agg(tablename || '.' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                    coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by tablename, policyname)
    into got from pg_policies where schemaname = 'public';
  if got is distinct from b.policies then
    raise exception '032: policies changed';
  end if;

  select string_agg(r.rolname || ':' || c.column_name || ':' || x.priv, ',' order by 1) into got
    from information_schema.columns c
    cross join (values ('anon'), ('authenticated')) r(rolname)
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE']) x(priv)
   where c.table_schema = 'public' and c.table_name = 'profiles'
     and has_column_privilege(r.rolname, 'public.profiles', c.column_name, x.priv);
  if got is distinct from b.profile_columns then
    raise exception '032: column privileges on profiles changed';
  end if;
  if has_column_privilege('authenticated', 'public.profiles', 'auth_user_id', 'UPDATE') then
    raise exception '032: authenticated can update profiles.auth_user_id directly (015''s lock is gone)';
  end if;

  -- Claiming happens on sign-in only, through this function: no trigger on auth.users writes profiles.
  select string_agg(t.tgname || ' -> ' || t.tgfoid::regprocedure::text, ', ') into got
    from pg_trigger t
   where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal
     and t.tgfoid in (select oid from pg_proc where pronamespace = 'public'::regnamespace);
  if got is not null then
    raise exception '032: a trigger on auth.users calls a public function: %', got;
  end if;

  raise notice '032: claim_my_profile() links a sign-in to its one unclaimed roster row by verified email';
end $$;

commit;
