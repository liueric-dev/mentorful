-- 047_partner_emails.sql
--
-- A teacher sees the email address of the people they are paired with (requirements T5, changed 2026-12-14, and
-- T7; task 46). The teacher dashboard's visit cards have an "Email <first name>" button, a mailto: link to that
-- partner's school address. faculty_directory (031) still has no email and profiles stays own-row; this function
-- is the only way a teacher reads another person's address, and only a partner's.
--
-- public.my_partner_emails() returns table (profile_id uuid, email text): for each APPROVED pairing in
-- my_school_id() where my_profile_id() is the host or the visitor (any cycle), the other person's id and
-- lower(email), distinct. A person with no email is skipped. A pending or rejected pairing gives nothing; a caller
-- with no profile (or no school) gets no rows. The other person must also be in the pairing's school (they always
-- are: 019/040's policies; checked anyway).
--
-- SECURITY DEFINER (profiles is own-row for the caller), stable, search_path empty (every name is qualified),
-- authenticated only: revoked from PUBLIC and anon.
--
-- *** Adds one function. Changes no table, no policy, no grant on a table, no row. *** Safe to re-run. Rule 9: no
-- visitor write, so reset_demo() is unaffected. Ends with a schema cache reload.
-- The app works without it (no Email buttons); with it, the visit cards show them.
-- Test: scripts/047_verify.sql (rolled back; changes nothing).

begin;

-- 0. Echo what is being replaced, if anything.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure::text as fn, md5(p.prosrc) as digest, length(p.prosrc) as len
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = 'my_partner_emails'
     order by 1
  loop
    raise notice '047: before: % body md5 % (% characters)', f.fn, f.digest, f.len;
  end loop;
end $$;

-- 1. The function.
create or replace function public.my_partner_emails()
  returns table (profile_id uuid, email text)
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select distinct pr.id, lower(pr.email)
    from public.pairings p
    join public.profiles pr
      on pr.id = case when p.host_id = public.my_profile_id() then p.visitor_id else p.host_id end
   where p.status = 'approved'
     and p.school_id = public.my_school_id()
     and public.my_profile_id() in (p.host_id, p.visitor_id)
     and pr.school_id = p.school_id
     and pr.email is not null;
$$;

revoke all on function public.my_partner_emails() from public, anon;
grant execute on function public.my_partner_emails() to authenticated;

comment on function public.my_partner_emails() is
  'The email addresses of the caller''s partners in approved pairings of their school, any cycle (T5, T7): '
  'profile id and lower(email), distinct. Nothing for anyone else; authenticated only.';

-- 2. Assert the end state.
do $$
declare
  fn  constant regprocedure := 'public.my_partner_emails()'::regprocedure;
  ok  boolean;
  got text;
  n   int;
begin
  select p.prosecdef and p.provolatile = 's'
         and coalesce(p.proconfig && array['search_path=""', 'search_path='], false)
    into ok from pg_proc p where p.oid = fn;
  if not ok then
    raise exception '047: my_partner_emails() is not a stable SECURITY DEFINER with an empty search_path';
  end if;
  if not has_function_privilege('authenticated', fn, 'execute') then
    raise exception '047: authenticated cannot execute my_partner_emails()';
  end if;
  if has_function_privilege('anon', fn, 'execute') then
    raise exception '047: anon can execute my_partner_emails()';
  end if;
  if exists (select 1 from pg_proc p where p.oid = fn and p.proacl is null) then
    raise exception '047: my_partner_emails() has default privileges (PUBLIC may execute it)';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception '047: PUBLIC can execute my_partner_emails()';
  end if;

  select string_agg(p.oid::regprocedure::text || ' -> ' || pg_get_function_result(p.oid), ', ' order by 1)
    into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'my_partner_emails';
  if got is distinct from 'my_partner_emails() -> TABLE(profile_id uuid, email text)' then
    raise exception '047: unexpected functions, overloads or result types [%]', got;
  end if;

  -- With no signed-in user (as here), there is no profile, so no rows.
  select count(*) into n from public.my_partner_emails();
  if n <> 0 then
    raise exception '047: my_partner_emails() returned % rows with no signed-in user', n;
  end if;

  raise notice '047: my_partner_emails() is in place: authenticated only, partners in approved pairings only';
end $$;

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
