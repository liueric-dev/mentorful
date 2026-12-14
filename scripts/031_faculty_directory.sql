-- 031: colleagues read a restricted profile view, not the profiles table (requirement T5).
--
-- Before this script, "same school reads profiles" (009, recreated by 011) let any signed-in teacher read every
-- column of every colleague's row: email, years teaching, inspiration, role, onboarding state. A row policy cannot
-- hide columns. This script replaces that policy with a view of the columns colleagues need, the fix 011 sketched.
--
--   public.faculty_directory: id, school_id, first_name, last_name, department, strength_tags, teaching_style,
--                             archetype_id, is_demo. Only the caller's school.
--
-- After it:
--   * profiles has one read policy, "read own profile": your own row stays fully readable through the table.
--   * Colleagues are read through faculty_directory (the dashboard's co-mentor cards, /admin, /admin/map).
--   * anon gets nothing on the view (018's rule).
--
-- WHY THE VIEW RUNS WITH ITS OWNER'S RIGHTS (security_invoker = false), deliberately:
--   With security_invoker the caller's RLS on profiles would apply, and a teacher would see only their own row:
--   the view would be useless. So the view reads profiles as its owner, which bypasses RLS, and it MUST filter to
--   the caller's school itself: `where school_id = public.my_school_id()`. Without that line every school's faculty
--   would be visible to every signed-in user. Supabase's linter flags views like this ("security_definer_view");
--   here that is the design, not an oversight. A caller with no school gets my_school_id() = null, so no rows.
--
--   security_barrier = true keeps a caller's own filter from being evaluated before the school filter, which is
--   how a definer view used as a row filter can otherwise leak rows through a function's side effects or errors.
--
-- WHY ALL PRIVILEGES ARE REVOKED FIRST:
--   Supabase's default privileges (narrowed but not removed by 018) give authenticated INSERT, UPDATE and DELETE
--   on a new view. A simple view over one table is automatically updatable, and this one runs as its owner, so
--   `update faculty_directory set first_name = ...` would edit any colleague's row past RLS and 015's column lock.
--   The view is SELECT-only for authenticated, and nothing for anyone else.
--
-- ALSO: 019's three pairing policies counted the pairing's two people through profiles, as the caller. With the
-- same-school read gone, that count sees only the caller's own row, so every pairing request and every admin
-- pairing write would be refused. They are recreated here exactly as 019 wrote them, with the count read from
-- faculty_directory (which is already limited to the caller's school). *** Do not re-run 019 after 031 ***: it
-- would put the profiles count back and break pairing writes again.
--
-- Enumerate, replace, assert. Safe to re-run. Changes no rows.
-- Test: scripts/031_verify.sql (rolled back; changes nothing).

begin;

-- 1. profiles: drop every read policy, loudly, and recreate exactly the self-read.
do $$
declare p record;
begin
  for p in
    select policyname, roles::text as roles, qual
      from pg_policies
     where schemaname = 'public' and tablename = 'profiles' and cmd in ('SELECT', 'ALL')
     order by policyname
  loop
    raise notice '031: dropping profiles policy "%" (roles=%, using: %)', p.policyname, p.roles, coalesce(p.qual, '<none>');
    execute format('drop policy %I on public.profiles', p.policyname);
  end loop;
end $$;

create policy "read own profile"
  on public.profiles
  for select
  to authenticated
  using (auth_user_id = auth.uid());

-- 2. The view. Owner's rights on purpose (see the header); it filters to the caller's school itself.
create or replace view public.faculty_directory
  with (security_invoker = false, security_barrier = true)
as
  select id, school_id, first_name, last_name, department, strength_tags, teaching_style, archetype_id, is_demo
    from public.profiles
   where school_id = public.my_school_id();

comment on view public.faculty_directory is
  'Colleagues: the columns other teachers may see, for the caller''s school only (031, T5). Runs with its owner''s '
  'rights by design and filters on my_school_id() itself; SELECT only, authenticated only.';

revoke all on public.faculty_directory from public, anon, authenticated;
grant select on public.faculty_directory to authenticated;

-- 3. pairings: 019's insert and update policies, with the people count read from the view.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'UPDATE', 'ALL')
  loop
    raise notice '031: dropping policy "%" on pairings', p.policyname;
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
    and (select count(*) from public.faculty_directory p where p.id in (host_id, visitor_id)) = 2
  );

create policy "admin writes pairings" on public.pairings
  for insert to authenticated
  with check (
        public.is_school_admin()
    and school_id = public.my_school_id()
    and exists (select 1 from public.cycles c where c.id = cycle_id and c.school_id = public.my_school_id())
    and (select count(*) from public.faculty_directory p where p.id in (host_id, visitor_id)) = 2
  );

create policy "admin updates pairings" on public.pairings
  for update to authenticated
  using (public.is_school_admin() and school_id = public.my_school_id())
  with check (
        public.is_school_admin()
    and school_id = public.my_school_id()
    and exists (select 1 from public.cycles c where c.id = cycle_id and c.school_id = public.my_school_id())
    and (select count(*) from public.faculty_directory p where p.id in (host_id, visitor_id)) = 2
  );

-- 4. Assert the end state.
do $$
declare
  got  text;
  v    oid := 'public.faculty_directory'::regclass;
  priv text;
  parts text[] := '{}';
begin
  -- profiles: exactly one read path, your own row.
  select string_agg(policyname || '/' || array_to_string(roles, ',') || '/' || qual, '; ') into got
    from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd in ('SELECT', 'ALL');
  if got is distinct from 'read own profile/authenticated/(auth_user_id = auth.uid())' then
    raise exception '031: profiles read policies are [%], expected only "read own profile"', got;
  end if;

  -- The view: owner's rights, a security barrier, and the school filter.
  if not exists (select 1 from pg_class where oid = v and relkind = 'v') then
    raise exception '031: public.faculty_directory is not a view';
  end if;
  if not (select coalesce('security_barrier=true' = any(reloptions), false) from pg_class where oid = v) then
    raise exception '031: faculty_directory is not a security barrier view';
  end if;
  if (select coalesce('security_invoker=true' = any(reloptions), false) from pg_class where oid = v) then
    raise exception '031: faculty_directory runs with the caller''s rights; it would show only their own row';
  end if;
  if pg_get_viewdef(v) !~ 'school_id = (public\.)?my_school_id\(\)' then
    raise exception '031: faculty_directory does not filter on my_school_id(): %', pg_get_viewdef(v);
  end if;

  select string_agg(attname, ',' order by attnum) into got
    from pg_attribute where attrelid = v and attnum > 0 and not attisdropped;
  if got is distinct from 'id,school_id,first_name,last_name,department,strength_tags,teaching_style,archetype_id,is_demo' then
    raise exception '031: faculty_directory columns are [%]', got;
  end if;

  -- It reads profiles past RLS only if its owner owns profiles (or bypasses RLS), and profiles does not force RLS.
  if (select relforcerowsecurity from pg_class where oid = 'public.profiles'::regclass) then
    raise exception '031: profiles has FORCE ROW LEVEL SECURITY; the view would show only the caller''s own row';
  end if;
  if not exists (
    select 1 from pg_class c join pg_roles r on r.oid = c.relowner
     where c.oid = v
       and (c.relowner = (select relowner from pg_class where oid = 'public.profiles'::regclass)
            or r.rolsuper or r.rolbypassrls)
  ) then
    raise exception '031: faculty_directory''s owner neither owns profiles nor bypasses RLS';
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
    raise exception '031: privileges on faculty_directory are [%], expected [authenticated:SELECT]', got;
  end if;

  -- pairings: the same three write policies as 019, each counting people through the view, none through profiles.
  select string_agg(policyname || '/' || cmd, ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'UPDATE', 'ALL');
  if got is distinct from 'admin updates pairings/UPDATE, admin writes pairings/INSERT, teacher requests own pairing/INSERT' then
    raise exception '031: pairings write policies are [%]', got;
  end if;
  select string_agg(policyname, ', ') into got
    from pg_policies
   where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'UPDATE', 'ALL')
     and not (with_check ~ '\mcycles\M' and with_check ~ '\mfaculty_directory\M' and with_check !~ '\mprofiles\M');
  if got is not null then
    raise exception '031: pairings policies not counting people through faculty_directory: %', got;
  end if;

  raise notice '031: colleagues read faculty_directory (own school, 9 columns, read-only); profiles reads only your own row';
end $$;

commit;

-- PostgREST serves the API from a cached schema; a new view is invisible to the app until it reloads.
notify pgrst, 'reload schema';
