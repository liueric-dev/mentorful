-- 036_cycle_dates_check.sql
--
-- The database refuses a cycle whose end is not after its start (requirement C10; task 24). Before this,
-- `cycles` had no CHECK on its dates and the cycle screen (C1) was the only guard; the API was not.
--
--   cycles_dates_check  CHECK (starts_at is null or ends_at is null or ends_at > starts_at)
--
-- Both dates stay nullable: the seed's columns are, and reset_demo() (021, 035) restores the demo cycle from its
-- snapshot as it is (2025-09-01 to 2025-12-20, which passes).
--
-- This script:
--   1. preflight: refuses, naming them, if any cycle already ends on or before its start. Changes no rows; fix or
--      remove those cycles first (in the demo school, reset_demo() removes any a visitor added),
--   2. guards by DEFINITION, not name (the 007 lesson): if a CHECK with this definition already exists on cycles,
--      under any name, it does nothing; if a constraint named cycles_dates_check exists with another definition,
--      it stops; otherwise it adds the CHECK,
--   3. asserts exactly one validated CHECK with this definition at the end.
--
-- *** Adds one CHECK constraint. Changes no row, no policy, no function. *** Safe to re-run.
-- Test: scripts/036_verify.sql (rolled back; changes nothing).

begin;

-- 1. Preflight.
do $$
declare
  bad text;
begin
  select string_agg(format('%s (%s to %s)', id, starts_at, ends_at), ', ' order by id) into bad
    from public.cycles
   where ends_at <= starts_at;
  if bad is not null then
    raise exception '036: these cycles end on or before their start: %. Fix or remove them, then re-run.', bad;
  end if;
end $$;

-- The definition as Postgres prints it, read off a throwaway table with the same columns, so the comparison
-- below does not depend on how pg_get_constraintdef() formats it.
create temp table _036_probe (
  starts_at date,
  ends_at   date,
  constraint _036_probe_check check (starts_at is null or ends_at is null or ends_at > starts_at)
) on commit drop;

-- 2. Add it unless it is there.
do $$
declare
  want  text := (select pg_get_constraintdef(oid) from pg_constraint
                  where conrelid = '_036_probe'::regclass and conname = '_036_probe_check');
  same  text;
  named text;
begin
  select string_agg(conname, ', ') into same
    from pg_constraint
   where conrelid = 'public.cycles'::regclass and contype = 'c' and pg_get_constraintdef(oid) = want;
  select pg_get_constraintdef(oid) into named
    from pg_constraint
   where conrelid = 'public.cycles'::regclass and conname = 'cycles_dates_check';

  if same is not null then
    raise notice '036: cycles already has this CHECK (%); nothing to do', same;
  elsif named is not null then
    raise exception '036: cycles has a constraint named cycles_dates_check with another definition: %. '
                    'Expected %. Look at it before going on.', named, want;
  else
    alter table public.cycles
      add constraint cycles_dates_check check (starts_at is null or ends_at is null or ends_at > starts_at);
    raise notice '036: added cycles_dates_check %', want;
  end if;
end $$;

-- 3. Assert the end state.
do $$
declare
  want text := (select pg_get_constraintdef(oid) from pg_constraint
                 where conrelid = '_036_probe'::regclass and conname = '_036_probe_check');
  n    int;
begin
  select count(*) into n
    from pg_constraint
   where conrelid = 'public.cycles'::regclass and contype = 'c' and convalidated
     and pg_get_constraintdef(oid) = want;
  if n <> 1 then
    raise exception '036: expected exactly one validated CHECK % on cycles, found %', want, n;
  end if;
  raise notice '036: cycles refuses an end on or before its start (nulls allowed)';
end $$;

commit;
