-- 046: six more teachers in the demo school, so /admin's Participation table shows some department figures.
--
-- completion_totals() (037) hides a department's count when it is under 5 or when fewer than 5 teachers are left
-- out of it, so a department needs at least 10 teachers before any of its cells can show. Every demo department had
-- 3 to 8, so the whole table read "fewer than 5" / "all but fewer than 5" in every cycle. This script adds two
-- teachers each to English, Math and Science (8 -> 10). They take part in no cycle: new to the school, not yet
-- paired. What /admin's Participation table then shows (the rest stays hidden, as it should):
--
--   Fall 2025    English hosted, visited, debrief (5 of 10 each); Math visited, debrief (5); Science hosted,
--                debrief (5)
--   Spring 2025  Math hosted, visited, debrief (5 of 10 each); Science hosted (5)
--   Fall 2024    nothing (no department had more than 3 take part)
--   Complete     hidden everywhere (no department has more than 3)
--
-- School-wide: 57 teachers (was 51), so hosted reads 32 of 57 (56%) in Fall 2025. The Culture Scan's headcount is
-- every profile in the school, 59 (was 53), so its floor is 36 (was 32); both released waves (n 50 and 46) stay
-- released.
--
-- The rows: fixed ids d3300000-0046-4000-8000-0000000000NN (NN 01-06), is_demo true, no login, emails at
-- demo.mentorful.co like the seed's teachers, full profiles (strength tags from the 16 presets, archetype,
-- teaching style, personality tags) so they look like the others on the map. Added to public.profiles and to
-- demo_baseline.roster, so reset_demo() keeps them (it deletes any profile of the school not in the roster).
-- reset_demo() itself is not changed.
--
-- Preflight: the demo school at its seed state after 043 (3 cycles, 78 pairings, 77 records, all submitted, no
-- pairing not approved, the two seed admins, cycles, pairings and records equal to the snapshot, the roster equal
-- to demo_baseline.roster); then either 53 profiles and none of these ids (they are added), or 59 with these six
-- already in both places and identical (nothing is written). Anything else is refused: call reset_demo() first.
--
-- After this script, re-running 041, 042 or 043 fails its preflight (each expects 53 profiles) and changes nothing.
-- Apply on live right after a reset_demo(). Asserts its end state; safe to re-run.
-- Test: scripts/046_verify.sql (rolled back).

begin;

create temporary table _046_teachers (
  nn               int primary key,
  first_name       text not null,
  last_name        text not null,
  department       text not null,
  archetype_id     text not null,
  teaching_style   text not null,
  strength_tags    jsonb not null,
  personality_tags jsonb not null
) on commit drop;

insert into _046_teachers values
  (1, 'Maya',  'Okafor',   'English', 'story-lover', 'nurturer',  '["Discussion Craft", "Student Conferencing"]',       '["Nurturer", "Entertainer"]'),
  (2, 'Ben',   'Sullivan', 'English', 'puzzler',     'architect', '["Rubric Clarity", "Feedback Efficiency"]',          '["Analyst", "Driver"]'),
  (3, 'Diego', 'Ramos',    'Math',    'competitor',  'activator', '["Data-Informed Reteach", "Mastery Checks"]',        '["Driver", "Nurturer"]'),
  (4, 'Hana',  'Sato',     'Math',    'fixer',       'architect', '["Pacing and Sequencing", "Task Design"]',           '["Analyst", "Driver"]'),
  (5, 'Kofi',  'Mensah',   'Science', 'performer',   'activator', '["Classroom Presence", "Clear Explanations"]',       '["Entertainer", "Analyst"]'),
  (6, 'Laura', 'Bennett',  'Science', 'collector',   'nurturer',  '["Differentiation Planning", "Team Coordination"]', '["Nurturer", "Entertainer"]');

-- The rows as they go into public.profiles.
create temporary table _046_rows on commit drop as
  select format('d3300000-0046-4000-8000-%s', lpad(nn::text, 12, '0'))::uuid as id,
         'a0000000-0000-0000-0000-000000000001'::uuid as school_id,
         first_name, last_name,
         lower(first_name || '.' || last_name) || '@demo.mentorful.co' as email,
         'teacher'::text as role, department, archetype_id, teaching_style, strength_tags, personality_tags,
         '2025-08-25 13:00+00'::timestamptz as created_at
    from _046_teachers;

-- 0. Preflight.
do $$
declare
  demo    constant uuid := 'a0000000-0000-0000-0000-000000000001';
  lead    constant uuid := 'd3300000-0000-4000-8000-000000000001';
  morgan  constant uuid := 'debf36dc-b98d-4d38-876b-6238af9eaf24';
  got text;  want text;  diff int;  present int;  in_roster int;
begin
  if to_regclass('demo_baseline.roster') is null or to_regclass('demo_baseline.activity_times') is null then
    raise exception '046: demo_baseline.roster or demo_baseline.activity_times is missing. Apply 035 and 043 first.';
  end if;

  select format('%s / %s / %s / %s / %s',
           (select count(*) from public.cycles where school_id = demo),
           (select count(*) from public.pairings where school_id = demo),
           (select count(*) from public.conversation_logs where school_id = demo),
           (select count(*) from public.conversation_logs where school_id = demo and status <> 'submitted'),
           (select count(*) from public.pairings where school_id = demo and status <> 'approved'))
    into got;
  if got is distinct from '3 / 78 / 77 / 0 / 0' then
    raise exception '046: the demo school reads cycles / pairings / records / drafts / pairings not approved = %, '
                    'expected 3 / 78 / 77 / 0 / 0. Call reset_demo() first.', got;
  end if;

  select string_agg(id::text, ',' order by id::text collate "C") into got
    from public.profiles where school_id = demo and role = 'admin';
  select string_agg(id::text, ',' order by id::text collate "C") into want
    from public.profiles where id in (lead, morgan);
  if got is distinct from want or want is null then
    raise exception '046: the demo school''s admins are [%], expected Morgan Reyes and Imani Ellis. '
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
                                       from public.profiles where school_id = demo) r)) x;
  if diff > 0 then
    raise exception '046: cycles, pairings, records or the roster differ from the snapshot (% rows). '
                    'Call reset_demo() first.', diff;
  end if;

  select count(*) into present from public.profiles where id in (select id from _046_rows);
  select count(*) into in_roster from demo_baseline.roster where id in (select id from _046_rows);
  got := (select count(*) from public.profiles where school_id = demo)::text;

  if present = 0 and in_roster = 0 and got = '53' then
    raise notice '046: adding six teachers';
  elsif present = 6 and in_roster = 6 and got = '59' then
    select count(*) into diff from (
      select id, school_id, first_name, last_name, email, role, department, archetype_id, teaching_style,
             strength_tags, personality_tags, created_at from _046_rows
      except
      select id, school_id, first_name, last_name, email, role, department, archetype_id, teaching_style,
             strength_tags, personality_tags, created_at from public.profiles) x;
    if diff > 0 then
      raise exception '046: the six teachers are present but % differ from this script. Call reset_demo() first.', diff;
    end if;
    raise notice '046: the six teachers are already here; nothing to write';
  else
    raise exception '046: % profiles in the demo school, % of this script''s six in profiles, % in the roster '
                    '(expected 53 / 0 / 0 or 59 / 6 / 6). Call reset_demo() first.', got, present, in_roster;
  end if;
end $$;

-- 1. The rows, in public and in the reset's roster.
insert into public.profiles
  (id, school_id, first_name, last_name, email, role, department, archetype_id, teaching_style, strength_tags,
   personality_tags, onboarding_complete, is_demo, created_at, updated_at)
select id, school_id, first_name, last_name, email, role, department, archetype_id, teaching_style, strength_tags,
       personality_tags, false, true, created_at, created_at
  from _046_rows
on conflict (id) do nothing;

insert into demo_baseline.roster (id, role, first_name, last_name, department, email)
select id, role, first_name, last_name, department, email from _046_rows
on conflict (id) do nothing;

-- 2. End state.
do $$
declare
  demo constant uuid := 'a0000000-0000-0000-0000-000000000001';
  got text;  diff int;
begin
  select format('%s / %s / %s',
           (select count(*) from public.profiles where school_id = demo),
           (select count(*) from public.profiles where school_id = demo and role = 'teacher'),
           (select count(*) from demo_baseline.roster))
    into got;
  if got is distinct from '59 / 57 / 59' then
    raise exception '046: profiles / teachers / roster = %, expected 59 / 57 / 59', got;
  end if;

  select string_agg(department || ' ' || n, ', ' order by department) into got from (
    select department, count(*) n from public.profiles
     where school_id = demo and role = 'teacher' and department in ('English', 'Math', 'Science')
     group by department) d;
  if got is distinct from 'English 10, Math 10, Science 10' then
    raise exception '046: departments read %, expected English 10, Math 10, Science 10', got;
  end if;

  select count(*) into diff from (
    (select to_jsonb(r) from (select id, role, first_name, last_name, department, email
                                from public.profiles where school_id = demo) r
     except select to_jsonb(b) from demo_baseline.roster b)
    union all
    (select to_jsonb(b) from demo_baseline.roster b
     except select to_jsonb(r) from (select id, role, first_name, last_name, department, email
                                       from public.profiles where school_id = demo) r)) x;
  if diff > 0 then
    raise exception '046: the roster differs from demo_baseline.roster (% rows)', diff;
  end if;

  if exists (select 1 from public.pairings p join _046_rows r on r.id in (p.host_id, p.visitor_id))
     or exists (select 1 from public.conversation_logs l join _046_rows r on r.id = l.logged_by) then
    raise exception '046: one of the six teachers is in a pairing or wrote a record';
  end if;

  -- Both released Culture Scan waves stay released with the larger headcount (floor 36).
  select string_agg(format('wave %s %s n %s headcount %s floor %s', s.wave, x->>'status', x->>'n', x->>'headcount',
                           x->>'floor'), '; ' order by s.wave)
    into got
    from public.surveys s, survey_private.culture_scan_result(s.id, demo) x
   where s.school_id = demo and s.wave in (1, 2);
  if got is distinct from 'wave 1 released n 50 headcount 59 floor 36; wave 2 released n 46 headcount 59 floor 36' then
    raise exception '046: the Culture Scan reads %, expected waves 1 and 2 released with headcount 59, floor 36', got;
  end if;

  raise notice '046: 59 profiles (57 teachers), English, Math and Science 10 teachers each, in public and the roster';
end $$;

commit;
