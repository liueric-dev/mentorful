-- 040: faculty means teachers (requirements C11, D8; task 37).
--
-- Decided 2026-12-14: the faculty are the profiles with role = 'teacher'. School leads (admin) run the program: they
-- are not on the map, not in /admin's faculty cards or Participation, and are never paired.
--
--   * public.faculty_directory (031) gains `role` as its last column, so the map, /admin and the pairing form can
--     list teachers only. Everything else about the view is 031's: owner's rights on purpose, a security barrier,
--     the my_school_id() filter, SELECT for authenticated only.
--   * The three pairing write policies (019, recreated by 031) count the pairing's two people through the view as
--     before, and now count only teachers: a pairing's host and visitor must both be teachers, for a teacher's
--     request and for the admin's insert and update.
--
-- Preflight: refuses, naming them, if any pairing in any school already has a host or visitor who is not a teacher.
-- On live, apply right after reset_demo(), which removes a visitor's requests. Changes no rows.
--
-- Known and accepted (REQUIREMENTS C12): a pairing whose person is later made a lead (set_member_role) stays
-- readable, but the lead can no longer approve, reject or otherwise update it.
--
-- *** Do not re-run 031 after 040 ***: its view has no `role` column, so `create or replace view` fails (a view's
-- column cannot be dropped that way) and 031 changes nothing; if it ever succeeded it would put the any-profile
-- people count back.
--
-- Enumerate, echo, replace, assert. Safe to re-run. Ends with a schema cache reload.
-- Test: scripts/040_verify.sql (rolled back; changes nothing).

begin;

-- 1. Preflight: no pairing may already have a non-teacher in it.
do $$
declare bad text;
begin
  select string_agg(format('pairing %s (school %s): %s %s %s is %s', x.id, x.school_id, x.side,
                           coalesce(p.first_name, ''), coalesce(p.last_name, ''), coalesce(p.role, 'no role')),
                    '; ' order by x.id, x.side)
    into bad
    from (select id, school_id, 'host' as side, host_id as person from public.pairings
          union all
          select id, school_id, 'visitor', visitor_id from public.pairings) x
    join public.profiles p on p.id = x.person
   where p.role is distinct from 'teacher';
  if bad is not null then
    raise exception '040: these pairings have someone who is not a teacher; resolve them first (reset_demo() on the demo): %', bad;
  end if;
end $$;

-- 2. The view: 031's, with role last. Owner's rights on purpose (see 031's header); it filters to the caller's school.
create or replace view public.faculty_directory
  with (security_invoker = false, security_barrier = true)
as
  select id, school_id, first_name, last_name, department, strength_tags, teaching_style, archetype_id, is_demo, role
    from public.profiles
   where school_id = public.my_school_id();

comment on view public.faculty_directory is
  'Colleagues: the columns other teachers may see, for the caller''s school only (031, T5; 040 added role). Runs '
  'with its owner''s rights by design and filters on my_school_id() itself; SELECT only, authenticated only.';

revoke all on public.faculty_directory from public, anon, authenticated;
grant select on public.faculty_directory to authenticated;

-- 3. pairings: drop every write policy, loudly, and recreate 031's three with the count limited to teachers.
do $$
declare p record;
begin
  for p in
    select policyname, cmd, roles::text as roles, coalesce(with_check, '<none>') as with_check
      from pg_policies
     where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'UPDATE', 'ALL')
     order by policyname
  loop
    raise notice '040: dropping pairings policy "%" (%, roles=%, with check: %)', p.policyname, p.cmd, p.roles, p.with_check;
    execute format('drop policy %I on public.pairings', p.policyname);
  end loop;
end $$;

create policy "teacher requests own pairing" on public.pairings
  for insert to authenticated
  with check (
        school_id    = public.my_school_id()
    and requested_by = public.my_profile_id()
    and (host_id = public.my_profile_id() or visitor_id = public.my_profile_id())
    and status = 'pending'
    and approved_by is null
    and approved_at is null
    and exists (select 1 from public.cycles c where c.id = cycle_id and c.school_id = public.my_school_id())
    and (select count(*) from public.faculty_directory p where p.id in (host_id, visitor_id) and p.role = 'teacher') = 2
  );

create policy "admin writes pairings" on public.pairings
  for insert to authenticated
  with check (
        public.is_school_admin()
    and school_id = public.my_school_id()
    and exists (select 1 from public.cycles c where c.id = cycle_id and c.school_id = public.my_school_id())
    and (select count(*) from public.faculty_directory p where p.id in (host_id, visitor_id) and p.role = 'teacher') = 2
  );

create policy "admin updates pairings" on public.pairings
  for update to authenticated
  using (public.is_school_admin() and school_id = public.my_school_id())
  with check (
        public.is_school_admin()
    and school_id = public.my_school_id()
    and exists (select 1 from public.cycles c where c.id = cycle_id and c.school_id = public.my_school_id())
    and (select count(*) from public.faculty_directory p where p.id in (host_id, visitor_id) and p.role = 'teacher') = 2
  );

-- 4. Assert the end state.
do $$
declare
  got   text;
  v     oid := 'public.faculty_directory'::regclass;
  priv  text;
  parts text[] := '{}';
begin
  -- The view: owner's rights, a security barrier, the school filter, and exactly these columns.
  if not exists (select 1 from pg_class where oid = v and relkind = 'v') then
    raise exception '040: public.faculty_directory is not a view';
  end if;
  if not (select coalesce('security_barrier=true' = any(reloptions), false) from pg_class where oid = v) then
    raise exception '040: faculty_directory is not a security barrier view';
  end if;
  if (select coalesce('security_invoker=true' = any(reloptions), false) from pg_class where oid = v) then
    raise exception '040: faculty_directory runs with the caller''s rights; it would show only their own row';
  end if;
  if pg_get_viewdef(v) !~ 'school_id = (public\.)?my_school_id\(\)' then
    raise exception '040: faculty_directory does not filter on my_school_id(): %', pg_get_viewdef(v);
  end if;

  select string_agg(attname, ',' order by attnum) into got
    from pg_attribute where attrelid = v and attnum > 0 and not attisdropped;
  if got is distinct from 'id,school_id,first_name,last_name,department,strength_tags,teaching_style,archetype_id,is_demo,role' then
    raise exception '040: faculty_directory columns are [%]', got;
  end if;

  if (select relforcerowsecurity from pg_class where oid = 'public.profiles'::regclass) then
    raise exception '040: profiles has FORCE ROW LEVEL SECURITY; the view would show only the caller''s own row';
  end if;
  if not exists (
    select 1 from pg_class c join pg_roles r on r.oid = c.relowner
     where c.oid = v
       and (c.relowner = (select relowner from pg_class where oid = 'public.profiles'::regclass)
            or r.rolsuper or r.rolbypassrls)
  ) then
    raise exception '040: faculty_directory''s owner neither owns profiles nor bypasses RLS';
  end if;

  -- Privileges: authenticated may only read it; anon nothing.
  foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
    if has_table_privilege('authenticated', v, priv) then parts := parts || ('authenticated:' || priv); end if;
    if has_table_privilege('anon', v, priv) then parts := parts || ('anon:' || priv); end if;
  end loop;
  if has_any_column_privilege('authenticated', v, 'UPDATE') or has_any_column_privilege('authenticated', v, 'INSERT') then
    parts := parts || 'authenticated:column writes'::text;
  end if;
  if has_any_column_privilege('anon', v, 'SELECT') then
    parts := parts || 'anon:column reads'::text;
  end if;
  got := array_to_string(parts, ', ');
  if got is distinct from 'authenticated:SELECT' then
    raise exception '040: privileges on faculty_directory are [%], expected [authenticated:SELECT]', got;
  end if;

  -- pairings: exactly the three write policies, each counting two teachers through the view, none through profiles.
  select string_agg(policyname || '/' || cmd || '/' || array_to_string(roles, ','), ', ' order by policyname collate "C") into got
    from pg_policies where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'UPDATE', 'ALL');
  if got is distinct from
     'admin updates pairings/UPDATE/authenticated, admin writes pairings/INSERT/authenticated, '
     'teacher requests own pairing/INSERT/authenticated' then
    raise exception '040: pairings write policies are [%]', got;
  end if;
  select string_agg(policyname, ', ' order by policyname collate "C") into got
    from pg_policies
   where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'UPDATE', 'ALL')
     and not (    with_check ~ '\mcycles\M'
              and with_check ~ '\mfaculty_directory\M'
              and with_check ~ 'role = ''teacher''::text'
              and with_check ~ '= 2\)'
              and with_check !~ '\mprofiles\M');
  if got is not null then
    raise exception '040: pairings policies not counting two teachers through faculty_directory: %', got;
  end if;
  select qual into got
    from pg_policies where schemaname = 'public' and tablename = 'pairings' and policyname = 'admin updates pairings';
  if got !~ 'is_school_admin\(\)' or got !~ 'school_id = (public\.)?my_school_id\(\)' then
    raise exception '040: "admin updates pairings" using is [%]', got;
  end if;

  raise notice '040: faculty_directory has role; every pairing write needs two teachers of the caller''s school';
end $$;

commit;

-- PostgREST serves the API from a cached schema; the view's new column is invisible to the app until it reloads.
notify pgrst, 'reload schema';
