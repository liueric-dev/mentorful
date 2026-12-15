-- 052: each ended cycle keeps the number of teachers it had (requirement D13; C5 and P14 changed; task 49).
--
-- Task 50 shows the end-of-cycle figures as shares: "teachers who took part" over the cycle's own teacher count.
-- completion_totals().teachers was the school's teacher count today, so every past cycle's share would drift down
-- as the roster grows. The Culture Scan froze its headcount at close (049, S14); a cycle has no close action (it
-- ends when its end date passes, C13), so a daily job freezes the count the day after.
--
--   * public.cycle_teacher_counts (cycle_id primary key, on delete cascade; teachers >= 0; frozen_at): one row per
--     ended cycle. RLS on and FORCE, no policies; anon and authenticated hold nothing; service_role SELECT, INSERT
--     and DELETE (the job and reset_demo()). A table, not a column on cycles: reset_demo() restores cycles by an
--     explicit column list and the snapshot checks compare whole rows, so a new column there would be wiped every
--     night and break the next script's preflight.
--   * public.freeze_cycle_teacher_counts() -> integer (SECURITY DEFINER, volatile, search_path '', service_role
--     only): for every cycle of a school with no row that has ended by C13 (ends_at before current_date, or, with
--     no end date, status complete), inserts the school's count of role = 'teacher' profiles; returns how many it
--     froze; never updates a row. Called daily by /api/cron/freeze-cycle-counts (vercel.json, 09:00 UTC).
--   * public.completion_totals(p_cycle): 048's body, plus a "headcount" CTE: the school-wide "teachers" is the
--     cycle's frozen count when it has one, else today's count, and every school-wide hiding rule that uses it
--     (hosted, visited, debrief, complete and taking_part's "most") uses that same value. A new key
--     "teachers_frozen" says which was used. Department figures are unchanged (today's department counts). Same
--     gate, SECURITY DEFINER, stable, search_path and grants (service_role's EXECUTE kept, as 037 and 048 left it).
--     For every demo cycle, as the demo lead, its answers equal 048's once teachers_frozen is removed (asserted):
--     the frozen count equals today's in the demo.
--   * Backfill: every ended cycle with no row gets today's teacher count of its school (the job's own statement,
--     run once here). The demo school: 57 for Fall 2024, Spring 2025 and Fall 2025 (asserted). The demo's story
--     is that the six teachers 046 added were on staff all along and never took part.
--
-- The demo (rule 9): demo_baseline.cycle_teacher_counts (same columns, service_role SELECT only), filled from the
-- demo school's rows. reset_demo() is redefined as 051's exactly (asserted by the hash of its source with this
-- script's fragment taken out) plus one step: after the cycles are restored, the snapshot's counts are inserted
-- (deleting the cycles has already removed the school's counts, by the cascade). A visitor can't write the table;
-- a cycle a visitor adds that has already ended may get a row from the job, and the reset deletes that cycle and
-- its row with it. After this script, reset_demo()'s whole source hashes to md5 2325a0cafa1d3fdfa5ea2b342cfe91fa.
--
-- Preflight: completion_totals()'s source is 048's (md5 9c1b8d643cb018eed907b19f7677ee1b) or this script's own;
-- reset_demo()'s source, with this script's fragment taken out, hashes to 051's
-- (2cd0cf8689e3bce561a920b5ad3a9fb5); both read from a throwaway database built from the scripts (compare live's
-- before applying). The demo school at its seed state after 051 (3 / 78 / 77, all submitted, all pairings
-- approved, 59 profiles, 57 teachers, the two seed admins, public equal to the snapshot, 77 times, the 3 PD
-- requests equal to the snapshot); and either no count of the demo school in public or the snapshot, or exactly
-- its three cycles' in both, equal (then nothing of the demo's is written). Apply on live right after a
-- reset_demo(); then call freeze_cycle_teacher_counts() once with the service key (it returns 0: the backfill did
-- the work). After this script, do not re-run 048 or 051 (their own checks fail and change nothing). Asserts its
-- end state; safe to re-run; ends with a schema cache reload. Test: scripts/052_verify.sql (rolled back).

begin;

-- The fragment this script adds to 051's reset_demo(), and 051's source with it taken out. Temporary.
create function pg_temp._052_fragments() returns text[] language sql immutable as $add$
  select array[
$a$  -- Cycle teacher counts (052): the snapshot's, put back once their cycles are. Deleting the cycles above has
  -- already removed the school's counts (on delete cascade), a visitor's ended cycle's included.
  insert into public.cycle_teacher_counts (cycle_id, teachers, frozen_at)
  select cycle_id, teachers, frozen_at
    from demo_baseline.cycle_teacher_counts;

$a$];
$add$;
create function pg_temp._052_strip(src text) returns text language plpgsql immutable as $f$
declare f text;
begin
  foreach f in array pg_temp._052_fragments() loop
    src := replace(src, f, '');
  end loop;
  return src;
end $f$;
-- md5 of 051's reset_demo() source and of 048's completion_totals() source, read from a throwaway database built
-- from the scripts (scripts/local-db.sh). Live's must match before this script is applied.
create function pg_temp._052_reset_051_md5() returns text language sql immutable as $f$
  select '2cd0cf8689e3bce561a920b5ad3a9fb5'::text;
$f$;
create function pg_temp._052_totals_048_md5() returns text language sql immutable as $f$
  select '9c1b8d643cb018eed907b19f7677ee1b'::text;
$f$;

-- 0. Preflight, and echo what is being replaced.
do $$
declare
  demo    constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead    constant uuid := 'd3300000-0000-4000-8000-000000000001';
  morgan  constant uuid := 'debf36dc-b98d-4d38-876b-6238af9eaf24';
  totals  text;
  got text;  want text;  diff int;  n_public int;  n_snapshot int;
begin
  if to_regclass('demo_baseline.roster') is null or to_regclass('demo_baseline.activity_times') is null
     or to_regclass('demo_baseline.pd_credit_requests') is null or to_regprocedure('public.reset_demo()') is null then
    raise exception '052: demo_baseline or reset_demo() is missing. Apply 051 first.';
  end if;
  if md5(pg_temp._052_strip((select prosrc from pg_proc where oid = 'public.reset_demo()'::regprocedure)))
     is distinct from pg_temp._052_reset_051_md5() then
    raise exception '052: reset_demo() is not 051''s (nor 051''s plus this script''s fragment). Compare it with 051.';
  end if;
  if to_regprocedure('public.completion_totals(uuid)') is null or to_regprocedure('public.is_school_admin()') is null
     or to_regprocedure('public.my_school_id()') is null then
    raise exception '052: completion_totals(), is_school_admin() or my_school_id() is missing. Apply 048 first.';
  end if;
  select prosrc into totals from pg_proc where oid = 'public.completion_totals(uuid)'::regprocedure;
  raise notice '052: before: completion_totals(uuid) body md5 % (% characters)', md5(totals), length(totals);
  raise notice '052: before: reset_demo() body md5 %',
               md5((select prosrc from pg_proc where oid = 'public.reset_demo()'::regprocedure));
  if md5(totals) is distinct from pg_temp._052_totals_048_md5() and totals !~ 'teachers_frozen' then
    raise exception '052: completion_totals() is neither 048''s nor this script''s. Compare it with 048.';
  end if;

  select format('%s / %s / %s / %s / %s / %s / %s',
           (select count(*) from public.cycles where school_id = demo),
           (select count(*) from public.pairings where school_id = demo),
           (select count(*) from public.conversation_logs where school_id = demo),
           (select count(*) from public.conversation_logs where school_id = demo and status <> 'submitted'),
           (select count(*) from public.pairings where school_id = demo and status <> 'approved'),
           (select count(*) from public.profiles where school_id = demo),
           (select count(*) from public.profiles where school_id = demo and role = 'teacher'))
    into got;
  if got is distinct from '3 / 78 / 77 / 0 / 0 / 59 / 57' then
    raise exception '052: the demo school reads cycles / pairings / records / drafts / pairings not approved / '
                    'profiles / teachers = %, expected 3 / 78 / 77 / 0 / 0 / 59 / 57. Call reset_demo() first.', got;
  end if;

  select string_agg(id::text, ',' order by id::text collate "C") into got
    from public.profiles where school_id = demo and role = 'admin';
  select string_agg(id::text, ',' order by id::text collate "C") into want
    from public.profiles where id in (lead, morgan);
  if got is distinct from want or want is null then
    raise exception '052: the demo school''s admins are [%], expected Morgan Reyes and Imani Ellis. '
                    'Call reset_demo() first.', got;
  end if;

  select count(*) into diff from (
    (select to_jsonb(c) from public.cycles c where school_id = demo except select to_jsonb(b) from demo_baseline.cycles b)
    union all
    (select to_jsonb(b) from demo_baseline.cycles b except select to_jsonb(c) from public.cycles c where school_id = demo)
    union all
    (select to_jsonb(p) from public.pairings p where school_id = demo except select to_jsonb(b) from demo_baseline.pairings b)
    union all
    (select to_jsonb(b) from demo_baseline.pairings b except select to_jsonb(p) from public.pairings p where school_id = demo)
    union all
    (select to_jsonb(l) from public.conversation_logs l where school_id = demo
     except select to_jsonb(b) from demo_baseline.conversation_logs b)
    union all
    (select to_jsonb(b) from demo_baseline.conversation_logs b
     except select to_jsonb(l) from public.conversation_logs l where school_id = demo)
    union all
    (select to_jsonb(r) from (select id, role, first_name, last_name, department, email
                                from public.profiles where school_id = demo) r
     except select to_jsonb(b) from demo_baseline.roster b)
    union all
    (select to_jsonb(b) from demo_baseline.roster b
     except select to_jsonb(r) from (select id, role, first_name, last_name, department, email
                                       from public.profiles where school_id = demo) r)
    union all
    (select to_jsonb(t) from public.activity_times t join public.conversation_logs l on l.id = t.log_id
      where l.school_id = demo
     except select to_jsonb(b) from demo_baseline.activity_times b)
    union all
    (select to_jsonb(b) from demo_baseline.activity_times b
     except select to_jsonb(t) from public.activity_times t)
    union all
    (select to_jsonb(q) from public.pd_credit_requests q where school_id = demo
     except select to_jsonb(b) from demo_baseline.pd_credit_requests b)
    union all
    (select to_jsonb(b) from demo_baseline.pd_credit_requests b
     except select to_jsonb(q) from public.pd_credit_requests q)) x;
  if diff > 0 or (select count(*) from demo_baseline.activity_times) <> 77
     or (select count(*) from demo_baseline.pd_credit_requests) <> 3 then
    raise exception '052: cycles, pairings, records, the roster, the times or the PD requests differ from the '
                    'snapshot (% rows). Call reset_demo() first.', diff;
  end if;

  -- The counts: none of the demo's yet, or exactly its three cycles' in public and the snapshot, equal.
  if to_regclass('public.cycle_teacher_counts') is not null then
    select count(*) into n_public
      from public.cycle_teacher_counts f join public.cycles c on c.id = f.cycle_id where c.school_id = demo;
    n_snapshot := case when to_regclass('demo_baseline.cycle_teacher_counts') is null then 0
                       else (select count(*) from demo_baseline.cycle_teacher_counts) end;
    if n_public + n_snapshot > 0 then
      if to_regclass('demo_baseline.cycle_teacher_counts') is null then
        raise exception '052: the demo school has % counts and there is no snapshot. Call reset_demo() first.',
                        n_public;
      end if;
      select count(*) into diff from (
        (select to_jsonb(f) from public.cycle_teacher_counts f join public.cycles c on c.id = f.cycle_id
          where c.school_id = demo
         except select to_jsonb(b) from demo_baseline.cycle_teacher_counts b)
        union all
        (select to_jsonb(b) from demo_baseline.cycle_teacher_counts b
         except select to_jsonb(f) from public.cycle_teacher_counts f)) x;
      if diff > 0 or n_public <> 3 or n_snapshot <> 3 then
        raise exception '052: the demo school has % and the snapshot % cycle counts, not its 3 cycles'' in both '
                        '(% rows differ). Call reset_demo() first.', n_public, n_snapshot, diff;
      end if;
    end if;
  end if;
end $$;

-- What completion_totals() answers now, for every demo cycle, as the demo lead (when the demo is here).
create temporary table _052_before (cycle_id uuid, result jsonb, primary key (cycle_id)) on commit drop;

create function pg_temp._052_answers() returns table (cycle_id uuid, result jsonb)
  language plpgsql as $f$
declare
  lead_sub uuid := (select auth_user_id from public.profiles where id = 'd3300000-0000-4000-8000-000000000001');
  c uuid;
  a jsonb;
begin
  if lead_sub is null then
    return;
  end if;
  for c in select id from public.cycles where school_id = 'a0000000-0000-0000-0000-000000000001'
            order by id::text collate "C" loop
    perform set_config('request.jwt.claims', json_build_object('sub', lead_sub, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    a := public.completion_totals(c);
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    cycle_id := c; result := a; return next;
  end loop;
end $f$;

insert into _052_before select * from pg_temp._052_answers();

-- 1. The counts.
create table if not exists public.cycle_teacher_counts (
  cycle_id  uuid primary key references public.cycles (id) on delete cascade,
  teachers  integer not null,
  frozen_at timestamptz not null default now(),
  constraint cycle_teacher_counts_teachers_check check (teachers >= 0)
);

comment on table public.cycle_teacher_counts is
  'The number of teachers (role = teacher) a cycle''s school had when the cycle ended, frozen the day after by '
  'freeze_cycle_teacher_counts() (D13; 052). completion_totals() uses it as the cycle''s school-wide teachers. '
  'No API role but service_role reads or writes it.';

alter table public.cycle_teacher_counts enable row level security;
alter table public.cycle_teacher_counts force  row level security;

-- Every policy on the table, whatever it is called; it keeps none.
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'cycle_teacher_counts' loop
    raise notice '052: dropping policy "%"', p.policyname;
    execute format('drop policy %I on public.cycle_teacher_counts', p.policyname);
  end loop;
end $$;

revoke all on public.cycle_teacher_counts from public, anon, authenticated, service_role;
grant select, insert, delete on public.cycle_teacher_counts to service_role;

-- 2. The daily job.
create or replace function public.freeze_cycle_teacher_counts()
  returns integer
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  n int;
begin
  insert into public.cycle_teacher_counts (cycle_id, teachers)
  select c.id,
         (select count(*)::int from public.profiles p where p.school_id = c.school_id and p.role = 'teacher')
    from public.cycles c
   where c.school_id is not null
     and (c.ends_at < current_date or (c.ends_at is null and c.status = 'complete'))
     and not exists (select 1 from public.cycle_teacher_counts f where f.cycle_id = c.id)
  on conflict (cycle_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.freeze_cycle_teacher_counts() from public, anon, authenticated, service_role;
grant execute on function public.freeze_cycle_teacher_counts() to service_role;

comment on function public.freeze_cycle_teacher_counts() is
  'Freezes the teacher count (role = teacher, the count completion_totals() uses) of every cycle that has ended by '
  'C13 (ends_at before current_date, or with no end date status complete) and has no row in cycle_teacher_counts; '
  'returns how many it froze and never updates a row (D13; 052). service_role only; called daily by '
  '/api/cron/freeze-cycle-counts. A cycle added with dates already past is frozen at the next run with that day''s '
  'count, the best the data allows.';

-- 3. Completion totals: 048's, with the school-wide teachers from the frozen count when there is one.
create or replace function public.completion_totals(p_cycle uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  school uuid := public.my_school_id();
  result jsonb;
begin
  if not public.is_school_admin() then
    raise exception 'completion_totals: admin only' using errcode = '42501';
  end if;
  if school is null or not exists (
       select 1 from public.cycles c where c.id = p_cycle and c.school_id = school) then
    raise exception 'completion_totals: not a cycle of your school' using errcode = '42501';
  end if;

  with teachers as (
    select p.id, coalesce(p.department, 'Unassigned') as department
      from public.profiles p
     where p.school_id = school and p.role = 'teacher'
  ),
  headcount as (      -- 052: the cycle's frozen teacher count when it has one, else today's
    select coalesce(f.teachers, (select count(*)::int from teachers)) as teachers,
           f.teachers is not null as frozen
      from (select 1) one
      left join public.cycle_teacher_counts f on f.cycle_id = p_cycle
  ),
  visits as (         -- approved pairings of the cycle with a submitted record
    select pr.id, pr.host_id, pr.visitor_id
      from public.pairings pr
     where pr.cycle_id = p_cycle and pr.school_id = school and pr.status = 'approved'
       and exists (select 1 from public.conversation_logs l
                    where l.pairing_id = pr.id and l.status = 'submitted')
  ),
  flags as (
    select t.id, t.department,
           exists (select 1 from visits v where v.host_id = t.id)    as hosted,
           exists (select 1 from visits v where v.visitor_id = t.id) as visited,
           exists (select 1 from public.conversation_logs l
                    where l.cycle_id = p_cycle and l.school_id = school
                      and l.status = 'submitted' and l.logged_by = t.id) as debrief
      from teachers t
  ),
  counts as (         -- one row per department, plus the school (grouping set ()), whose teachers are headcount's
    select department,
           grouping(department) = 1                                     as school_wide,
           case when grouping(department) = 1 then (select h.teachers from headcount h)
                else count(*)::int end                                  as teachers,
           (count(*) filter (where hosted))::int                        as hosted,
           (count(*) filter (where visited))::int                       as visited,
           (count(*) filter (where debrief))::int                       as debrief,
           (count(*) filter (where hosted and visited and debrief))::int as complete
      from flags
     group by grouping sets ((department), ())
  ),
  cells as (          -- one row per (department or school, measure)
    select c.department, c.school_wide, c.teachers, m.measure, m.ord, m.value
      from counts c
     cross join lateral (values ('hosted', 1, c.hosted), ('visited', 2, c.visited),
                                ('debrief', 3, c.debrief), ('complete', 4, c.complete)) m(measure, ord, value)
  ),
  banded as (         -- P1: under 5 (zero included); P14: fewer than 5 left out
    select *,
           case when value < 5 then 'few'
                when teachers - value < 5 then 'most' end as band
      from cells
  ),
  secondary as (      -- P14: never exactly one hidden department cell per measure while the school's is shown
    select distinct on (b.measure) b.measure, b.department
      from banded b
     where not b.school_wide and b.band is null
       and exists (select 1 from banded s where s.school_wide and s.measure = b.measure and s.band is null)
       and (select count(*) from banded h
             where not h.school_wide and h.measure = b.measure and h.band is not null) = 1
     order by b.measure, b.value, b.department collate "C"
  ),
  final as (
    select b.department, b.school_wide, b.teachers, b.measure, b.ord,
           coalesce(b.band, case when s.measure is not null then 'secondary' end) as reason,
           b.value
      from banded b
      left join secondary s on not b.school_wide and s.measure = b.measure and s.department = b.department
  ),
  shown as (          -- back to one row per department (or school), as jsonb
    select department, school_wide, teachers,
           jsonb_object_agg(measure, case when reason is null then value end order by ord) as measures,
           coalesce(jsonb_object_agg(measure, reason order by ord) filter (where reason is not null),
                    '{}'::jsonb) as hidden
      from final
     group by department, school_wide, teachers
  ),
  taking as (         -- 048: teachers who hosted or visited, school-wide, with 037's two bands (052: of headcount)
    select (select h.teachers from headcount h) as teachers,
           (count(*) filter (where hosted or visited))::int as value
      from flags
  ),
  taking_band as (
    select value,
           case when value < 5 then 'few'
                when teachers - value < 5 then 'most' end as band
      from taking
  )
  select jsonb_build_object(
           'teachers', coalesce((select teachers from shown where school_wide), (select teachers from headcount)),
           'teachers_frozen', (select frozen from headcount),
           'hosted',   (select measures -> 'hosted'   from shown where school_wide),
           'visited',  (select measures -> 'visited'  from shown where school_wide),
           'debrief',  (select measures -> 'debrief'  from shown where school_wide),
           'complete', (select measures -> 'complete' from shown where school_wide),
           'taking_part', (select case when band is null then to_jsonb(value) else 'null'::jsonb end
                             from taking_band),
           'hidden',   coalesce((select hidden from shown where school_wide), '{}'::jsonb)
                       || coalesce((select jsonb_build_object('taking_part', band) from taking_band
                                     where band is not null), '{}'::jsonb),
           'visits',   (select count(*)::int from visits),
           'departments', coalesce(
             (select jsonb_agg(jsonb_build_object(
                        'department', department, 'teachers', teachers,
                        'hosted', measures -> 'hosted', 'visited', measures -> 'visited',
                        'debrief', measures -> 'debrief', 'complete', measures -> 'complete',
                        'hidden', hidden)
                      order by department = 'Unassigned', department collate "C")
                from shown where not school_wide),
             '[]'::jsonb))
    into result;

  return result;
end $$;

revoke execute on function public.completion_totals(uuid) from public, anon;
grant   execute on function public.completion_totals(uuid) to authenticated;

comment on function public.completion_totals(uuid) is
  'Admin-only completion totals for one cycle of the caller''s school (C5, D1): teachers who hosted, visited, '
  'wrote a debrief and did all three, school-wide and by department, from submitted records; visits = approved '
  'pairings with a submitted record; taking_part (048) = teachers who hosted or visited, school-wide. The '
  'school-wide teachers is the cycle''s frozen count (cycle_teacher_counts, 052) when it has one, else today''s; '
  'teachers_frozen says which. A count under 5 or with fewer than 5 left out is null, and a second department '
  'cell is hidden where only one would be (P1, P14); "hidden" says why. Teachers and visits are always shown. '
  'Totals only.';

-- 4. Backfill: every ended cycle with no row, at today's teacher count of its school (the job's own statement).
do $$
declare n int;
begin
  n := public.freeze_cycle_teacher_counts();
  raise notice '052: backfill froze % cycle(s)', n;
end $$;

-- 5. The demo's counts in the snapshot (rule 9), or nothing if they are already there.
create table if not exists demo_baseline.cycle_teacher_counts (like public.cycle_teacher_counts including defaults);
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'demo_baseline.cycle_teacher_counts'::regclass and contype = 'p') then
    alter table demo_baseline.cycle_teacher_counts add primary key (cycle_id);
  end if;
end $$;
revoke all on demo_baseline.cycle_teacher_counts from public, anon, authenticated, service_role;
grant select on demo_baseline.cycle_teacher_counts to service_role;

do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
begin
  if (select count(*) from demo_baseline.cycle_teacher_counts) = 0 then
    insert into demo_baseline.cycle_teacher_counts (cycle_id, teachers, frozen_at)
    select f.cycle_id, f.teachers, f.frozen_at
      from public.cycle_teacher_counts f join public.cycles c on c.id = f.cycle_id
     where c.school_id = demo;
    raise notice '052: wrote the demo''s cycle counts to demo_baseline';
  else
    raise notice '052: the demo''s cycle counts are already in demo_baseline; nothing written';
  end if;
end $$;

-- 6. The nightly reset: 051's reset_demo() exactly, plus the cycle counts put back after the cycles (rule 9).
create or replace function public.reset_demo()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  before jsonb;
  n_invites int;
  n_real int;
  n_profiles int;
  n_deleted int;
  n_invitations int;
  n_codes int;
  n_surveys int;
  n_pd int;
begin
  select jsonb_build_object(
           'cycles',   (select count(*) from public.cycles            where school_id = demo),
           'pairings', (select count(*) from public.pairings          where school_id = demo),
           'logs',     (select count(*) from public.conversation_logs where school_id = demo))
    into before;

  -- PD credit requests (051): counted (those not in the snapshot, or changed from it) and deleted before the
  -- cycles, which they reference ON DELETE RESTRICT. The snapshot's are put back after the records below.
  select count(*) into n_pd
    from public.pd_credit_requests q
   where q.school_id = demo
     and not exists (select 1 from demo_baseline.pd_credit_requests b where to_jsonb(b) = to_jsonb(q));
  delete from public.pd_credit_requests where school_id = demo;

  -- Clear the school's cycles, pairings and logs (each delete would cascade on its own; all three are listed
  -- so nothing depends on which cascades exist), and its invites, which point at profiles (invited_by).
  delete from public.conversation_logs where school_id = demo;
  delete from public.pairings          where school_id = demo;
  delete from public.cycles            where school_id = demo;
  delete from public.invites where school_id = demo;
  get diagnostics n_invites = row_count;

  -- Survey links (027): invitations and used codes of the school's surveys. Before the roster rows below, so the
  -- count includes the invitations of rows a visitor added.
  delete from public.survey_invitations i using public.surveys s where s.id = i.survey_id and s.school_id = demo;
  get diagnostics n_invitations = row_count;
  delete from public.survey_codes_used u using public.surveys s where s.id = u.survey_id and s.school_id = demo;
  get diagnostics n_codes = row_count;

  -- Roster rows a visitor added (033's add_to_roster), claimed or not. No auth user is deleted.
  delete from public.profiles p
   where p.school_id = demo
     and not exists (select 1 from demo_baseline.roster r where r.id = p.id);
  get diagnostics n_deleted = row_count;

  -- Rebuild, parents first. Column lists are explicit; 021_verify checks they cover every column.
  insert into public.cycles
    (id, school_id, name, academic_year, starts_at, ends_at, status, created_at, strategic_priority, neon_id)
  select id, school_id, name, academic_year, starts_at, ends_at, status, created_at, strategic_priority, neon_id
    from demo_baseline.cycles;

  -- Cycle teacher counts (052): the snapshot's, put back once their cycles are. Deleting the cycles above has
  -- already removed the school's counts (on delete cascade), a visitor's ended cycle's included.
  insert into public.cycle_teacher_counts (cycle_id, teachers, frozen_at)
  select cycle_id, teachers, frozen_at
    from demo_baseline.cycle_teacher_counts;

  insert into public.pairings
    (id, school_id, cycle_id, host_id, visitor_id, status, requested_by, approved_by, approved_at, created_at,
     domain, strategic_tag, neon_id)
  select id, school_id, cycle_id, host_id, visitor_id, status, requested_by, approved_by, approved_at, created_at,
         domain, strategic_tag, neon_id
    from demo_baseline.pairings;

  insert into public.conversation_logs
    (id, school_id, pairing_id, cycle_id, logged_by, domain, concern, strength_noted, more_frequently,
     less_frequently, resources, obstacles, is_visit_debrief, visit_data, created_at, vision, host_id, visitor_id,
     strategic_tag, status, submitted_at, neon_id, strength_tags)
  select id, school_id, pairing_id, cycle_id, logged_by, domain, concern, strength_noted, more_frequently,
         less_frequently, resources, obstacles, is_visit_debrief, visit_data, created_at, vision, host_id, visitor_id,
         strategic_tag, status, submitted_at, neon_id, strength_tags
    from demo_baseline.conversation_logs;

  -- Activity times (043): the snapshot's, put back after the records they belong to. Deleting the school's
  -- records above has already removed every time of the school (on delete cascade).
  insert into public.activity_times
    (log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end)
  select log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end
    from demo_baseline.activity_times;

  -- PD credit requests (051): the snapshot's, put back once their cycles, teachers and records are.
  insert into public.pd_credit_requests
    (id, school_id, cycle_id, teacher_id, status, sent_at, cycle_name, academic_year, teacher_name, department,
     minutes, records, decided_by, decided_by_name, decided_at, note)
  select id, school_id, cycle_id, teacher_id, status, sent_at, cycle_name, academic_year, teacher_name, department,
         minutes, records, decided_by, decided_by_name, decided_at, note
    from demo_baseline.pd_credit_requests;

  -- Every roster row's role, names, department and email, where a visitor changed them (set_member_role).
  -- auth_user_id is never written.
  update public.profiles p
     set role = r.role, first_name = r.first_name, last_name = r.last_name, department = r.department,
         email = r.email
    from demo_baseline.roster r
   where p.id = r.id
     and (p.role, p.first_name, p.last_name, p.department, p.email)
         is distinct from (r.role, r.first_name, r.last_name, r.department, r.email);

  -- The demo accounts' own profile edits (021).
  update public.profiles p
     set first_name = b.first_name, last_name = b.last_name, department = b.department,
         years_teaching = b.years_teaching, teaching_style = b.teaching_style, inspiration = b.inspiration,
         strength_tags = b.strength_tags, personality_tags = b.personality_tags,
         onboarding_complete = b.onboarding_complete, updated_at = b.updated_at
    from demo_baseline.profiles b
   where p.id = b.id;
  get diagnostics n_profiles = row_count;

  -- The seed has no real survey answers. Synthetic answers cannot be changed by anyone.
  delete from public.survey_responses where school_id = demo and not synthetic;
  get diagnostics n_real = row_count;

  -- Surveys a visitor launched (038's launch_survey()): every survey of the school not in demo_baseline.surveys,
  -- with its answers, invitations and used codes deleted first, explicitly (the deletes above have already
  -- cleared most of them). Then every snapshot survey's wave, status, close date and name put back.
  delete from public.survey_responses r using public.surveys s
   where s.id = r.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.survey_invitations i using public.surveys s
   where s.id = i.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.survey_codes_used u using public.surveys s
   where s.id = u.survey_id and s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  delete from public.surveys s
   where s.school_id = demo
     and not exists (select 1 from demo_baseline.surveys b where b.id = s.id);
  get diagnostics n_surveys = row_count;
  update public.surveys s
     set wave = b.wave, status = b.status, closes_at = b.closes_at, name = b.name
    from demo_baseline.surveys b
   where s.id = b.id
     and (s.wave, s.status, s.closes_at, s.name) is distinct from (b.wave, b.status, b.closes_at, b.name);

  return jsonb_build_object(
    'before', before,
    'after', jsonb_build_object(
      'cycles',   (select count(*) from public.cycles            where school_id = demo),
      'pairings', (select count(*) from public.pairings          where school_id = demo),
      'logs',     (select count(*) from public.conversation_logs where school_id = demo)),
    'profiles_restored', n_profiles,
    'profiles_deleted', n_deleted,
    'invites_deleted', n_invites,
    'survey_invitations_deleted', n_invitations,
    'survey_codes_used_deleted', n_codes,
    'surveys_deleted', n_surveys,
    'pd_requests_deleted', n_pd,
    'real_survey_answers_deleted', n_real,
    'at', now());
end;
$fn$;

comment on function public.reset_demo() is
  'Puts the demo school back to its seed state from demo_baseline (M4; 021, widened by 035 to the roster and strength_tags, by 027 to survey invitations and used codes, by 038 to surveys a visitor launched, by 043 to activity times, by 051 to PD credit requests, and by 052 to cycle teacher counts). service_role only; called nightly by /api/cron/reset-demo.';

revoke all on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;

-- 7. Assert the end state, or roll back.
do $$
declare
  demo   constant uuid := 'a0000000-0000-0000-0000-000000000001';
  f      regprocedure;
  frag   text;
  got    text;  want text;  diff int;  pr record;  r text;
begin
  -- The table: these columns, in both places; RLS on and forced; no policy; the cycle key cascades.
  select string_agg(column_name || ' ' || data_type || ' ' || is_nullable, ', ' order by ordinal_position) into got
    from information_schema.columns where table_schema = 'public' and table_name = 'cycle_teacher_counts';
  want := 'cycle_id uuid NO, teachers integer NO, frozen_at timestamp with time zone NO';
  if got is distinct from want then raise exception '052: cycle_teacher_counts columns are [%]', got; end if;
  select string_agg(column_name || ' ' || data_type || ' ' || is_nullable, ', ' order by ordinal_position) into got
    from information_schema.columns where table_schema = 'demo_baseline' and table_name = 'cycle_teacher_counts';
  if got is distinct from want then
    raise exception '052: demo_baseline.cycle_teacher_counts columns are [%]', got;
  end if;
  if not (select relrowsecurity and relforcerowsecurity from pg_class
           where oid = 'public.cycle_teacher_counts'::regclass) then
    raise exception '052: cycle_teacher_counts must have RLS enabled and forced';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cycle_teacher_counts') then
    raise exception '052: cycle_teacher_counts has a policy';
  end if;
  select string_agg(format('%s:%s', a.attname, k.confdeltype), ',' order by a.attname collate "C") into got
    from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
   where k.conrelid = 'public.cycle_teacher_counts'::regclass and k.contype = 'f';
  if got is distinct from 'cycle_id:c' then
    raise exception '052: cycle_teacher_counts foreign keys are [%], expected [cycle_id:c]', got;
  end if;
  select string_agg(a.attname, ',') into got
    from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
   where k.conrelid = 'public.cycle_teacher_counts'::regclass and k.contype = 'p';
  if got is distinct from 'cycle_id' then
    raise exception '052: cycle_teacher_counts primary key is [%]', got;
  end if;
  begin
    update public.cycle_teacher_counts set teachers = -1
     where cycle_id = (select cycle_id from public.cycle_teacher_counts limit 1);
    if found then
      raise exception '052: cycle_teacher_counts accepted a negative count';
    end if;
  exception when check_violation then
    null;
  end;

  -- Privileges: anon and authenticated nothing; service_role SELECT, INSERT, DELETE; the snapshot SELECT for
  -- service_role only; nobody through PUBLIC.
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    select string_agg(p, ',' order by p collate "C") into got
      from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, 'public.cycle_teacher_counts', p);
    want := case r when 'service_role' then 'DELETE,INSERT,SELECT' end;
    if got is distinct from want then
      raise exception '052: % holds [%] on cycle_teacher_counts, expected [%]', r, got, want;
    end if;
    select string_agg(p, ',' order by p collate "C") into got
      from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, 'demo_baseline.cycle_teacher_counts', p);
    if got is distinct from (case when r = 'service_role' then 'SELECT' end) then
      raise exception '052: % holds [%] on demo_baseline.cycle_teacher_counts', r, got;
    end if;
    if r <> 'service_role' and (has_any_column_privilege(r, 'public.cycle_teacher_counts', 'SELECT')
                                or has_any_column_privilege(r, 'public.cycle_teacher_counts', 'INSERT')
                                or has_any_column_privilege(r, 'public.cycle_teacher_counts', 'UPDATE')) then
      raise exception '052: % holds a column privilege on cycle_teacher_counts', r;
    end if;
  end loop;
  if exists (select 1 from pg_class k, aclexplode(k.relacl) a
              where k.oid in ('public.cycle_teacher_counts'::regclass, 'demo_baseline.cycle_teacher_counts'::regclass)
                and a.grantee = 0) then
    raise exception '052: PUBLIC holds something on cycle_teacher_counts';
  end if;

  -- The job: definer, volatile, empty search_path, integer, service_role only, one of it; its owner bypasses RLS.
  select p.prosecdef, p.provolatile, p.proconfig, p.prorettype::regtype::text as rettype,
         r2.rolsuper or r2.rolbypassrls as bypass into pr
    from pg_proc p join pg_roles r2 on r2.oid = p.proowner
   where p.oid = 'public.freeze_cycle_teacher_counts()'::regprocedure;
  if not pr.prosecdef or pr.provolatile <> 'v' or pr.proconfig is distinct from array['search_path=""']
     or pr.rettype <> 'integer' then
    raise exception '052: freeze_cycle_teacher_counts() is not a volatile security definer returning integer '
                    'with search_path ''''';
  end if;
  if not pr.bypass then
    raise exception '052: freeze_cycle_teacher_counts()''s owner neither is a superuser nor bypasses RLS';
  end if;
  select string_agg(x.r, ',' order by x.r collate "C") into got
    from unnest(array['anon', 'authenticated', 'service_role']) x(r)
   where has_function_privilege(x.r, 'public.freeze_cycle_teacher_counts()', 'EXECUTE');
  if got is distinct from 'service_role'
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                 where p.oid = 'public.freeze_cycle_teacher_counts()'::regprocedure and a.grantee = 0) then
    raise exception '052: freeze_cycle_teacher_counts() is executable by [%] (or PUBLIC), expected [service_role]', got;
  end if;

  -- completion_totals(): one, jsonb, stable SECURITY DEFINER with 048's search_path; authenticated and
  -- service_role (as 048 left it), never anon; the gate refuses a caller who is not an admin.
  select string_agg(p.oid::regprocedure::text || ' ' || p.prorettype::regtype::text, ', '
                    order by p.oid::regprocedure::text collate "C")
    into got
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('completion_totals', 'freeze_cycle_teacher_counts');
  if got is distinct from 'completion_totals(uuid) jsonb, freeze_cycle_teacher_counts() integer' then
    raise exception '052: unexpected functions, overloads or result types [%]', got;
  end if;
  f := 'public.completion_totals(uuid)'::regprocedure;
  if not (select p.prosecdef and p.provolatile = 's'
                 and coalesce('search_path=public, pg_temp' = any (p.proconfig), false)
            from pg_proc p where p.oid = f) then
    raise exception '052: completion_totals() is not a stable SECURITY DEFINER with search_path public, pg_temp';
  end if;
  select string_agg(coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC'), ', '
                    order by coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC') collate "C")
    into got
    from pg_proc p, aclexplode(p.proacl) a
   where p.oid = f and a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner;
  if got is distinct from 'authenticated' and got is distinct from 'authenticated, service_role' then
    raise exception '052: completion_totals() is executable by [%], expected [authenticated(, service_role)]', got;
  end if;
  if has_function_privilege('anon', f, 'execute') then
    raise exception '052: anon can execute completion_totals()';
  end if;
  begin
    perform public.completion_totals(gen_random_uuid());
    raise exception '052: completion_totals() answered a caller who is not an admin';
  exception when insufficient_privilege then
    null;
  end;
  if (select prosrc from pg_proc where oid = f) !~ 'teachers_frozen'
     or (select prosrc from pg_proc where oid = f) !~ 'cycle_teacher_counts' then
    raise exception '052: completion_totals() is not 052''s';
  end if;

  -- The demo's counts: 57 for each of its three cycles, in public and the snapshot, equal.
  select string_agg(format('%s %s', c.name, f2.teachers), ', ' order by c.starts_at) into got
    from public.cycle_teacher_counts f2 join public.cycles c on c.id = f2.cycle_id where c.school_id = demo;
  if got is distinct from 'Fall 2024 57, Spring 2025 57, Fall 2025 57' then
    raise exception '052: the demo''s cycle counts read [%], expected Fall 2024 57, Spring 2025 57, Fall 2025 57', got;
  end if;
  select count(*) into diff from (
    (select to_jsonb(f2) from public.cycle_teacher_counts f2 join public.cycles c on c.id = f2.cycle_id
      where c.school_id = demo
     except select to_jsonb(b) from demo_baseline.cycle_teacher_counts b)
    union all
    (select to_jsonb(b) from demo_baseline.cycle_teacher_counts b
     except select to_jsonb(f2) from public.cycle_teacher_counts f2)) x;
  if diff > 0 or (select count(*) from demo_baseline.cycle_teacher_counts) <> 3 then
    raise exception '052: demo_baseline.cycle_teacher_counts is not the demo''s 3 counts, equal to public (% differ)',
                    diff;
  end if;

  -- Nothing else changes: for every demo cycle, the new answers without teachers_frozen equal the old ones (both
  -- sides without it, so a re-run compares the same way), and every one says it used the frozen count.
  create temporary table _052_after on commit drop as select * from pg_temp._052_answers();
  select count(*) into diff
    from _052_before b
    full join _052_after a using (cycle_id)
   where (a.result - 'teachers_frozen') is distinct from (b.result - 'teachers_frozen');
  if diff > 0 then
    raise exception '052: % demo cycle answers changed beyond teachers_frozen', diff;
  end if;
  if exists (select 1 from _052_after where (result ->> 'teachers_frozen')::boolean is not true) then
    raise exception '052: a demo cycle''s completion_totals() did not use its frozen count';
  end if;
  raise notice '052: % demo cycle answers compared, unchanged beyond teachers_frozen (all frozen)',
               (select count(*) from _052_before);

  -- reset_demo(): 051's exactly, plus this script's fragment; its whole source pinned.
  select prosecdef, proconfig, prosrc into pr from pg_proc where oid = 'public.reset_demo()'::regprocedure;
  if pr.prosecdef or pr.proconfig is distinct from array['search_path=""'] then
    raise exception '052: reset_demo() must stay SECURITY INVOKER with search_path ''''';
  end if;
  foreach frag in array pg_temp._052_fragments() loop
    if position(frag in pr.prosrc) = 0 then
      raise exception '052: reset_demo() lacks the fragment [%]', frag;
    end if;
  end loop;
  if md5(pg_temp._052_strip(pr.prosrc)) is distinct from pg_temp._052_reset_051_md5() then
    raise exception '052: reset_demo() differs from 051''s beyond the cycle counts fragment';
  end if;
  if md5(pr.prosrc) is distinct from '2325a0cafa1d3fdfa5ea2b342cfe91fa' then
    raise exception '052: reset_demo()''s source hashes to %, not the header''s 2325a0cafa1d3fdfa5ea2b342cfe91fa',
                    md5(pr.prosrc);
  end if;
  select string_agg(q.who, ', ' order by q.who collate "C") into got
    from unnest(array['anon', 'authenticated']) q(who)
   where has_function_privilege(q.who, 'public.reset_demo()', 'execute');
  if got is not null or not has_function_privilege('service_role', 'public.reset_demo()', 'execute') then
    raise exception '052: reset_demo() must be executable by service_role only (%)', got;
  end if;

  raise notice '052: cycle_teacher_counts in place (service_role only), the demo''s 3 counts (57) in public and '
               'demo_baseline; completion_totals() uses them; reset_demo() puts them back (md5 %)', md5(pr.prosrc);
end $$;

drop function pg_temp._052_answers();
drop function pg_temp._052_totals_048_md5();
drop function pg_temp._052_reset_051_md5();
drop function pg_temp._052_strip(text);
drop function pg_temp._052_fragments();

commit;

-- PostgREST serves functions and tables from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
