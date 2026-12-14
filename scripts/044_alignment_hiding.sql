-- 044_alignment_hiding.sql
--
-- Alignment and domain counts hide 1-4 and 0, and the complement (requirements P17, P1; task 44). Redefines two
-- functions. The gates, the counting rules, SECURITY DEFINER, stable and the grants are 028's and 009's; only what
-- is hidden changes.
--
-- 1. public.strategic_alignment(p_cycle uuid) (028), /admin's "Aligned to priority". 028 hid both counts under 5
--    submitted records only, so with 5 or more "2 of 12 records tagged Belonging" was shown, and so was its
--    complement (the 10 not tagged). Now, as completion_totals() does since 037 (P14):
--      * "few":  aligned is null when it is under 5 (zero included);
--      * "most": aligned is null when submitted - aligned (the records not tagged with the priority) is under 5.
--    "few" wins where both hold. submitted (null under 5) and priority are unchanged. It returns jsonb:
--
--      { "submitted": n, or null under 5,
--        "aligned":   n, or null under 5 submitted, with no priority, or hidden as above,
--        "priority":  the cycle's strategic_priority as stored, or null when it is empty,
--        "hidden":    { "submitted": "few", "aligned": "few" | "most" } }
--
--    "hidden" names why each count is null for privacy and has no key for a shown count ({} when nothing is
--    hidden). Under 5 submitted records both are "few" (aligned can't exceed submitted); with no priority aligned is
--    null without a key (there is nothing to count).
--
-- 2. public.concern_domain_counts(p_cycle uuid) (009), table (domain concern_domain, n int). 009 returned a row only
--    for a domain with submitted records, so a missing row read as 0 and a null as 1-4 (P1 counts zero as under 5).
--    Now one row per value of concern_domain, in enum order (all five), n null under 5, zero included. The gate is
--    009's (is_school_admin(); the cycle filtered to my_school_id()), so another school's or a missing cycle gives
--    five null rows, as a cycle with no records does. Nothing in the app calls it today.
--
-- Before replacing, it prints each function's current body digest (md5 and length) so the apply log shows what it
-- replaced; it does not refuse on it (the coordinator diffs live's prosrc with 028's and 009's first).
--
-- *** Redefines two functions. Changes no table, no policy, no row. *** Safe to re-run. Do not re-run 028 or 009
-- after it. Ends with a schema cache reload.
-- Test: scripts/044_verify.sql (rolled back; changes nothing); 028_verify.sql, 041_verify.sql and
-- privacy_verify.sql expect it.

begin;

-- 0. Echo what is being replaced.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure::text as fn, md5(p.prosrc) as digest, length(p.prosrc) as len
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('strategic_alignment', 'concern_domain_counts')
     order by 1
  loop
    raise notice '044: before: % body md5 % (% characters)', f.fn, f.digest, f.len;
  end loop;
end $$;

-- 1. Alignment: aligned hidden under 5 or with fewer than 5 not aligned.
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
  band       text;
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

  -- P1: under 5 (zero included); P17: fewer than 5 not aligned. Only when there is something to count.
  band := case when norm is null then null
               when n_sub < 5 or n_aligned < 5 then 'few'
               when n_sub - n_aligned < 5 then 'most' end;

  return jsonb_build_object(
    'submitted', case when n_sub < 5 then null else n_sub end,
    'aligned',   case when norm is null or band is not null then null else n_aligned end,
    'priority',  case when norm is null then null else priority end,
    'hidden',    jsonb_strip_nulls(jsonb_build_object(
                   'submitted', case when n_sub < 5 then 'few' end,
                   'aligned',   band)));
end $$;

revoke execute on function public.strategic_alignment(uuid) from public, anon;
grant   execute on function public.strategic_alignment(uuid) to authenticated;

comment on function public.strategic_alignment(uuid) is
  'Admin-only strategic alignment for one cycle of the caller''s school (D3, D7): submitted records, those '
  'tagged with the cycle''s priority (case and spacing ignored), and the priority. Submitted null under 5; aligned '
  'null under 5 or with fewer than 5 not aligned (P1, P17); "hidden" says why. Returns totals only; '
  'conversation_logs stays pair-private (011).';

-- 2. Domain counts: every domain, null under 5, zero included.
create or replace function public.concern_domain_counts(p_cycle uuid)
  returns table (domain public.concern_domain, n int)
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  MIN_CELL constant int := 5;
begin
  if not public.is_school_admin() then
    raise exception 'concern_domain_counts: admin only' using errcode = '42501';
  end if;

  return query
    select d.value,
           case when coalesce(x.cnt, 0) >= MIN_CELL then x.cnt::int else null end
      from unnest(enum_range(null::public.concern_domain)) with ordinality as d(value, ord)
      left join (
        select cl.domain as dom, count(*) as cnt
          from public.conversation_logs cl
          join public.cycles c on c.id = cl.cycle_id
         where cl.cycle_id = p_cycle
           and c.school_id = public.my_school_id()   -- cannot read another school
           and cl.status   = 'submitted'
         group by cl.domain
      ) x on x.dom = d.value
     order by d.ord;
end $$;

revoke execute on function public.concern_domain_counts(uuid) from public, anon;
grant   execute on function public.concern_domain_counts(uuid) to authenticated;

comment on function public.concern_domain_counts(uuid) is
  'Admin-only submitted conversation records per domain of concern for one cycle of the caller''s school: one row '
  'per domain in enum order, n null under 5, zero included (P1, P17). Counts only; conversation_logs stays '
  'pair-private (011).';

-- 3. Assert the end state.
do $$
declare
  fn    regprocedure;
  ok    boolean;
  got   text;
begin
  foreach fn in array array['public.strategic_alignment(uuid)'::regprocedure,
                            'public.concern_domain_counts(uuid)'::regprocedure]
  loop
    select p.prosecdef and p.provolatile = 's'
           and coalesce('search_path=public, pg_temp' = any (p.proconfig), false)
      into ok from pg_proc p where p.oid = fn;
    if not ok then
      raise exception '044: % is not a stable SECURITY DEFINER with a fixed search_path', fn;
    end if;
    if not has_function_privilege('authenticated', fn, 'execute') then
      raise exception '044: authenticated cannot execute %', fn;
    end if;
    if has_function_privilege('anon', fn, 'execute') then
      raise exception '044: anon can execute %', fn;
    end if;
    if exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                where p.oid = fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
      raise exception '044: PUBLIC can execute %', fn;
    end if;
    if exists (select 1 from pg_proc p where p.oid = fn and p.proacl is null) then
      raise exception '044: % has default privileges (PUBLIC may execute it)', fn;
    end if;

    -- The gate is there: with no signed-in user (as here), the call is refused.
    begin
      execute format('select count(*) from (select %s(gen_random_uuid())) x', fn::oid::regproc);
      raise exception '044: % answered a caller who is not an admin', fn;
    exception when insufficient_privilege then
      null;
    end;
  end loop;

  select string_agg(p.oid::regprocedure::text || ' -> ' || pg_get_function_result(p.oid), ', ' order by 1)
    into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('strategic_alignment', 'concern_domain_counts');
  if got is distinct from 'concern_domain_counts(uuid) -> TABLE(domain concern_domain, n integer), '
                          'strategic_alignment(uuid) -> jsonb' then
    raise exception '044: unexpected functions, overloads or result types [%]', got;
  end if;

  -- The new rules are in the bodies.
  if (select prosrc from pg_proc where oid = 'public.strategic_alignment(uuid)'::regprocedure)
       !~ 'n_sub - n_aligned < 5' then
    raise exception '044: strategic_alignment() does not hide a complement under 5';
  end if;
  if (select prosrc from pg_proc where oid = 'public.concern_domain_counts(uuid)'::regprocedure)
       !~ 'enum_range' then
    raise exception '044: concern_domain_counts() does not return every domain';
  end if;

  raise notice '044: strategic_alignment() hides aligned under 5 and its complement under 5; '
               'concern_domain_counts() returns all five domains, null under 5';
end $$;

commit;

-- PostgREST serves functions from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
