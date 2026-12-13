-- 016: remove the loose write policies left over from the original schema (requirements V7, C8, A8).
--
-- Postgres ORs permissive policies: a row is allowed if ANY policy for that command allows it. 009 added
-- strict write policies next to the original ones without dropping them, so the loose ones still decide.
-- 011 fixed the same mistake for reads; this is the write side.
--
--   conversation_logs  "teachers can insert logs"       WITH CHECK (school_id = my_school_id())
--     Any signed-in user could insert a log for any pair in their school, already 'submitted', written
--     in anyone's name. It inflated conversation_log_count (014) and put words in colleagues' mouths.
--     The strict "pair writes own logs" (you are host or visitor, logged_by is you, status 'draft')
--     already covers the app's only insert (createLog in src/app/dashboard/actions.ts). Dropped.
--
--   pairings           "teachers can request pairings"  WITH CHECK (school_id = my_school_id())
--     Any signed-in user could insert a pairing between any two people in their school, already
--     'approved'. Replaced with "teacher requests own pairing": you are host or visitor, you are
--     requested_by, it is 'pending' with no approval set, and both people are in your school.
--     That keeps the request path C3 describes and leaves approval to the admin.
--
--   pairings "admins can manage pairings" (UPDATE), surveys "admins can manage surveys" (ALL)
--     Both use is_admin(), which matches profiles.id = auth.uid(). Since 007 decoupled identity, no
--     profile matches, so both are dead today; they would wake up for any profile whose id happens to
--     equal its login id. "admin updates pairings" already covers pairings with is_school_admin().
--     Both dropped, and is_admin() with them. Nothing else uses it.
--
-- Enumerate, replace, assert: the end state is checked before commit, so a policy re-added under a
-- new name makes this script fail. Safe to re-run. The app needs no change.
-- Test: scripts/016_verify.sql (rolled back; changes nothing).

begin;

drop policy if exists "teachers can insert logs"       on public.conversation_logs;
drop policy if exists "teachers can request pairings"  on public.pairings;
drop policy if exists "teacher requests own pairing"   on public.pairings;
drop policy if exists "admins can manage pairings"     on public.pairings;
drop policy if exists "admins can manage surveys"      on public.surveys;

create policy "teacher requests own pairing" on public.pairings
  for insert to authenticated
  with check (
        school_id    = public.my_school_id()
    and requested_by = public.my_profile_id()
    and (host_id = public.my_profile_id() or visitor_id = public.my_profile_id())
    and status = 'pending'
    and approved_by is null
    and approved_at is null
    and (select count(*) from public.profiles p
          where p.id in (host_id, visitor_id) and p.school_id = public.my_school_id()) = 2
  );

drop function if exists public.is_admin();

-- Assert the end state.
do $$
declare
  got text;
begin
  select string_agg(policyname, ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'conversation_logs' and cmd in ('INSERT', 'ALL');
  if got is distinct from 'pair writes own logs' then
    raise exception '016: conversation_logs insert policies are [%], expected [pair writes own logs]', got;
  end if;

  select string_agg(policyname, ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'ALL');
  if got is distinct from 'admin writes pairings, teacher requests own pairing' then
    raise exception '016: pairings insert policies are [%]', got;
  end if;

  select string_agg(policyname, ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'pairings' and cmd in ('UPDATE', 'ALL');
  if got is distinct from 'admin updates pairings' then
    raise exception '016: pairings update policies are [%], expected [admin updates pairings]', got;
  end if;

  select string_agg(tablename || '.' || policyname, ', ') into got
    from pg_policies where schemaname = 'public' and (qual ~ '\mis_admin\(' or with_check ~ '\mis_admin\(');
  if got is not null then
    raise exception '016: policies still use is_admin(): %', got;
  end if;

  if to_regprocedure('public.is_admin()') is not null then
    raise exception '016: public.is_admin() still exists';
  end if;

  raise notice '016: loose write policies removed; conversation_logs and pairings writes are pair- or admin-scoped';
end $$;

commit;
