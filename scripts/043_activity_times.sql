-- 043: the time of each visit and debrief (requirements H1, H3, H5; task 42).
--
-- Whoever awards PD credit (a district, a regional agency or a sponsor), they count hours from the same evidence:
-- who took part, on what date, from when to when. This script records the time, kept apart from the record's
-- text, and gives the school lead totals only. No sponsor, approval, certificate or rounding (decided
-- 2026-12-14): a sponsor applies its own rule to the stored times.
--
--   * public.activity_times: one row per conversation log (log_id, primary key, on delete cascade): the visit's
--     date, start and end, and the debrief's date, start and end, local clock times with no time zone. Each part
--     is all set or all null (a record may have only one); end after start; each part at most 4 hours; a
--     debrief is not dated before its visit (dates only). A row with every field null means "no times" (there is
--     no delete policy: clearing the times sets them to null).
--     RLS on and FORCE, as conversation_logs (011). For authenticated: read when the caller can read the record
--     (through conversation_logs' own pair-only policy, so a lead reads none); insert and update by the record's
--     author while it is a draft (as 017). Nothing for anon; no DELETE for authenticated. 017's column grant on
--     conversation_logs is unchanged: the times are not columns there.
--   * public.professional_learning_totals(p_cycle): SECURITY DEFINER, stable, authenticated only, 42501 unless
--     is_school_admin() and the cycle is in my_school_id(). jsonb {records, with_times, hours, teachers}:
--       records    the cycle's submitted records (always shown);
--       with_times those of them with times (null under 5);
--       hours      teacher-hours from those: the visitor gets the visit and the debrief, the host the debrief
--                  only (H5), summed over people, one decimal, no other rounding;
--       teachers   distinct people credited (minutes above 0).
--     hours and teachers are null when with_times or teachers is under 5 (P1; zero counts as under 5).
--
-- The demo (rule 9): believable times for every submitted record of the demo school, in public and in a new
-- demo_baseline.activity_times, chosen from the record's id (h = the first 32 bits of md5(id || ':' || salt)):
--   * the window: from the cycle's start (or the pairing's approval date, UTC, when that falls inside the
--     window) to the cycle's end or the day before the record was submitted (UTC), whichever is earlier. Never
--     placed from submitted_at alone: Fall 2025's 32 seed records carry 2026-03-01, the Neon import date.
--   * the visit: a weekday of the window; 40, 45, 50 or 55 minutes; starting on a 5-minute slot from 08:00 so
--     it ends by 15:30.
--   * the debrief: a weekday 0-7 days after the visit and inside the window; 25-45 minutes in 5-minute steps;
--     starting on a 5-minute slot from 08:00 (from the visit's end on the same day) up to 16:00.
-- What professional_learning_totals() returns per cycle (records / with times / teacher-hours / teachers):
--
--   Fall 2024     18 / 18 / 34.8 / 28
--   Spring 2025   26 / 26 / 49.9 / 40
--   Fall 2025     33 / 33 / 64.8 / 51
--
-- The demo teacher, Priya Shah: Fall 2024 visitor (record ...011002) 65 minutes; Spring 2025 host (...012001)
-- 25 minutes; Fall 2025 visitor (...0201) 75 minutes. So 2024-25 is 1.5 hours and 2025-26 1.3.
--
-- reset_demo() is redefined as 038's exactly (asserted by the hash of its source with this script's block taken
-- out; 041 did not change it) plus putting the snapshot's times back after the records are restored: deleting
-- the school's records has already removed every time of the school (on delete cascade). A visitor's own times
-- go with their record. Times are on for the demo accounts.
--
-- Preflight: the demo school is at its seed state after 041: 3 cycles, 78 pairings, 77 records, all submitted,
-- no pairing that is not approved, 53 profiles, the two seed admins (Morgan Reyes, Imani Ellis), the snapshot
-- holding 3 / 78 / 77, and public's cycles, pairings and records equal to the snapshot's, row for row
-- (strength_tags included, whatever they are: it passes whether or not task 41's 042 is applied). Apply right
-- after reset_demo(). After this script, re-running 038 fails its own check (reset_demo() would lose this
-- script's block) and changes nothing; re-running 041 still passes. Asserts its end state; safe to re-run (a
-- re-run writes no rows when the demo times are already in both places). Test: scripts/043_verify.sql (rolled
-- back).

begin;

-- The lines this script adds to 038's reset_demo(), and 038's source with them taken out. Temporary.
create function pg_temp._043_reset_addition() returns text language sql immutable as $add$
  select $a$
  -- Activity times (043): the snapshot's, put back after the records they belong to. Deleting the school's
  -- records above has already removed every time of the school (on delete cascade).
  insert into public.activity_times
    (log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end)
  select log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end
    from demo_baseline.activity_times;
$a$;
$add$;
create function pg_temp._043_strip(src text) returns text language sql immutable as $f$
  select replace(src, pg_temp._043_reset_addition(), '');
$f$;
-- md5 of 038's reset_demo() source (scripts/038_launch_close_survey.sql, section 4), as applied.
create function pg_temp._043_reset_038_md5() returns text language sql immutable as $f$
  select 'cfdcc862ea7c71606d29542298d5b12e'::text;
$f$;

-- A non-negative number from a record's id and a salt.
create function pg_temp._043_h(id uuid, salt text) returns bigint language sql immutable as $f$
  select ('x' || lpad(substr(md5(id::text || ':' || salt), 1, 8), 16, '0'))::bit(64)::bigint;
$f$;

-- 0. Preflight.
do $$
declare
  demo    constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead    constant uuid := 'd3300000-0000-4000-8000-000000000001';
  morgan  constant uuid := 'debf36dc-b98d-4d38-876b-6238af9eaf24';
  got text;  want text;  diff int;
begin
  if to_regclass('demo_baseline.roster') is null or to_regclass('demo_baseline.surveys') is null
     or to_regprocedure('public.reset_demo()') is null then
    raise exception '043: demo_baseline or reset_demo() is missing. Apply 035, 027 and 038 first.';
  end if;
  if md5(pg_temp._043_strip((select prosrc from pg_proc where oid = 'public.reset_demo()'::regprocedure)))
     is distinct from pg_temp._043_reset_038_md5() then
    raise exception '043: reset_demo() is not 038''s (nor 038''s plus this script''s block). Compare it with 038.';
  end if;
  if to_regprocedure('public.is_school_admin()') is null or to_regprocedure('public.my_school_id()') is null
     or to_regprocedure('public.my_profile_id()') is null then
    raise exception '043: is_school_admin(), my_school_id() or my_profile_id() is missing.';
  end if;

  select format('%s / %s / %s / %s / %s / %s',
           (select count(*) from public.cycles where school_id = demo),
           (select count(*) from public.pairings where school_id = demo),
           (select count(*) from public.conversation_logs where school_id = demo),
           (select count(*) from public.conversation_logs where school_id = demo and status <> 'submitted'),
           (select count(*) from public.pairings where school_id = demo and status <> 'approved'),
           (select count(*) from public.profiles where school_id = demo))
    into got;
  if got is distinct from '3 / 78 / 77 / 0 / 0 / 53' then
    raise exception '043: the demo school reads cycles / pairings / records / drafts / pairings not approved / '
                    'profiles = %, expected 3 / 78 / 77 / 0 / 0 / 53. Call reset_demo() first.', got;
  end if;
  select format('%s / %s / %s', (select count(*) from demo_baseline.cycles),
                (select count(*) from demo_baseline.pairings), (select count(*) from demo_baseline.conversation_logs))
    into got;
  if got is distinct from '3 / 78 / 77' then
    raise exception '043: the snapshot holds % (expected 3 / 78 / 77). Apply 041 first.', got;
  end if;

  select string_agg(id::text, ',' order by id::text collate "C") into got
    from public.profiles where school_id = demo and role = 'admin';
  select string_agg(id::text, ',' order by id::text collate "C") into want
    from public.profiles where id in (lead, morgan);
  if got is distinct from want or want is null then
    raise exception '043: the demo school''s admins are [%], expected Morgan Reyes and Imani Ellis. '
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
     except select to_jsonb(l) from public.conversation_logs l where school_id = demo)) x;
  if diff > 0 then
    raise exception '043: cycles, pairings or records differ from the snapshot (% rows). Call reset_demo() first.', diff;
  end if;
end $$;

-- 1. The times.
create table if not exists public.activity_times (
  log_id        uuid primary key references public.conversation_logs (id) on delete cascade,
  visit_date    date,
  visit_start   time,
  visit_end     time,
  debrief_date  date,
  debrief_start time,
  debrief_end   time,
  constraint activity_times_visit_check check (
    (visit_date is null and visit_start is null and visit_end is null)
    or (visit_date is not null and visit_start is not null and visit_end is not null
        and visit_end > visit_start and visit_end - visit_start <= interval '4 hours')),
  constraint activity_times_debrief_check check (
    (debrief_date is null and debrief_start is null and debrief_end is null)
    or (debrief_date is not null and debrief_start is not null and debrief_end is not null
        and debrief_end > debrief_start and debrief_end - debrief_start <= interval '4 hours')),
  constraint activity_times_order_check check (
    visit_date is null or debrief_date is null or debrief_date >= visit_date)
);

comment on table public.activity_times is
  'The date, start and end of a conversation log''s visit and debrief (H1; 043). Local clock times, no time zone. '
  'Read by the pair (through conversation_logs'' policy), written by the record''s author while it is a draft.';

alter table public.activity_times enable row level security;
alter table public.activity_times force  row level security;

-- Every policy on the table, whatever it is called, then exactly these three.
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'activity_times' loop
    raise notice '043: dropping policy "%"', p.policyname;
    execute format('drop policy %I on public.activity_times', p.policyname);
  end loop;
end $$;

create policy "pair reads own times" on public.activity_times
  for select to authenticated
  using (exists (select 1 from public.conversation_logs l where l.id = log_id));

create policy "author writes own draft times" on public.activity_times
  for insert to authenticated
  with check (exists (select 1 from public.conversation_logs l
                       where l.id = log_id and l.logged_by = public.my_profile_id() and l.status = 'draft'));

create policy "author updates own draft times" on public.activity_times
  for update to authenticated
  using      (exists (select 1 from public.conversation_logs l
                       where l.id = log_id and l.logged_by = public.my_profile_id() and l.status = 'draft'))
  with check (exists (select 1 from public.conversation_logs l
                       where l.id = log_id and l.logged_by = public.my_profile_id() and l.status = 'draft'));

revoke all on public.activity_times from public, anon, authenticated, service_role;
grant select, insert, update on public.activity_times to authenticated;
grant select, insert, update, delete on public.activity_times to service_role;

-- 2. The lead's totals.
create or replace function public.professional_learning_totals(p_cycle uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = public, pg_temp
as $$
declare
  school     uuid := public.my_school_id();
  n_records  int;
  n_with     int;
  n_teachers int;
  total      numeric;
begin
  if not public.is_school_admin() then
    raise exception 'professional_learning_totals: admin only' using errcode = '42501';
  end if;
  if school is null or not exists (
       select 1 from public.cycles c where c.id = p_cycle and c.school_id = school) then
    raise exception 'professional_learning_totals: not a cycle of your school' using errcode = '42501';
  end if;

  select count(*) into n_records
    from public.conversation_logs l
   where l.cycle_id = p_cycle and l.school_id = school and l.status = 'submitted';

  -- H5: the visitor gets the visit and the debrief, the host the debrief only. No rounding but the total's.
  with timed as (
    select l.host_id, l.visitor_id,
           coalesce(extract(epoch from t.visit_end - t.visit_start) / 60, 0)     as visit_min,
           coalesce(extract(epoch from t.debrief_end - t.debrief_start) / 60, 0) as debrief_min
      from public.conversation_logs l
      join public.activity_times t on t.log_id = l.id
     where l.cycle_id = p_cycle and l.school_id = school and l.status = 'submitted'
       and (t.visit_date is not null or t.debrief_date is not null)
  ),
  credit as (
    select visitor_id as who, visit_min + debrief_min as m from timed
    union all
    select host_id, debrief_min from timed
  ),
  people as (
    select who, sum(m) as m from credit where who is not null group by who having sum(m) > 0
  )
  select (select count(*) from timed), (select count(*) from people), (select coalesce(sum(m), 0) from people)
    into n_with, n_teachers, total;

  -- P1: under 5 is hidden, zero included.
  return jsonb_build_object(
    'records',    n_records,
    'with_times', case when n_with < 5 then null else n_with end,
    'hours',      case when n_with < 5 or n_teachers < 5 then null else round(total / 60.0, 1) end,
    'teachers',   case when n_with < 5 or n_teachers < 5 then null else n_teachers end);
end;
$$;

revoke all on function public.professional_learning_totals(uuid) from public, anon, authenticated, service_role;
grant execute on function public.professional_learning_totals(uuid) to authenticated;

comment on function public.professional_learning_totals(uuid) is
  'Admin-only professional learning totals for one cycle of the caller''s school (H3; 043): submitted records, '
  'those with times, teacher-hours (visitor: visit and debrief; host: debrief) and teachers credited. '
  'with_times under 5 is null; hours and teachers are null when with_times or teachers is under 5 (P1).';

-- 3. The demo's times: computed from the records, then written to public and the snapshot (or nothing, if they
--    are already in both).
create temporary table _043_times on commit drop as
with recs as (
  select l.id, c.starts_at,
         least(c.ends_at, (l.submitted_at at time zone 'UTC')::date - 1) as hi,
         (p.approved_at at time zone 'UTC')::date as approved
    from public.conversation_logs l
    join public.cycles c on c.id = l.cycle_id
    join public.pairings p on p.id = l.pairing_id
   where l.school_id = 'a0000000-0000-0000-0000-000000000001' and l.status = 'submitted'
),
win as (
  select r.*, case when r.approved between r.starts_at and r.hi then r.approved else r.starts_at end as lo from recs r
),
visit_days as (
  select w.*,
         (select array_agg(d::date order by d)
            from generate_series(w.lo::timestamp, w.hi::timestamp, interval '1 day') d
           where extract(isodow from d) < 6) as days,
         40 + 5 * (pg_temp._043_h(w.id, 'visit_len') % 4) as vlen
    from win w
),
visits as (
  select v.id, v.hi, v.vlen,
         v.days[1 + pg_temp._043_h(v.id, 'visit_day') % cardinality(v.days)] as vdate,
         time '08:00' + make_interval(mins => (5 * (pg_temp._043_h(v.id, 'visit_start') % ((450 - v.vlen) / 5 + 1)))::int)
           as vstart
    from visit_days v
),
debrief_days as (
  select v.*, v.vstart + make_interval(mins => v.vlen::int) as vend,
         (select array_agg(d::date order by d)
            from generate_series(v.vdate::timestamp, least(v.vdate + 7, v.hi)::timestamp, interval '1 day') d
           where extract(isodow from d) < 6) as days,
         25 + 5 * (pg_temp._043_h(v.id, 'debrief_len') % 5) as dlen
    from visits v
),
debriefs as (
  select d.*, d.days[1 + pg_temp._043_h(d.id, 'debrief_day') % cardinality(d.days)] as ddate from debrief_days d
),
debrief_from as (
  select d.*, case when d.ddate = d.vdate then d.vend else time '08:00' end as dfrom from debriefs d
)
select id as log_id, vdate as visit_date, vstart as visit_start, vend as visit_end, ddate as debrief_date,
       dfrom + make_interval(mins => (5 * (pg_temp._043_h(id, 'debrief_start')
                                           % ((extract(epoch from time '16:00' - dfrom) / 60)::int / 5 + 1)))::int)
         as debrief_start,
       dlen
  from debrief_from;
alter table _043_times add column debrief_end time;
update _043_times set debrief_end = debrief_start + make_interval(mins => dlen::int);
alter table _043_times drop column dlen;

create table if not exists demo_baseline.activity_times (like public.activity_times);
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'demo_baseline.activity_times'::regclass and contype = 'p') then
    alter table demo_baseline.activity_times add primary key (log_id);
  end if;
end $$;
revoke all on demo_baseline.activity_times from public, anon, authenticated, service_role;
grant select on demo_baseline.activity_times to service_role;

do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  n_public int;  n_snapshot int;  diff int;
begin
  if (select count(*) from _043_times) <> 77
     or exists (select 1 from _043_times where visit_date is null or debrief_date is null or debrief_end is null) then
    raise exception '043: the demo times could not be placed for every record (% rows)', (select count(*) from _043_times);
  end if;

  select count(*) into n_public
    from public.activity_times t join public.conversation_logs l on l.id = t.log_id where l.school_id = demo;
  select count(*) into n_snapshot from demo_baseline.activity_times;

  if n_public = 0 and n_snapshot = 0 then
    insert into public.activity_times
      (log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end)
    select log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end from _043_times;
    insert into demo_baseline.activity_times
      (log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end)
    select log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end from _043_times;
    raise notice '043: wrote 77 demo times to public and demo_baseline';
    return;
  end if;

  select count(*) into diff from (
    (select to_jsonb(t) from public.activity_times t join public.conversation_logs l on l.id = t.log_id
      where l.school_id = demo
     except select to_jsonb(x) from _043_times x)
    union all
    (select to_jsonb(x) from _043_times x
     except select to_jsonb(t) from public.activity_times t join public.conversation_logs l on l.id = t.log_id
      where l.school_id = demo)
    union all
    (select to_jsonb(b) from demo_baseline.activity_times b except select to_jsonb(x) from _043_times x)
    union all
    (select to_jsonb(x) from _043_times x except select to_jsonb(b) from demo_baseline.activity_times b)) d;
  if diff > 0 then
    raise exception '043: the demo school has % and the snapshot % times, not the rule''s 77 in both (% rows '
                    'differ). Call reset_demo() first.', n_public, n_snapshot, diff;
  end if;
  raise notice '043: the demo times are already in public and demo_baseline; nothing written';
end $$;

-- 4. The nightly reset: 038's reset_demo() exactly, plus putting the snapshot's times back (rule 9).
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
begin
  select jsonb_build_object(
           'cycles',   (select count(*) from public.cycles            where school_id = demo),
           'pairings', (select count(*) from public.pairings          where school_id = demo),
           'logs',     (select count(*) from public.conversation_logs where school_id = demo))
    into before;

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
    'real_survey_answers_deleted', n_real,
    'at', now());
end;
$fn$;

comment on function public.reset_demo() is
  'Puts the demo school back to its seed state from demo_baseline (M4; 021, widened by 035 to the roster and strength_tags, by 027 to survey invitations and used codes, by 038 to surveys a visitor launched, and by 043 to activity times). service_role only; called nightly by /api/cron/reset-demo.';

revoke all on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;

-- 5. Assert the end state, or roll back.
do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fn   constant regprocedure := 'public.professional_learning_totals(uuid)';
  one  uuid;
  got  text;  want text;  diff int;  pr record;  r text;  c record;
begin
  -- The table: these columns, RLS on and forced, exactly the three policies.
  select string_agg(column_name || ' ' || data_type, ', ' order by ordinal_position) into got
    from information_schema.columns where table_schema = 'public' and table_name = 'activity_times';
  want := 'log_id uuid, visit_date date, visit_start time without time zone, visit_end time without time zone, '
          'debrief_date date, debrief_start time without time zone, debrief_end time without time zone';
  if got is distinct from want then raise exception '043: activity_times columns are [%]', got; end if;
  select string_agg(column_name || ' ' || data_type, ', ' order by ordinal_position) into got
    from information_schema.columns where table_schema = 'demo_baseline' and table_name = 'activity_times';
  if got is distinct from want then raise exception '043: demo_baseline.activity_times columns are [%]', got; end if;

  if not (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.activity_times'::regclass) then
    raise exception '043: activity_times must have RLS enabled and forced';
  end if;
  select string_agg(format('%s|%s|%s', policyname, cmd, array_to_string(roles, ',')), '; ' order by policyname collate "C")
    into got from pg_policies where schemaname = 'public' and tablename = 'activity_times';
  if got is distinct from 'author updates own draft times|UPDATE|authenticated; '
                          'author writes own draft times|INSERT|authenticated; '
                          'pair reads own times|SELECT|authenticated' then
    raise exception '043: activity_times policies are [%]', got;
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'activity_times'
              and (coalesce(qual, '') || coalesce(with_check, '')) !~ 'conversation_logs') or
     exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'activity_times' and cmd <> 'SELECT'
              and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) !~ 'my_profile_id\(\).*draft') then
    raise exception '043: an activity_times policy does not go through the record (and, to write, its author''s draft)';
  end if;

  -- Privileges: anon nothing, authenticated read/insert/update, service_role those and delete; nobody through PUBLIC.
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    select string_agg(p, ',' order by p collate "C") into got
      from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, 'public.activity_times', p);
    want := case r when 'anon' then null when 'authenticated' then 'INSERT,SELECT,UPDATE'
                   else 'DELETE,INSERT,SELECT,UPDATE' end;
    if got is distinct from want then raise exception '043: % holds [%] on activity_times, expected [%]', r, got, want; end if;
    select string_agg(p, ',' order by p collate "C") into got
      from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, 'demo_baseline.activity_times', p);
    if got is distinct from (case when r = 'service_role' then 'SELECT' end) then
      raise exception '043: % holds [%] on demo_baseline.activity_times', r, got;
    end if;
  end loop;
  if has_any_column_privilege('anon', 'public.activity_times', 'SELECT')
     or has_any_column_privilege('anon', 'public.activity_times', 'INSERT')
     or has_any_column_privilege('anon', 'public.activity_times', 'UPDATE')
     or exists (select 1 from pg_class k, aclexplode(k.relacl) a
                 where k.oid in ('public.activity_times'::regclass, 'demo_baseline.activity_times'::regclass)
                   and a.grantee = 0) then
    raise exception '043: anon or PUBLIC holds something on activity_times';
  end if;

  -- The checks, by behaviour (each refused update rolls back on its own).
  select log_id into one from public.activity_times t join public.conversation_logs l on l.id = t.log_id
   where l.school_id = demo order by log_id::text collate "C" limit 1;
  for c in select * from (values
      ('a visit with no date', 'visit_date = null'),
      ('a visit ending at its start', 'visit_end = visit_start'),
      ('a visit ending before its start', 'visit_start = time ''10:00'', visit_end = time ''09:59'''),
      ('a visit over 4 hours', 'visit_start = time ''08:00'', visit_end = time ''12:01'''),
      ('a debrief with no end', 'debrief_end = null'),
      ('a debrief ending at its start', 'debrief_end = debrief_start'),
      ('a debrief over 4 hours', 'debrief_start = time ''08:00'', debrief_end = time ''12:01'''),
      ('a debrief dated before its visit', 'debrief_date = visit_date - 1')) x(label, assignment) loop
    begin
      execute format('update public.activity_times set %s where log_id = %L', c.assignment, one);
      raise exception '043: activity_times accepted %', c.label;
    exception when check_violation then
      null;
    end;
  end loop;
  begin
    update public.activity_times
       set visit_start = '08:00', visit_end = '12:00', debrief_date = visit_date,
           debrief_start = '08:00', debrief_end = '12:00'
     where log_id = one;
    update public.activity_times
       set visit_date = null, visit_start = null, visit_end = null,
           debrief_date = null, debrief_start = null, debrief_end = null
     where log_id = one;
    raise exception using errcode = 'P0043', message = 'accepted';
  exception when sqlstate 'P0043' then
    null;
  end;

  -- The function: definer, stable, fixed search_path; EXECUTE for authenticated only; refused without a lead.
  select p.prosecdef, p.provolatile, p.proconfig into pr from pg_proc p where p.oid = fn;
  if not pr.prosecdef or pr.provolatile <> 's' or pr.proconfig is distinct from array['search_path=public, pg_temp'] then
    raise exception '043: professional_learning_totals is not a stable security definer with a fixed search_path';
  end if;
  select string_agg(x.r, ',' order by x.r collate "C") into got
    from unnest(array['anon', 'authenticated', 'service_role']) x(r) where has_function_privilege(x.r, fn, 'EXECUTE');
  if got is distinct from 'authenticated'
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = fn and a.grantee = 0) then
    raise exception '043: professional_learning_totals is executable by [%] (or PUBLIC), expected [authenticated]', got;
  end if;
  begin
    perform public.professional_learning_totals(gen_random_uuid());
    raise exception '043: professional_learning_totals answered a caller who is not a lead';
  exception when insufficient_privilege then
    null;
  end;

  -- The demo times: 77 in the snapshot, equal to the demo school's in public, one per snapshot record.
  select count(*) into diff from (
    (select to_jsonb(t) from public.activity_times t join public.conversation_logs l on l.id = t.log_id
      where l.school_id = demo
     except select to_jsonb(b) from demo_baseline.activity_times b)
    union all
    (select to_jsonb(b) from demo_baseline.activity_times b
     except select to_jsonb(t) from public.activity_times t)) x;
  if diff > 0 or (select count(*) from demo_baseline.activity_times) <> 77
     or exists (select 1 from demo_baseline.activity_times b
                 where not exists (select 1 from demo_baseline.conversation_logs l
                                    where l.id = b.log_id and l.status = 'submitted')) then
    raise exception '043: demo_baseline.activity_times is not one row per snapshot record, equal to public (% differ)', diff;
  end if;

  -- Every demo time follows the rule in the header.
  select string_agg(b.log_id::text, ', ' order by b.log_id::text collate "C") into got
    from demo_baseline.activity_times b
    join demo_baseline.conversation_logs l on l.id = b.log_id
    join demo_baseline.cycles y on y.id = l.cycle_id
   where not (
         extract(isodow from b.visit_date) < 6 and extract(isodow from b.debrief_date) < 6
     and b.visit_date >= y.starts_at
     and b.debrief_date <= least(y.ends_at, (l.submitted_at at time zone 'UTC')::date - 1)
     and b.debrief_date between b.visit_date and b.visit_date + 7
     and b.visit_start >= time '08:00' and b.visit_end <= time '15:30'
     and b.visit_end - b.visit_start in (interval '40 minutes', interval '45 minutes', interval '50 minutes',
                                         interval '55 minutes')
     and b.debrief_end - b.debrief_start between interval '25 minutes' and interval '45 minutes'
     and extract(minute from b.debrief_end - b.debrief_start)::int % 5 = 0
     and b.debrief_start >= time '08:00' and b.debrief_start <= time '16:00'
     and (b.debrief_date > b.visit_date or b.debrief_start >= b.visit_end));
  if got is not null then raise exception '043: demo times that break the rule: %', got; end if;

  -- What professional_learning_totals() returns per cycle, counted from the snapshot by H5's rule:
  -- "records / with times / teacher-hours / teachers".
  for c in
    select * from (values
      ('d3300000-0041-4000-8000-000000000001'::uuid, '18 / 18 / 34.8 / 28'),
      ('d3300000-0041-4000-8000-000000000002'::uuid, '26 / 26 / 49.9 / 40'),
      ('16ddcc27-4ccf-5879-8ede-2d13f22376a1'::uuid, '33 / 33 / 64.8 / 51')) v(cycle_id, expected)
  loop
    with timed as (
      select l.host_id, l.visitor_id,
             extract(epoch from b.visit_end - b.visit_start) / 60 as vm,
             extract(epoch from b.debrief_end - b.debrief_start) / 60 as dm
        from demo_baseline.conversation_logs l join demo_baseline.activity_times b on b.log_id = l.id
       where l.cycle_id = c.cycle_id and l.status = 'submitted'
    ), people as (
      select who, sum(m) m from (select visitor_id who, vm + dm m from timed
                                 union all select host_id, dm from timed) x group by who having sum(m) > 0
    )
    select format('%s / %s / %s / %s',
                  (select count(*) from demo_baseline.conversation_logs where cycle_id = c.cycle_id and status = 'submitted'),
                  (select count(*) from timed), (select round(sum(m) / 60.0, 1) from people),
                  (select count(*) from people))
      into got;
    if got is distinct from c.expected then
      raise exception '043: cycle % reads [%], expected [%]', c.cycle_id, got, c.expected;
    end if;
  end loop;

  -- reset_demo(): 038's exactly, plus this script's block.
  select prosecdef, proconfig, prosrc into pr from pg_proc where oid = 'public.reset_demo()'::regprocedure;
  if pr.prosecdef or pr.proconfig is distinct from array['search_path=""'] then
    raise exception '043: reset_demo() must stay SECURITY INVOKER with search_path ''''';
  end if;
  if position(pg_temp._043_reset_addition() in pr.prosrc) = 0 then
    raise exception '043: reset_demo() lacks the activity times block';
  end if;
  if md5(pg_temp._043_strip(pr.prosrc)) is distinct from pg_temp._043_reset_038_md5() then
    raise exception '043: reset_demo() differs from 038''s beyond the activity times block';
  end if;
  select string_agg(q.who, ', ' order by q.who collate "C") into got
    from unnest(array['anon', 'authenticated']) q(who)
   where has_function_privilege(q.who, 'public.reset_demo()', 'execute');
  if got is not null or not has_function_privilege('service_role', 'public.reset_demo()', 'execute') then
    raise exception '043: reset_demo() must be executable by service_role only (%)', got;
  end if;

  raise notice '043: activity_times in place (pair reads, author writes a draft''s); professional_learning_totals() '
               'is lead-only with under 5 hidden; the demo''s 77 times in public and demo_baseline; reset_demo() '
               'puts them back';
end $$;

drop function pg_temp._043_h(uuid, text);
drop function pg_temp._043_reset_038_md5();
drop function pg_temp._043_strip(text);
drop function pg_temp._043_reset_addition();

commit;

-- PostgREST serves functions and tables from a cached schema (see CLAUDE.md).
notify pgrst, 'reload schema';
