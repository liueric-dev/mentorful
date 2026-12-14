-- 028_strategic_alignment.sql
--
-- The school lead sees how much of the cycle's coaching was about its strategic priority (requirements D3, D7;
-- task 22), without reading a single conversation log. Same pattern as conversation_log_count() (014): a
-- SECURITY DEFINER function that returns totals, never rows. conversation_logs stays pair-private (011).
--
-- public.strategic_alignment(p_cycle uuid) returns jsonb:
--
--   { "submitted": submitted records in the cycle, or null under 5 (P1),
--     "aligned":   those whose strategic_tag matches the cycle's priority, or null under 5 or with no priority,
--     "priority":  the cycle's own strategic_priority as stored, or null when it is empty }
--
-- Aligned (D7): the tag and the priority match after both are lower-cased, with every run of whitespace
-- collapsed to one space and the ends trimmed ("  ai   ADOPTION " matches "AI Adoption"). Drafts never count.
-- The rule is written once, in public.normalise_tag(), which nobody but its owner may call.
--
-- Who may call it: a school admin (is_school_admin()), for a cycle of their own school (my_school_id()).
-- Anyone else gets 42501; a cycle that does not exist gets the same error as another school's, so the
-- function cannot be used to probe for cycles. anon cannot execute it at all.
--
-- Differencing: the lead can watch the percent move when one record is submitted. The tag is low-sensitivity
-- (the pairing the lead already sees carries one) and the under-5 rule is the agreed guard (task 22).
--
-- *** Adds two functions. Changes no table, no policy, no row. *** Safe to re-run.
-- Test: scripts/028_verify.sql (rolled back; changes nothing).

begin;

-- 1. The normalisation, written once. Private: only its owner (postgres) may call it, which is enough for the
--    SECURITY DEFINER function below, since that runs as its owner too.
create or replace function public.normalise_tag(p text)
  returns text
  language sql
  immutable
  parallel safe
  set search_path = ''
as $$
  select pg_catalog.lower(pg_catalog.btrim(pg_catalog.regexp_replace(p, '\s+', ' ', 'g')))
$$;

revoke execute on function public.normalise_tag(text) from public, anon, authenticated, service_role;

comment on function public.normalise_tag(text) is
  'Strategic tag normalisation (D7): lower case, whitespace runs collapsed to one space, ends trimmed. '
  'Private: only its owner may execute it; strategic_alignment() (028) calls it.';

-- 2. The alignment totals.
create or replace function public.strategic_alignment(p_cycle uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  school     uuid := public.my_school_id();
  priority   text;
  norm       text;
  n_sub      int;
  n_aligned  int;
begin
  if not public.is_school_admin() then
    raise exception 'strategic_alignment: admin only' using errcode = '42501';
  end if;

  select c.strategic_priority into priority
    from public.cycles c
   where c.id = p_cycle and c.school_id = school;
  if school is null or not found then
    raise exception 'strategic_alignment: not a cycle of your school' using errcode = '42501';
  end if;

  norm := nullif(public.normalise_tag(priority), '');

  select count(*),
         count(*) filter (where norm is not null and public.normalise_tag(l.strategic_tag) = norm)
    into n_sub, n_aligned
    from public.conversation_logs l
   where l.cycle_id = p_cycle
     and l.school_id = school
     and l.status = 'submitted';

  return jsonb_build_object(
    'submitted', case when n_sub < 5 then null else n_sub end,
    'aligned',   case when n_sub < 5 or norm is null then null else n_aligned end,
    'priority',  case when norm is null then null else priority end);
end $$;

revoke execute on function public.strategic_alignment(uuid) from public, anon;
grant   execute on function public.strategic_alignment(uuid) to authenticated;

comment on function public.strategic_alignment(uuid) is
  'Admin-only strategic alignment for one cycle of the caller''s school (D3, D7): submitted records, those '
  'tagged with the cycle''s priority (case and spacing ignored), and the priority. Both counts null under 5 '
  'submitted records (P1). Returns totals only; conversation_logs stays pair-private (011).';

-- 3. Assert the end state.
do $$
declare
  fn    constant regprocedure := 'public.strategic_alignment(uuid)';
  norm  constant regprocedure := 'public.normalise_tag(text)';
  ok    boolean;
  got   text;
begin
  select p.prosecdef and p.provolatile = 's'
         and coalesce('search_path=public, pg_temp' = any (p.proconfig), false)
    into ok from pg_proc p where p.oid = fn;
  if not ok then
    raise exception '028: strategic_alignment is not a stable SECURITY DEFINER with a fixed search_path';
  end if;
  if has_function_privilege('anon', fn, 'execute') then
    raise exception '028: anon can execute strategic_alignment';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
              where p.oid = fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception '028: PUBLIC can execute strategic_alignment';
  end if;
  if not has_function_privilege('authenticated', fn, 'execute') then
    raise exception '028: authenticated cannot execute strategic_alignment';
  end if;

  -- The helper: immutable, and executable by its owner only.
  select p.provolatile = 'i' and not p.prosecdef into ok from pg_proc p where p.oid = norm;
  if not ok then
    raise exception '028: normalise_tag is not an immutable SECURITY INVOKER function';
  end if;
  select string_agg(coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC'), ', ') into got
    from pg_proc p, aclexplode(p.proacl) a
   where p.oid = norm and a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner;
  if got is not null then
    raise exception '028: normalise_tag is executable by %', got;
  end if;
  if exists (select 1 from pg_proc p where p.oid = norm and p.proacl is null) then
    raise exception '028: normalise_tag has default privileges (PUBLIC may execute it)';
  end if;
  select string_agg(r, ', ') into got from unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, norm, 'execute');
  if got is not null then
    raise exception '028: % can execute normalise_tag', got;
  end if;

  got := public.normalise_tag(E'  AI \t  adoption\n');
  if got is distinct from 'ai adoption' then
    raise exception '028: normalise_tag gave [%], expected [ai adoption]', got;
  end if;

  -- The gate is there: with no signed-in user (as here), the call is refused.
  begin
    perform public.strategic_alignment(gen_random_uuid());
    raise exception '028: strategic_alignment answered a caller who is not an admin';
  exception when insufficient_privilege then
    null;
  end;

  raise notice '028: strategic_alignment() is admin-only, own school only, totals only; normalise_tag() is private';
end $$;

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
