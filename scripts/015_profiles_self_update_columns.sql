-- 015: a signed-in user may update only harmless columns of their own profile (requirement A7).
--
-- The hole: the policy "users can update own profile" checks only that the row is yours
-- (auth_user_id = auth.uid()), and anon and authenticated both held table-wide UPDATE on profiles.
-- So any signed-in teacher could set role = 'admin' and pass every admin check, move themselves to
-- another school with school_id, or rewrite id, email, auth_user_id and is_demo.
--
-- The fix is a column grant, not a policy change. Postgres checks both: the policy still picks the
-- rows (your own), and the grant now picks the columns. Revoking the table-wide privilege also revokes
-- every column privilege, so the grant below is the complete list.
--
-- Locked (no self-service update): id, school_id, role, email, auth_user_id, is_demo, neon_id,
-- created_at, archetype_id. A column added to profiles later is locked too, until it is granted here.
-- Changing role or school belongs to a later admin path (requirement A4), not to the user's own row.
--
-- The app does not update profiles today; nothing in src/ breaks. Safe to re-run.
-- Test: scripts/015_verify.sql (rolled back; changes nothing).

begin;

revoke update on table public.profiles from anon, authenticated;

grant update (
  first_name,
  last_name,
  department,
  years_teaching,
  teaching_style,
  inspiration,
  strength_tags,
  personality_tags,
  onboarding_complete,
  updated_at
) on table public.profiles to authenticated;

-- Assert the end state, or roll back (the lesson of 011: check what is there, not what you ran).
do $$
declare
  c text;
  allowed text[] := array['first_name','last_name','department','years_teaching','teaching_style',
                          'inspiration','strength_tags','personality_tags','onboarding_complete','updated_at'];
begin
  if has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
     or has_table_privilege('anon', 'public.profiles', 'UPDATE') then
    raise exception '015: a table-wide UPDATE on profiles survived';
  end if;

  if has_any_column_privilege('anon', 'public.profiles', 'UPDATE') then
    raise exception '015: anon can still update a column of profiles';
  end if;

  for c in
    select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'profiles'
  loop
    if has_column_privilege('authenticated', 'public.profiles', c, 'UPDATE') <> (c = any(allowed)) then
      raise exception '015: authenticated UPDATE on profiles.% is %, expected %',
        c, not (c = any(allowed)), c = any(allowed);
    end if;
  end loop;

  raise notice '015: authenticated may update % columns of profiles; role, school_id and the rest are locked',
    array_length(allowed, 1);
end $$;

commit;
