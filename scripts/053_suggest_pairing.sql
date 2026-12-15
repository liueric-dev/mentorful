-- 053: a teacher suggests a partner for the next cycle, one per role (requirement C14; task 50).
--
-- Before a cycle starts, a teacher can suggest whom they'd like to visit and whom they'd like to host. The lead
-- makes the pairs (Approvals on /admin: "Pair them" approves, "Dismiss" rejects). A teacher holds at most one
-- suggestion per role per cycle: a new one replaces their earlier pending one for that role, which is how they
-- change their mind. Teachers can't delete pairings (no delete policy), so the replace is this function:
--
--   public.suggest_pairing(p_cycle uuid, p_colleague uuid, p_direction text, p_domain concern_domain,
--                          p_tag text default null) -> uuid
--     SECURITY DEFINER, volatile, search_path '', authenticated only (revoked from PUBLIC and anon). In one call:
--       42501 without a profile and school, or unless the caller is a teacher (leads are never paired, C11);
--       42501 "That cycle isn't one of your school's." for another school's cycle or a missing one;
--       22023 "<Cycle> has already started. ..." unless its starts_at is after current_date (a started cycle keeps
--         today's request path, a plain insert under 040's policy, whose status the visit cards show);
--       22023 for a status other than upcoming or active, a direction other than visit / host, yourself, a
--         colleague who isn't a teacher of your school, no domain, or no tag when the cycle has no priority (the
--         tag defaults to the cycle's priority; trimmed, at most 80 characters);
--       an advisory lock per caller and cycle; then deletes the caller's own PENDING pairings of that cycle for
--       that role (requested_by = the caller, and the caller the visitor for 'visit' / the host for 'host');
--       then inserts the new pending one (requested_by the caller, school from the cycle) and returns its id.
--       23505 when the pair already exists in that cycle (any status; C4's key), with nothing deleted.
--     Never deletes an approved or rejected pairing, or one someone else asked for. The rules are 040's "teacher
--     requests own pairing" policy (self, same school, both teachers, the cycle in the caller's school), checked
--     here because the function runs as its owner.
--
-- Rule 9: a visitor's suggestion is a pending pairing in the demo school. reset_demo() (051, unchanged) deletes
-- every pairing of the demo school and puts the snapshot's back, and deletes a cycle a visitor added with its
-- pairings, so nothing a visitor writes here survives the night. reset_demo() is not redefined.
--
-- No table, policy or grant on a table changes. Asserts its end state; safe to re-run; ends with a schema cache
-- reload. Test: scripts/053_verify.sql (rolled back).

begin;

do $$
begin
  if to_regprocedure('public.my_profile_id()') is null or to_regprocedure('public.my_school_id()') is null
     or to_regtype('public.concern_domain') is null then
    raise exception '053: my_profile_id(), my_school_id() or the concern_domain type is missing.';
  end if;
  if to_regprocedure('public.suggest_pairing(uuid,uuid,text,public.concern_domain,text)') is not null then
    raise notice '053: before: suggest_pairing() body md5 %',
                 (select md5(prosrc) from pg_proc
                   where oid = 'public.suggest_pairing(uuid,uuid,text,public.concern_domain,text)'::regprocedure);
  end if;
end $$;

create or replace function public.suggest_pairing(
  p_cycle     uuid,
  p_colleague uuid,
  p_direction text,
  p_domain    public.concern_domain,
  p_tag       text default null
)
  returns uuid
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  me     uuid := public.my_profile_id();
  school uuid := public.my_school_id();
  c      record;
  tag    text;
  new_id uuid;
begin
  if me is null or school is null then
    raise exception 'You need a profile in a school to suggest a partner.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = me and p.role = 'teacher') then
    raise exception 'Only teachers suggest partners; school leads aren''t paired.' using errcode = '42501';
  end if;

  select cy.id, cy.name, cy.status, cy.starts_at, cy.strategic_priority into c
    from public.cycles cy where cy.id = p_cycle and cy.school_id = school;
  if not found then
    raise exception 'That cycle isn''t one of your school''s.' using errcode = '42501';
  end if;
  if c.starts_at is null or c.starts_at <= current_date then
    raise exception '% has already started. Ask for a pairing on your visit cards instead.', c.name
      using errcode = '22023';
  end if;
  if c.status is null or c.status not in ('upcoming', 'active') then
    raise exception '% isn''t taking suggestions.', c.name using errcode = '22023';
  end if;
  if p_direction is null or p_direction not in ('visit', 'host') then
    raise exception 'Choose who visits whose classroom.' using errcode = '22023';
  end if;
  if p_colleague is null or p_colleague = me then
    raise exception 'Choose a colleague other than yourself.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = p_colleague and p.school_id = school and p.role = 'teacher') then
    raise exception 'That colleague isn''t a teacher at your school.' using errcode = '22023';
  end if;
  if p_domain is null then
    raise exception 'Choose a domain to work in.' using errcode = '22023';
  end if;
  tag := coalesce(nullif(btrim(p_tag), ''), nullif(btrim(c.strategic_priority), ''));
  if tag is null then
    raise exception 'Add a strategic tag: % has no priority to use.', c.name using errcode = '22023';
  end if;
  if char_length(tag) > 80 then
    raise exception 'Keep the strategic tag to 80 characters.' using errcode = '22023';
  end if;

  -- One suggestion per role and cycle: the caller's earlier pending one for this role goes first.
  perform pg_advisory_xact_lock(hashtextextended('suggest_pairing:' || me::text || ':' || p_cycle::text, 0));
  delete from public.pairings pr
   where pr.cycle_id = p_cycle and pr.status = 'pending' and pr.requested_by = me
     and (case when p_direction = 'visit' then pr.visitor_id = me else pr.host_id = me end);

  begin
    insert into public.pairings (school_id, cycle_id, host_id, visitor_id, status, requested_by, domain, strategic_tag)
    values (school, p_cycle,
            case when p_direction = 'host' then me else p_colleague end,
            case when p_direction = 'host' then p_colleague else me end,
            'pending', me, p_domain, tag)
    returning id into new_id;
  exception when unique_violation then
    -- C4's key on (cycle, host, visitor); the whole call rolls back, so nothing was deleted.
    raise exception 'This pairing already exists in %.', c.name using errcode = '23505';
  end;
  return new_id;
end $$;

revoke all on function public.suggest_pairing(uuid, uuid, text, public.concern_domain, text)
  from public, anon, authenticated, service_role;
grant execute on function public.suggest_pairing(uuid, uuid, text, public.concern_domain, text) to authenticated;

comment on function public.suggest_pairing(uuid, uuid, text, public.concern_domain, text) is
  'A teacher suggests a partner for a cycle that hasn''t started (C14; 053): replaces the caller''s own pending '
  'suggestion for that role in that cycle with a new pending pairing, under 040''s rules (self, same school, both '
  'teachers). Never touches an approved or rejected pairing or anyone else''s. authenticated only.';

-- Assert the end state, or roll back.
do $$
declare
  f   constant regprocedure := 'public.suggest_pairing(uuid,uuid,text,public.concern_domain,text)';
  pr  record;
  got text;
begin
  select p.prosecdef, p.provolatile, p.proconfig, p.prorettype::regtype::text as rettype,
         r.rolsuper or r.rolbypassrls as bypass into pr
    from pg_proc p join pg_roles r on r.oid = p.proowner where p.oid = f;
  if not pr.prosecdef or pr.provolatile <> 'v' or pr.proconfig is distinct from array['search_path=""']
     or pr.rettype <> 'uuid' then
    raise exception '053: suggest_pairing() is not a volatile security definer returning uuid with search_path ''''';
  end if;
  if not pr.bypass then
    raise exception '053: suggest_pairing()''s owner neither is a superuser nor bypasses RLS';
  end if;
  select string_agg(x.r, ',' order by x.r collate "C") into got
    from unnest(array['anon', 'authenticated', 'service_role']) x(r)
   where has_function_privilege(x.r, f, 'EXECUTE');
  if got is distinct from 'authenticated'
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = f and a.grantee = 0) then
    raise exception '053: suggest_pairing() is executable by [%] (or PUBLIC), expected [authenticated]', got;
  end if;
  if (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'suggest_pairing') <> 1 then
    raise exception '053: suggest_pairing() has overloads';
  end if;
  -- With no signed-in user (as here), the call is refused.
  begin
    perform public.suggest_pairing(gen_random_uuid(), gen_random_uuid(), 'visit', 'CLASSROOM', null);
    raise exception '053: suggest_pairing() answered a caller with no profile';
  exception when insufficient_privilege then
    null;
  end;
  raise notice '053: suggest_pairing() in place (authenticated only; md5 %)',
               (select md5(prosrc) from pg_proc where oid = f);
end $$;

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
