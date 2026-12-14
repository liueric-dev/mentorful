-- 019: fixes from the audit of every table's write rules (Dec 2026, after 017 and 018).
--
-- The audit read every insert, update and delete policy against three questions: does the row make sense
-- (not only "are you in it"), what can an update change, and who besides the intended role does it reach.
-- cycles, invites, schools, surveys, survey_items and profiles passed (profiles since 015). Two gaps:
--
-- 1. survey_responses, signed-in users ("insert_response"): checked only that values are 1-6, that the
--    respondent token is not your login id and that the row is not synthetic. Unlike the anonymous rule
--    (003/004), it did not check that the survey is open or that the item is an active question. So any
--    signed-in user (with demo login: any visitor) could add answers to a closed survey or to retired
--    questions. Now it checks both, like the anonymous rule. Anonymity is unchanged.
--
-- 2. pairings: a teacher's request ("teacher requests own pairing", 016) checked that both people are in
--    the teacher's school but not the cycle. The admin's insert and update ("admin writes pairings",
--    "admin updates pairings") checked only the pairing's school_id: not the cycle, not the people. So a
--    pairing could join someone from another school, or sit in another school's cycle. Now all three
--    require the cycle and both people to be in the caller's school. Since 017, a log copies its
--    pairing's school and cycle, so this also keeps logs inside one school.
--
-- Enumerate, replace, assert. Safe to re-run. The app needs no change.
-- Test: scripts/019_verify.sql (rolled back; changes nothing).

begin;

-- 1. survey_responses: replace every insert policy for signed-in users (the anon one is left alone).
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'survey_responses' and cmd in ('INSERT', 'ALL')
       and roles @> array['authenticated']::name[]
  loop
    raise notice '019: dropping policy "%" on survey_responses', p.policyname;
    execute format('drop policy %I on public.survey_responses', p.policyname);
  end loop;
end $$;

create policy "signed-in submits survey answers" on public.survey_responses
  for insert to authenticated
  with check (
        respondent <> auth.uid()
    and raw_value    between 1 and 6
    and scored_value between 1 and 6
    and synthetic = false
    and public.survey_is_open(survey_id)
    and exists (select 1 from public.survey_items i where i.id = item_id and i.active)
  );

-- 2. pairings: replace every insert/update policy.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'UPDATE', 'ALL')
  loop
    raise notice '019: dropping policy "%" on pairings', p.policyname;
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
    and (select count(*) from public.profiles p
          where p.id in (host_id, visitor_id) and p.school_id = public.my_school_id()) = 2
  );

create policy "admin writes pairings" on public.pairings
  for insert to authenticated
  with check (
        public.is_school_admin()
    and school_id = public.my_school_id()
    and exists (select 1 from public.cycles c where c.id = cycle_id and c.school_id = public.my_school_id())
    and (select count(*) from public.profiles p
          where p.id in (host_id, visitor_id) and p.school_id = public.my_school_id()) = 2
  );

create policy "admin updates pairings" on public.pairings
  for update to authenticated
  using (public.is_school_admin() and school_id = public.my_school_id())
  with check (
        public.is_school_admin()
    and school_id = public.my_school_id()
    and exists (select 1 from public.cycles c where c.id = cycle_id and c.school_id = public.my_school_id())
    and (select count(*) from public.profiles p
          where p.id in (host_id, visitor_id) and p.school_id = public.my_school_id()) = 2
  );

-- 3. Assert the end state.
do $$
declare
  got text;
begin
  select string_agg(policyname || '/' || array_to_string(roles, ','), ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'survey_responses' and cmd in ('INSERT', 'ALL');
  if got is distinct from 'demo anon submit survey responses/anon, signed-in submits survey answers/authenticated' then
    raise exception '019: survey_responses insert policies are [%]', got;
  end if;

  select string_agg(policyname, ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'ALL');
  if got is distinct from 'admin writes pairings, teacher requests own pairing' then
    raise exception '019: pairings insert policies are [%]', got;
  end if;

  select string_agg(policyname, ', ' order by policyname) into got
    from pg_policies where schemaname = 'public' and tablename = 'pairings' and cmd in ('UPDATE', 'ALL');
  if got is distinct from 'admin updates pairings' then
    raise exception '019: pairings update policies are [%]', got;
  end if;

  -- Every pairing write must check the cycle and the people.
  select string_agg(policyname, ', ') into got
    from pg_policies
   where schemaname = 'public' and tablename = 'pairings' and cmd in ('INSERT', 'UPDATE', 'ALL')
     and not (with_check ~ '\mcycles\M' and with_check ~ '\mprofiles\M');
  if got is not null then
    raise exception '019: pairings policies without the cycle and people checks: %', got;
  end if;

  raise notice '019: survey answers need an open survey and an active item; pairings stay inside one school';
end $$;

commit;
