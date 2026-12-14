-- 045_promote_with_pending.sql
--
-- A teacher with a pending pairing request can't be made a school lead (requirement C12; task 45). Redefines 033's
-- public.set_member_role(p_profile, p_role).
--
-- Since 040 a pairing is between two teachers, and "admin updates pairings" checks that, so a teacher made a lead
-- while in a pending request left it stuck: the lead could neither approve nor reject it. Decided 2026-12-14: the
-- fix is at the role change. Making someone a lead (p_role 'admin') is refused with 22023 while they are host or
-- visitor of a pending pairing of the caller's school:
--
--   "<First Last> has a pending pairing request. Approve or reject it first."
--
-- Approved (and rejected) pairings don't block it: a teacher in last year's pairings can still become a lead.
-- Demoting is never blocked, which is also the way out of the state above if it ever arises. 040's policies are
-- unchanged (asserted).
--
-- Everything else is 033's: the same gates in the same order, codes and messages (42501 not a lead, 22023 a role
-- other than teacher or admin, 42501 your own row, P0002 not on your school's roster), SECURITY DEFINER, volatile,
-- the fixed search_path, EXECUTE for authenticated only.
--
-- Locking, so a write racing the role change can't slip between the check and the update:
--   1. The person's profile row is locked FOR UPDATE. pairings.host_id and visitor_id reference profiles, so a
--      request or a pairing update naming the person takes a key-share lock on that row, which conflicts: a writer
--      that got there first makes this wait, and the check below then sees its row.
--   2. When promoting, the person's pairings of the school are locked FOR UPDATE, so a concurrent change to one of
--      them (an approval or rejection) finishes first.
--   3. The pending check is its own statement, so it reads what was committed by then; then the role is updated.
-- An approval racing the role change is harmless either way (approved pairings don't block). Not closed: a request
-- whose policy check ran before the promotion committed but whose foreign-key lock came after it can still land
-- (the window is the role change itself); closing that needs a check on the pairings side, which C12's decision
-- rules out. The lead can demote, decide the request, and promote again.
--
-- *** Redefines one function. Changes no table, no policy, no row. *** Safe to re-run. Do not re-run 033 after it
-- (it would put back the old set_member_role without the check). Ends with a schema cache reload.
-- Test: scripts/045_verify.sql (rolled back; changes nothing); 033_verify.sql still passes.

begin;

-- What this script must not change, recorded before it runs.
create temporary table _045_before on commit drop as
select
  (select string_agg(tablename || '.' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                     coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by tablename, policyname)
     from pg_policies where schemaname = 'public')
    as policies;

-- Echo what is being replaced.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure::text as fn, md5(p.prosrc) as digest, length(p.prosrc) as len
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = 'set_member_role'
  loop
    raise notice '045: before: % body md5 % (% characters)', f.fn, f.digest, f.len;
  end loop;
end $$;

create or replace function public.set_member_role(p_profile uuid, p_role text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = public, pg_temp
as $$
declare
  rl     text := lower(trim(coalesce(p_role, '')));
  school uuid;
  who    text;
  n      int;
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

  -- 1. The person's row, locked against a pairing write naming them (the foreign keys' key-share lock).
  school := public.my_school_id();
  select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'This person')
    into who
    from public.profiles p
   where p.id = p_profile
     and p.school_id is not null
     and p.school_id = school
     for update;
  if not found then
    raise exception 'That person isn''t on your school''s roster.' using errcode = 'P0002';
  end if;

  if rl = 'admin' then
    -- 2. Their pairings of the school, so a concurrent approval or rejection finishes first.
    perform 1
       from public.pairings pr
      where pr.school_id = school
        and p_profile in (pr.host_id, pr.visitor_id)
        for update;
    -- 3. A fresh look: no pending pairing (C12).
    if exists (select 1
                 from public.pairings pr
                where pr.school_id = school
                  and pr.status = 'pending'
                  and p_profile in (pr.host_id, pr.visitor_id)) then
      raise exception '% has a pending pairing request. Approve or reject it first.', who using errcode = '22023';
    end if;
  end if;

  update public.profiles p
     set role = rl, updated_at = now()
   where p.id = p_profile
     and p.school_id = school;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'That person isn''t on your school''s roster.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.set_member_role(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.set_member_role(uuid, text) to authenticated;

comment on function public.set_member_role(uuid, text) is
  'A school lead sets teacher or admin on a profile of their school, never their own (requirements A4, A10); not '
  'admin while the person is in a pending pairing of the school (C12).';

-- Assert the end state, or roll back.
do $$
declare
  fn  constant regprocedure := 'public.set_member_role(uuid, text)';
  f   record;
  got text;
begin
  select p.prosecdef, p.proconfig, p.provolatile, pg_get_function_result(p.oid) as result, p.prosrc
    into f from pg_proc p where p.oid = fn;
  if not f.prosecdef or f.proconfig is distinct from array['search_path=public, pg_temp'] or f.provolatile <> 'v'
     or f.result <> 'void' then
    raise exception '045: set_member_role is not a volatile SECURITY DEFINER returning void with a fixed search_path';
  end if;
  if f.prosrc !~ 'pending pairing request' or f.prosrc !~* 'for update' then
    raise exception '045: set_member_role does not lock and check pending pairings';
  end if;

  if not has_function_privilege('authenticated', fn, 'EXECUTE') then
    raise exception '045: authenticated cannot execute set_member_role';
  end if;
  if has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception '045: anon or service_role can execute set_member_role';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = fn and a.privilege_type = 'EXECUTE' and a.grantee = 0) then
    raise exception '045: set_member_role is executable by PUBLIC';
  end if;

  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into got
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'set_member_role';
  if got is distinct from 'set_member_role(uuid,text)' then
    raise exception '045: unexpected functions or overloads [%]', got;
  end if;

  select string_agg(tablename || '.' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' ||
                    coalesce(qual, '') || '|' || coalesce(with_check, ''), E'\n' order by tablename, policyname)
    into got from pg_policies where schemaname = 'public';
  if got is distinct from (select policies from _045_before) then
    raise exception '045: policies changed';
  end if;

  -- The gate is there: with no signed-in user (as here), the call is refused.
  begin
    perform public.set_member_role(gen_random_uuid(), 'admin');
    raise exception '045: set_member_role answered a caller who is not a lead';
  exception when insufficient_privilege then
    null;
  end;

  raise notice '045: set_member_role refuses to make a lead of someone in a pending pairing; policies unchanged';
end $$;

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
