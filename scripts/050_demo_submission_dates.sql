-- 050_demo_submission_dates.sql
--
-- The demo's Fall 2025 records get believable submission dates (requirement M8; task 47). 32 of Fall 2025's 33
-- submitted records say 2026-03-01 08:45 UTC, the day the seed was migrated from Neon, which makes the
-- leadership page's pace line (visit_pace(), 048) flat until February 2026. Each of those 32 now says its debrief
-- date (activity_times, 043) plus two days, at 16:00 UTC. The one record submitted in 2025 (Grace Clark's, Oct 21
-- 20:10 UTC, written by `npm run demo:setup`) keeps its date. Every debrief is on or before the cycle's end (Dec 20,
-- 2025: 043 placed them before the record's submission and inside the cycle), so every new date is on or before
-- Dec 22, 2025, the demo's "today" on the leadership page (DEMO_TODAY).
--
-- Changed in public.conversation_logs and in demo_baseline.conversation_logs (the reset's snapshot), each from its
-- own activity_times (public / demo_baseline), so reset_demo() keeps the dates; reset_demo() itself is unchanged.
--
-- What the demo then reads (pinned from a throwaway database built as live is): cumulative Fall 2025 visits by the
-- week (Monday, UTC) of their earliest submission, Sep 1 to Dec 15, 2025:
--
--   Sep 1 1 · Sep 8 3 · Sep 15 5 · Sep 22 7 · Sep 29 7 · Oct 6 10 · Oct 13 13 · Oct 20 17 · Oct 27 17 · Nov 3 17 ·
--   Nov 10 20 · Nov 17 22 · Nov 24 26 · Dec 1 27 · Dec 8 30 · Dec 15 33
--
-- and visit_pace(Fall 2025) steps 5 (Sep 15), 10 (Oct 6), 15 (Oct 20), 20 (Nov 10), 25 (Nov 24), 30 (Dec 8). Task
-- 47's spec listed the same values but named only Oct 27 and Nov 3 as weeks with no submission; Sep 29 has none
-- too, so the line is level for three weeks twice (from Sep 15 and from Oct 20).
--
-- Preflight, the demo school as it stands after 046 (and 043, 042, 041), checked here in full:
--   * demo_baseline.roster, demo_baseline.activity_times and public.visit_pace() exist (apply 046 and 048 first);
--   * the demo school has 3 cycles, 78 pairings, 77 records, no draft and no pairing that is not approved;
--   * 59 profiles, 57 of them teachers, and its admins are exactly Morgan Reyes and Imani Ellis;
--   * public's cycles, pairings and records equal demo_baseline's row for row, the roster (id, role, names,
--     department, email) equals demo_baseline.roster, and the school's activity_times equal
--     demo_baseline.activity_times (77 rows);
--   * then either the 32 Fall 2025 records submitted on or after 2026-01-01 (in both places; they are changed), or
--     none, with every Fall 2025 record but Grace's already at its debrief date + 2 days 16:00 UTC in both places
--     (nothing is written). Anything else is refused: call reset_demo() first.
-- Apply on live right after a reset_demo(), after 048 (the end-state check calls visit_pace()).
--
-- *** Changes demo data only, in public and the snapshot. *** Safe to re-run. Asserts its end state.
-- Test: scripts/050_verify.sql (rolled back; changes nothing).

begin;

-- The demo's Fall 2025 records and their new dates, from a given activity_times table.
create function pg_temp._050_new_date(debrief date) returns timestamptz language sql immutable as $f$
  select ((debrief + 2)::timestamp + time '16:00') at time zone 'UTC'
$f$;

-- 0. Preflight.
do $$
declare
  demo    constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall25  constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  grace   constant uuid := 'd3300000-0000-4000-8000-000000000201';
  lead    constant uuid := 'd3300000-0000-4000-8000-000000000001';
  morgan  constant uuid := 'debf36dc-b98d-4d38-876b-6238af9eaf24';
  got text;  want text;  diff int;  late_pub int;  late_snap int;  off int;
begin
  if to_regclass('demo_baseline.roster') is null or to_regclass('demo_baseline.activity_times') is null
     or to_regprocedure('public.visit_pace(uuid)') is null then
    raise exception '050: demo_baseline.roster, demo_baseline.activity_times or visit_pace() is missing. '
                    'Apply 046 and 048 first.';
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
    raise exception '050: the demo school reads cycles / pairings / records / drafts / pairings not approved / '
                    'profiles / teachers = %, expected 3 / 78 / 77 / 0 / 0 / 59 / 57. Call reset_demo() first.', got;
  end if;

  select string_agg(id::text, ',' order by id::text collate "C") into got
    from public.profiles where school_id = demo and role = 'admin';
  select string_agg(id::text, ',' order by id::text collate "C") into want
    from public.profiles where id in (lead, morgan);
  if got is distinct from want or want is null then
    raise exception '050: the demo school''s admins are [%], expected Morgan Reyes and Imani Ellis. '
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
     except select to_jsonb(t) from public.activity_times t)) x;
  if diff > 0 or (select count(*) from demo_baseline.activity_times) <> 77 then
    raise exception '050: cycles, pairings, records, the roster or the times differ from the snapshot (% rows). '
                    'Call reset_demo() first.', diff;
  end if;

  select count(*) into late_pub from public.conversation_logs
   where cycle_id = fall25 and school_id = demo and status = 'submitted' and submitted_at >= '2026-01-01';
  select count(*) into late_snap from demo_baseline.conversation_logs
   where cycle_id = fall25 and status = 'submitted' and submitted_at >= '2026-01-01';
  -- Fall 2025's records (Grace's aside) not at their debrief date + 2 days, in either place.
  select (select count(*) from public.conversation_logs l join public.activity_times t on t.log_id = l.id
           where l.cycle_id = fall25 and l.school_id = demo and l.status = 'submitted' and l.id <> grace
             and l.submitted_at is distinct from pg_temp._050_new_date(t.debrief_date))
       + (select count(*) from demo_baseline.conversation_logs l join demo_baseline.activity_times t on t.log_id = l.id
           where l.cycle_id = fall25 and l.status = 'submitted' and l.id <> grace
             and l.submitted_at is distinct from pg_temp._050_new_date(t.debrief_date))
    into off;

  if late_pub = 32 and late_snap = 32 then
    raise notice '050: moving 32 Fall 2025 submission dates, in public and the snapshot';
  elsif late_pub = 0 and late_snap = 0 and off = 0 then
    raise notice '050: the new dates are already in both places; nothing to write';
  else
    raise exception '050: Fall 2025 records submitted in 2026: % in public, % in the snapshot; % not at their new '
                    'date (expected 32 / 32, or 0 / 0 / 0). Call reset_demo() first.', late_pub, late_snap, off;
  end if;

  if not exists (select 1 from public.conversation_logs where id = grace
                  and submitted_at = '2025-10-21 20:10:00+00' and cycle_id = fall25) then
    raise exception '050: Grace Clark''s record (%) is not submitted on 2025-10-21 20:10 UTC', grace;
  end if;
end $$;

-- 1. The new dates.
update public.conversation_logs l
   set submitted_at = pg_temp._050_new_date(t.debrief_date)
  from public.activity_times t
 where t.log_id = l.id
   and l.school_id = 'a0000000-0000-0000-0000-000000000001'
   and l.cycle_id = '16ddcc27-4ccf-5879-8ede-2d13f22376a1'
   and l.status = 'submitted' and l.submitted_at >= '2026-01-01' and t.debrief_date is not null;

update demo_baseline.conversation_logs l
   set submitted_at = pg_temp._050_new_date(t.debrief_date)
  from demo_baseline.activity_times t
 where t.log_id = l.id
   and l.cycle_id = '16ddcc27-4ccf-5879-8ede-2d13f22376a1'
   and l.status = 'submitted' and l.submitted_at >= '2026-01-01' and t.debrief_date is not null;

-- 2. Assert the end state.
do $$
declare
  demo    constant uuid := 'a0000000-0000-0000-0000-000000000001';
  fall25  constant uuid := '16ddcc27-4ccf-5879-8ede-2d13f22376a1';
  lead    constant uuid := 'd3300000-0000-4000-8000-000000000001';
  lead_sub uuid := (select auth_user_id from public.profiles where id = lead);
  got  text;
  diff int;
  pace jsonb;
begin
  select count(*) into diff from (
    (select to_jsonb(l) from public.conversation_logs l where school_id = demo
     except select to_jsonb(b) from demo_baseline.conversation_logs b)
    union all
    (select to_jsonb(b) from demo_baseline.conversation_logs b
     except select to_jsonb(l) from public.conversation_logs l where school_id = demo)) x;
  if diff > 0 then
    raise exception '050: the records differ from the snapshot (% rows)', diff;
  end if;

  if exists (select 1 from public.conversation_logs
              where cycle_id = fall25 and status = 'submitted'
                and (submitted_at is null or submitted_at > '2025-12-22 23:59:59+00')) then
    raise exception '050: a Fall 2025 record is submitted after Dec 22, 2025 (or not at all)';
  end if;
  if not exists (select 1 from public.conversation_logs
                  where id = 'd3300000-0000-4000-8000-000000000201' and submitted_at = '2025-10-21 20:10:00+00') then
    raise exception '050: Grace Clark''s record lost its date';
  end if;

  -- The weekly cumulative counts, Sep 1 to Dec 15, 2025 (each pairing dated by its earliest record).
  with firsts as (
    select l.pairing_id, min(l.submitted_at) as first_at
      from public.conversation_logs l
     where l.cycle_id = fall25 and l.status = 'submitted'
     group by l.pairing_id
  ),
  weeks as (
    select w::date as week from generate_series(date '2025-09-01', date '2025-12-15', interval '7 days') w
  )
  select string_agg(to_char(w.week, 'Mon FMDD') || ' ' ||
                    (select count(*) from firsts f
                      where (date_trunc('week', f.first_at at time zone 'UTC'))::date <= w.week),
                    ' · ' order by w.week)
    into got
    from weeks w;
  if got is distinct from
     'Sep 1 1 · Sep 8 3 · Sep 15 5 · Sep 22 7 · Sep 29 7 · Oct 6 10 · Oct 13 13 · Oct 20 17 · Oct 27 17 · Nov 3 17 · '
     'Nov 10 20 · Nov 17 22 · Nov 24 26 · Dec 1 27 · Dec 8 30 · Dec 15 33' then
    raise exception '050: the weekly counts read [%]', got;
  end if;

  -- visit_pace() as the demo lead, when the demo lead has a login (as on live and the throwaway database).
  if lead_sub is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', lead_sub, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    pace := public.visit_pace(fall25);
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    select format('%s of %s: ', pace ->> 'visits', pace ->> 'pairs') ||
           string_agg(format('%s %s', s ->> 'visits', s ->> 'week'), ', ' order by o)
      into got
      from jsonb_array_elements(pace -> 'steps') with ordinality x(s, o);
    if got is distinct from '33 of 34: 5 2025-09-15, 10 2025-10-06, 15 2025-10-20, 20 2025-11-10, 25 2025-11-24, '
                            '30 2025-12-08' then
      raise exception '050: visit_pace(Fall 2025) reads [%]', got;
    end if;
  end if;

  raise notice '050: Fall 2025''s records dated by their debriefs; the pace line steps at 5, 10, 15, 20, 25, 30';
end $$;

drop function pg_temp._050_new_date(date);

commit;
